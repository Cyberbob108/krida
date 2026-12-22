import { Injectable } from '@nestjs/common';

const SENSITIVE_KEYS = new Set([
  'password',
  'passwordhash',
  'phone',
  'phonenumber',
  'token',
  'tokenhash',
  'projectortoken',
  'participanttoken',
  'authorization',
  'cookie',
  'set-cookie',
  'secret',
  'jwt',
  'jwtsecret',
]);

export function redactObject(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map(redactObject);
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEYS.has(k.toLowerCase())) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactObject(v);
      }
    }
    return out;
  }
  return value;
}

@Injectable()
export class SecureLogger {
  info(event: string, meta?: Record<string, unknown>): void {
    const entry = {
      level: 'info',
      ts: new Date().toISOString(),
      event,
      ...(meta ? (redactObject(meta) as Record<string, unknown>) : {}),
    };
    if (process.env.NODE_ENV !== 'test') {
      console.log(JSON.stringify(entry));
    }
  }

  warn(event: string, meta?: Record<string, unknown>): void {
    const entry = {
      level: 'warn',
      ts: new Date().toISOString(),
      event,
      ...(meta ? (redactObject(meta) as Record<string, unknown>) : {}),
    };
    if (process.env.NODE_ENV !== 'test') {
      console.warn(JSON.stringify(entry));
    }
  }

  error(event: string, meta?: Record<string, unknown>): void {
    const entry = {
      level: 'error',
      ts: new Date().toISOString(),
      event,
      ...(meta ? (redactObject(meta) as Record<string, unknown>) : {}),
    };
    console.error(JSON.stringify(entry));
  }
}
