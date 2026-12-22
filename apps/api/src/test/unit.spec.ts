import { describe, it, expect } from 'vitest';
import {
  sanitizeDisplayName,
  sanitizePhoneNumber,
  sanitizePlainText,
  validateSafeImageUrl,
} from '../common/sanitize';
import { redactObject } from '../common/logger';

describe('Sanitization, URL Validation, and Log Redaction Unit Tests', () => {
  it('strips HTML tags and dangerous characters from participant names', () => {
    expect(sanitizeDisplayName('<script>alert(1)</script>Aarav')).toBe('alert(1)Aarav');
    expect(sanitizeDisplayName('  Priya   Sharma  ')).toBe('Priya Sharma');
    expect(sanitizePlainText('<b>Quiz</b>\u0007 Title', 50)).toBe('Quiz Title');
    expect(sanitizePhoneNumber('+91 98765-43210')).toBe('+919876543210');
    expect(sanitizePhoneNumber('')).toBe('');
    expect(sanitizePhoneNumber(undefined)).toBe('');
    expect(() => sanitizePhoneNumber('123')).toThrow();
  });

  it('allows https/http/uploads image URLs and blocks javascript/data URIs', () => {
    expect(validateSafeImageUrl('https://mitratechgroup.com/logo.png')).toBe(
      'https://mitratechgroup.com/logo.png',
    );
    expect(validateSafeImageUrl('/uploads/abc.webp')).toBe('/uploads/abc.webp');
    expect(() => validateSafeImageUrl('javascript:alert(1)')).toThrow();
    expect(() => validateSafeImageUrl('data:text/html,<script>')).toThrow();
    expect(() => validateSafeImageUrl('/uploads/../etc/passwd')).toThrow();
  });

  it('redacts sensitive secrets, passwords, and tokens from structured logs', () => {
    const redacted = redactObject({
      email: 'admin@mymitraa.com',
      password: 'SecretPassword!',
      phoneNumber: '+919876543210',
      participantToken: 'tok_123',
      nested: { jwtSecret: 'abc', authorization: 'Bearer xyz' },
    }) as any;

    expect(redacted.email).toBe('admin@mymitraa.com');
    expect(redacted.password).toBe('[REDACTED]');
    expect(redacted.phoneNumber).toBe('[REDACTED]');
    expect(redacted.participantToken).toBe('[REDACTED]');
    expect(redacted.nested.jwtSecret).toBe('[REDACTED]');
    expect(redacted.nested.authorization).toBe('[REDACTED]');
  });
});
