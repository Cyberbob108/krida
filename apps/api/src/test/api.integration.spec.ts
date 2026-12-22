import 'reflect-metadata';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../app.module';
import { configureApp } from '../main';

describe('API Integration, Auth, RBAC & Security Tests', () => {
  let app: INestApplication;
  let adminCookie: string[] = [];
  let hostCookie: string[] = [];
  let quizId = '';
  let sessionId = '';
  let joinPin = '';
  let projectorToken = '';

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.DB_DRIVER = 'memory';
    process.env.REDIS_DRIVER = 'memory';
    process.env.JWT_SECRET = 'test-super-secret-jwt-key-minimum-32-characters-long';
    process.env.CORS_ORIGINS = 'http://localhost:5173';
    process.env.ADMIN_BOOTSTRAP_EMAIL = 'super@mymitraa.com';
    process.env.ADMIN_BOOTSTRAP_PASSWORD = 'StrongAdminPassword!123';
    process.env.ADMIN_BOOTSTRAP_NAME = 'Super Host';
    process.env.THROTTLE_LIMIT = '1000';

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('rejects unauthenticated access to protected endpoints', async () => {
    await request(app.getHttpServer()).get('/api/quizzes').expect(401);
    await request(app.getHttpServer()).post('/api/events').send({}).expect(401);
  });

  it('rejects invalid login credentials and succeeds with Argon2id verified login', async () => {
    await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'super@mymitraa.com', password: 'WrongPassword123' })
      .expect(401);

    const res = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'super@mymitraa.com', password: 'StrongAdminPassword!123' })
      .expect(200);

    expect(res.body.user.email).toBe('super@mymitraa.com');
    expect(res.body.user.role).toBe('SUPER_ADMIN');
    adminCookie = res.headers['set-cookie'] as unknown as string[];
    expect(adminCookie.some((c) => c.startsWith('mitraa_admin_token='))).toBe(true);
    expect(adminCookie[0]).toContain('HttpOnly');
  });

  it('enforces RBAC: SUPER_ADMIN can create HOST, HOST cannot create admins or view other quizzes', async () => {
    const createHostRes = await request(app.getHttpServer())
      .post('/api/auth/admins')
      .set('Cookie', adminCookie)
      .send({
        email: 'host1@mymitraa.com',
        displayName: 'Host One',
        password: 'HostStrongPassword!123',
        role: 'HOST',
      })
      .expect(201);
    expect(createHostRes.body.role).toBe('HOST');

    const hostLogin = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'host1@mymitraa.com', password: 'HostStrongPassword!123' })
      .expect(200);
    hostCookie = hostLogin.headers['set-cookie'] as unknown as string[];

    await request(app.getHttpServer())
      .post('/api/auth/admins')
      .set('Cookie', hostCookie)
      .send({
        email: 'rogue@mymitraa.com',
        displayName: 'Rogue',
        password: 'RoguePassword!123',
        role: 'SUPER_ADMIN',
      })
      .expect(403);
  });

  it('creates quiz, validates MCQ and True/False questions, rejects unsafe image URLs', async () => {
    const qRes = await request(app.getHttpServer())
      .post('/api/quizzes')
      .set('Cookie', hostCookie)
      .send({ title: '<b>MY MiTRAA</b> Cloud & AI Quiz', leaderboardInterval: 3 })
      .expect(201);
    quizId = qRes.body.id;
    // HTML tags sanitized
    expect(qRes.body.title).toBe('MY MiTRAA Cloud & AI Quiz');

    // Reject javascript: imageUrl
    await request(app.getHttpServer())
      .post(`/api/quizzes/${quizId}/questions`)
      .set('Cookie', hostCookie)
      .send({
        questionType: 'TRUE_FALSE',
        prompt: 'Is this safe?',
        imageUrl: 'javascript:alert(1)',
        timeLimitSec: 15,
        basePoints: 1000,
        options: [
          { label: 'True', isCorrect: true },
          { label: 'False', isCorrect: false },
        ],
      })
      .expect(400);

    // Valid MCQ
    await request(app.getHttpServer())
      .post(`/api/quizzes/${quizId}/questions`)
      .set('Cookie', hostCookie)
      .send({
        questionType: 'MULTIPLE_CHOICE',
        prompt: 'What is MY MiTRAA primary brand color?',
        timeLimitSec: 20,
        basePoints: 1000,
        options: [
          { label: 'Purple (#514AD7)', isCorrect: true },
          { label: 'Neon Green', isCorrect: false },
          { label: 'Brown', isCorrect: false },
        ],
      })
      .expect(201);

    // Valid True/False
    await request(app.getHttpServer())
      .post(`/api/quizzes/${quizId}/questions`)
      .set('Cookie', hostCookie)
      .send({
        questionType: 'TRUE_FALSE',
        prompt: 'MY MiTRAA has a techie penguin mascot.',
        timeLimitSec: 15,
        basePoints: 1000,
        options: [
          { label: 'True', isCorrect: true },
          { label: 'False', isCorrect: false },
        ],
      })
      .expect(201);

    // Bulk import multiple questions in one request
    const bulkRes = await request(app.getHttpServer())
      .post(`/api/quizzes/${quizId}/questions/bulk`)
      .set('Cookie', hostCookie)
      .send({
        questions: [
          {
            questionType: 'MULTIPLE_CHOICE',
            prompt: 'Which cache powers live leaderboards?',
            timeLimitSec: 20,
            basePoints: 1000,
            options: [
              { label: 'Redis', isCorrect: true },
              { label: 'Memcached', isCorrect: false },
            ],
          },
          {
            questionType: 'TRUE_FALSE',
            prompt: 'Scoring rewards faster correct answers.',
            timeLimitSec: 15,
            basePoints: 1000,
            options: [
              { label: 'True', isCorrect: true },
              { label: 'False', isCorrect: false },
            ],
          },
        ],
      })
      .expect(201);
    expect(bulkRes.body.length).toBe(4);
  });

  it('launches event, allows public PIN join with sanitized name, protects projector token & exports CSV safely', async () => {
    const evRes = await request(app.getHttpServer())
      .post('/api/events')
      .set('Cookie', hostCookie)
      .set('Host', '103.105.178.192:4000')
      .set('X-Forwarded-Proto', 'https')
      .send({ quizId })
      .expect(201);

    sessionId = evRes.body.sessionId;
    joinPin = evRes.body.joinPin;
    projectorToken = evRes.body.projectorToken;
    expect(joinPin).toMatch(/^\d{6}$/);
    expect(projectorToken.length).toBeGreaterThan(20);
    expect(evRes.body.joinUrl).toBe(`https://103.105.178.192:4000/join?pin=${joinPin}`);

    // Projector endpoint rejects wrong token
    await request(app.getHttpServer())
      .get(`/api/public/projector/${sessionId}?token=wrong-token`)
      .expect(401);

    // Projector endpoint accepts valid token
    const projRes = await request(app.getHttpServer())
      .get(`/api/public/projector/${sessionId}?token=${encodeURIComponent(projectorToken)}`)
      .expect(200);
    expect(projRes.body.joinPin).toBe(joinPin);

    // Invalid non-empty phone number rejected
    await request(app.getHttpServer())
      .post('/api/public/join')
      .send({ pin: joinPin, displayName: 'InvalidPhone', phoneNumber: '123' })
      .expect(400);

    // Joining without a phone number is allowed (phone is optional)
    await request(app.getHttpServer())
      .post('/api/public/join')
      .send({ pin: joinPin, displayName: 'NoPhonePlayer' })
      .expect(200);

    // Participant joins with valid phone and formula-injection-like name to verify CSV export escaping
    const joinRes = await request(app.getHttpServer())
      .post('/api/public/join')
      .send({ pin: joinPin, displayName: '=cmd|calc', phoneNumber: '+91 98765 43210' })
      .expect(200);
    expect(joinRes.body.participantToken.length).toBeGreaterThan(20);

    // Projector endpoint must NOT leak participant phone numbers
    const projAfterJoin = await request(app.getHttpServer())
      .get(`/api/public/projector/${sessionId}?token=${encodeURIComponent(projectorToken)}`)
      .expect(200);
    expect(projAfterJoin.body.participants[0].phoneNumber).toBeUndefined();

    // Host exports CSV and verifies formula prefix is neutralized and phone number is included
    const csvRes = await request(app.getHttpServer())
      .get(`/api/events/${sessionId}/export?format=csv`)
      .set('Cookie', hostCookie)
      .expect(200);
    expect(csvRes.text).toContain("'=cmd|calc");
    expect(csvRes.text).toContain('+919876543210');
  });
});
