import { Injectable } from '@nestjs/common';
import * as crypto from 'crypto';
import { DatabaseService } from '../database/database.service';
import { redactObject, SecureLogger } from '../common/logger';

@Injectable()
export class AuditService {
  constructor(
    private readonly db: DatabaseService,
    private readonly logger: SecureLogger,
  ) {}

  async log(params: {
    actorAdminId?: string | null;
    action: string;
    resourceType: string;
    resourceId?: string | null;
    metadata?: Record<string, unknown>;
  }): Promise<void> {
    const safeMeta = redactObject(params.metadata || {}) as Record<string, unknown>;
    try {
      await this.db.query(
        `INSERT INTO audit_logs (id, actor_admin_id, action, resource_type, resource_id, metadata)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          crypto.randomUUID(),
          params.actorAdminId || null,
          params.action,
          params.resourceType,
          params.resourceId || null,
          JSON.stringify(safeMeta),
        ],
      );
    } catch (err) {
      this.logger.warn('audit.write_failed', { action: params.action, error: (err as Error).message });
    }
  }
}
