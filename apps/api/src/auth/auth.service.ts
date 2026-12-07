import { Injectable, OnModuleInit, UnauthorizedException, ConflictException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as argon2 from 'argon2';
import * as crypto from 'crypto';
import { DatabaseService } from '../database/database.service';
import { loadConfig } from '../config/env';
import { AuditService } from '../audit/audit.service';
import { SecureLogger } from '../common/logger';
import { sanitizePlainText } from '../common/sanitize';

export type AdminRole = 'SUPER_ADMIN' | 'HOST';

export interface AdminUserPayload {
  sub: string;
  email: string;
  displayName: string;
  role: AdminRole;
}

@Injectable()
export class AuthService implements OnModuleInit {
  constructor(
    private readonly db: DatabaseService,
    private readonly jwtService: JwtService,
    private readonly audit: AuditService,
    private readonly logger: SecureLogger,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.bootstrapInitialAdmin();
  }

  async hashPassword(plain: string): Promise<string> {
    return argon2.hash(plain, {
      type: argon2.argon2id,
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 1,
    });
  }

  async verifyPassword(hash: string, plain: string): Promise<boolean> {
    try {
      return await argon2.verify(hash, plain);
    } catch {
      return false;
    }
  }

  async bootstrapInitialAdmin(): Promise<void> {
    const config = loadConfig();
    if (!config.adminBootstrapEmail || !config.adminBootstrapPassword) {
      return;
    }
    const existing = await this.db.query<{ id: string }>(
      'SELECT id FROM admins LIMIT 1',
    );
    if (existing.rows.length > 0) return;

    const email = config.adminBootstrapEmail.trim().toLowerCase();
    const passwordHash = await this.hashPassword(config.adminBootstrapPassword);
    const id = crypto.randomUUID();
    await this.db.query(
      `INSERT INTO admins (id, email, display_name, role, password_hash)
       VALUES ($1, $2, $3, 'SUPER_ADMIN', $4)
       ON CONFLICT (email) DO NOTHING`,
      [id, email, sanitizePlainText(config.adminBootstrapName, 120), passwordHash],
    );
    this.logger.info('auth.bootstrap_admin_created', { email });
  }

  async login(emailRaw: string, password: string): Promise<{ token: string; user: AdminUserPayload }> {
    const email = emailRaw.trim().toLowerCase();
    const res = await this.db.query<{
      id: string;
      email: string;
      display_name: string;
      role: AdminRole;
      password_hash: string;
      is_active: boolean;
    }>(
      'SELECT id, email, display_name, role, password_hash, is_active FROM admins WHERE email = $1',
      [email],
    );

    const admin = res.rows[0];
    if (!admin || !admin.is_active) {
      await this.audit.log({
        action: 'AUTH_LOGIN_FAILED',
        resourceType: 'admin',
        metadata: { email },
      });
      throw new UnauthorizedException('Invalid email or password.');
    }

    const ok = await this.verifyPassword(admin.password_hash, password);
    if (!ok) {
      await this.audit.log({
        actorAdminId: admin.id,
        action: 'AUTH_LOGIN_FAILED',
        resourceType: 'admin',
        resourceId: admin.id,
      });
      throw new UnauthorizedException('Invalid email or password.');
    }

    const user: AdminUserPayload = {
      sub: admin.id,
      email: admin.email,
      displayName: admin.display_name,
      role: admin.role,
    };
    const token = await this.jwtService.signAsync(user);

    await this.audit.log({
      actorAdminId: admin.id,
      action: 'AUTH_LOGIN_SUCCESS',
      resourceType: 'admin',
      resourceId: admin.id,
    });

    return { token, user };
  }

  async createAdmin(
    actor: AdminUserPayload,
    input: { email: string; displayName: string; password: string; role: AdminRole },
  ): Promise<{ id: string; email: string; displayName: string; role: AdminRole }> {
    const email = input.email.trim().toLowerCase();
    const existing = await this.db.query<{ id: string }>('SELECT id FROM admins WHERE email = $1', [email]);
    if (existing.rows.length > 0) {
      throw new ConflictException('An administrator with this email already exists.');
    }
    const id = crypto.randomUUID();
    const passwordHash = await this.hashPassword(input.password);
    const displayName = sanitizePlainText(input.displayName, 120);

    await this.db.query(
      `INSERT INTO admins (id, email, display_name, role, password_hash)
       VALUES ($1, $2, $3, $4, $5)`,
      [id, email, displayName, input.role, passwordHash],
    );

    await this.audit.log({
      actorAdminId: actor.sub,
      action: 'ADMIN_CREATED',
      resourceType: 'admin',
      resourceId: id,
      metadata: { role: input.role },
    });

    return { id, email, displayName, role: input.role };
  }

  async verifyToken(token: string): Promise<AdminUserPayload> {
    return this.jwtService.verifyAsync<AdminUserPayload>(token);
  }
}
