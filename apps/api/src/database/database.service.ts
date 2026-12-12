import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import { Pool, PoolClient, QueryResult, QueryResultRow } from 'pg';
import { loadConfig } from '../config/env';
import { SecureLogger } from '../common/logger';

export interface DbQueryResult<T extends QueryResultRow = QueryResultRow> {
  rows: T[];
  rowCount: number | null;
}

@Injectable()
export class DatabaseService implements OnModuleInit, OnModuleDestroy {
  private pool!: Pool;
  private isMemory = false;
  private initPromise: Promise<void> | null = null;

  constructor(private readonly logger: SecureLogger) {}

  async onModuleInit(): Promise<void> {
    await this.init();
  }

  async init(): Promise<void> {
    if (this.initPromise) return this.initPromise;
    this.initPromise = (async () => {
      const config = loadConfig();
      if (config.dbDriver === 'memory') {
        this.isMemory = true;
        // Dynamically require pg-mem only in memory/test mode
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { newDb } = require('pg-mem');
        const memDb = newDb({ autoCreateForeignKeyIndices: true, noAstCoverageCheck: true });
        const pgAdapter = memDb.adapters.createPg();
        this.pool = new pgAdapter.Pool();
        this.logger.info('db.initialized', { driver: 'memory' });
      } else {
        this.pool = new Pool({
          connectionString: config.databaseUrl,
          max: 25,
          idleTimeoutMillis: 30_000,
          connectionTimeoutMillis: 5_000,
        });
        this.logger.info('db.initialized', { driver: 'postgres' });
      }
      await this.runMigrations();
    })();
    return this.initPromise;
  }

  async onModuleDestroy(): Promise<void> {
    if (this.pool) {
      await this.pool.end();
    }
  }

  async query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    params: unknown[] = [],
  ): Promise<DbQueryResult<T>> {
    await this.init();
    const result: QueryResult<T> = await this.pool.query<T>(text, params);
    return { rows: result.rows, rowCount: result.rowCount };
  }

  async withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    await this.init();
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  private resolveMigrationsDir(): string {
    const candidates = [
      path.resolve(process.cwd(), 'db/migrations'),
      path.resolve(process.cwd(), '../../db/migrations'),
      path.resolve(__dirname, '../../../../db/migrations'),
      path.resolve(__dirname, '../../../db/migrations'),
    ];
    for (const dir of candidates) {
      if (fs.existsSync(dir)) return dir;
    }
    throw new Error('Could not locate db/migrations directory.');
  }

  async runMigrations(): Promise<void> {
    const migrationsDir = this.resolveMigrationsDir();
    const files = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();

    let applied = new Set<string>();
    try {
      const appliedRes = await this.pool.query<{ version: string }>('SELECT version FROM schema_migrations');
      applied = new Set(appliedRes.rows.map((r) => r.version));
    } catch {
      await this.pool.query(`
        CREATE TABLE IF NOT EXISTS schema_migrations (
          version VARCHAR(64) PRIMARY KEY,
          applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
    }

    for (const file of files) {
      if (applied.has(file)) continue;
      let sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
      if (this.isMemory) {
        // pg-mem compatibility adjustments without altering production SQL files
        sql = sql.replace(/DEFAULT '\{\}'::jsonb/g, "DEFAULT '{}'");
      }
      await this.pool.query(sql);
      await this.pool.query('INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT DO NOTHING', [
        file,
      ]);
      this.logger.info('db.migration.applied', { version: file });
    }
  }
}
