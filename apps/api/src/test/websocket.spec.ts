import 'reflect-metadata';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { io as ioClient, Socket } from 'socket.io-client';
import { SOCKET_EVENTS } from '@mitraa/shared';
import { AppModule } from '../app.module';
import { configureApp } from '../main';

function waitForEvent<T = any>(socket: Socket, event: string, timeoutMs = 5000): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timed out waiting for ${event}`)), timeoutMs);
    socket.once(event, (data: T) => {
      clearTimeout(timer);
      resolve(data);
    });
  });
}

describe('Real-Time Quiz Engine, WebSocket Auth, Scoring, Duplicate & Late Submission Tests', () => {
  let app: INestApplication;
  let baseUrl = '';
  let hostCookie: string[] = [];
  let hostJwt = '';
  let sessionId = '';
  let joinPin = '';
  let projectorToken = '';
  let q1Id = '';
  let q1CorrectOptId = '';
  let q1WrongOptId = '';

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.DB_DRIVER = 'memory';
    process.env.REDIS_DRIVER = 'memory';
    process.env.JWT_SECRET = 'test-super-secret-jwt-key-minimum-32-characters-long';
    process.env.CORS_ORIGINS = '*';
    process.env.ADMIN_BOOTSTRAP_EMAIL = 'wsadmin@mymitraa.com';
    process.env.ADMIN_BOOTSTRAP_PASSWORD = 'WsStrongPassword!123';
    process.env.THROTTLE_LIMIT = '2000';

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.listen(0);
    const addr = app.getHttpServer().address();
    baseUrl = `http://127.0.0.1:${addr.port}`;

    const loginRes = await request(baseUrl)
      .post('/api/auth/login')
      .send({ email: 'wsadmin@mymitraa.com', password: 'WsStrongPassword!123' })
      .expect(200);
    hostCookie = loginRes.headers['set-cookie'] as unknown as string[];
    const match = hostCookie[0].match(/mitraa_admin_token=([^;]+)/);
    hostJwt = match ? match[1] : '';

    const quizRes = await request(baseUrl)
      .post('/api/quizzes')
      .set('Cookie', hostCookie)
      .send({ title: 'Live Engine Quiz', leaderboardInterval: 1 })
      .expect(201);
    const quizId = quizRes.body.id;

    const addQ = await request(baseUrl)
      .post(`/api/quizzes/${quizId}/questions`)
      .set('Cookie', hostCookie)
      .send({
        questionType: 'MULTIPLE_CHOICE',
        prompt: '2 + 2 = ?',
        timeLimitSec: 5,
        basePoints: 1000,
        options: [
          { label: '4', isCorrect: true },
          { label: '5', isCorrect: false },
        ],
      })
      .expect(201);

    q1Id = addQ.body.id;
    q1CorrectOptId = addQ.body.options.find((o: any) => o.isCorrect).id;
    q1WrongOptId = addQ.body.options.find((o: any) => !o.isCorrect).id;

    const evRes = await request(baseUrl)
      .post('/api/events')
      .set('Cookie', hostCookie)
      .send({ quizId })
      .expect(201);
    sessionId = evRes.body.sessionId;
    joinPin = evRes.body.joinPin;
    projectorToken = evRes.body.projectorToken;
  });

  afterAll(async () => {
    await app?.close();
  });

  it('rejects unauthorized WebSocket connections', async () => {
    const badSocket = ioClient(baseUrl, {
      auth: { role: 'participant', participantToken: 'invalid-token' },
      transports: ['websocket'],
      reconnection: false,
    });

    const err = await waitForEvent<{ code: string }>(badSocket, SOCKET_EVENTS.ERROR);
    expect(err.code).toBe('UNAUTHORIZED');
    badSocket.disconnect();
  });

  it('runs full live quiz lifecycle: speed scoring, duplicate rejection, late rejection, top-5 & podium', async () => {
    // Join 3 participants
    const pFastJoin = await request(baseUrl)
      .post('/api/public/join')
      .send({ pin: joinPin, displayName: 'FastAlice', phoneNumber: '9000000001' })
      .expect(200);
    const pSlowJoin = await request(baseUrl)
      .post('/api/public/join')
      .send({ pin: joinPin, displayName: 'SlowBob', phoneNumber: '9000000002' })
      .expect(200);
    const pLateJoin = await request(baseUrl)
      .post('/api/public/join')
      .send({ pin: joinPin, displayName: 'LateCharlie', phoneNumber: '9000000003' })
      .expect(200);

    const hostSocket = ioClient(baseUrl, {
      auth: { role: 'host', sessionId, token: hostJwt },
      transports: ['websocket'],
    });
    const projSocket = ioClient(baseUrl, {
      auth: { role: 'projector', sessionId, projectorToken },
      transports: ['websocket'],
    });
    const pFast = ioClient(baseUrl, {
      auth: { role: 'participant', participantToken: pFastJoin.body.participantToken },
      transports: ['websocket'],
    });
    const pSlow = ioClient(baseUrl, {
      auth: { role: 'participant', participantToken: pSlowJoin.body.participantToken },
      transports: ['websocket'],
    });
    const pLate = ioClient(baseUrl, {
      auth: { role: 'participant', participantToken: pLateJoin.body.participantToken },
      transports: ['websocket'],
    });

    await Promise.all([
      waitForEvent(hostSocket, SOCKET_EVENTS.EVENT_STATE),
      waitForEvent(projSocket, SOCKET_EVENTS.EVENT_STATE),
      waitForEvent(pFast, SOCKET_EVENTS.EVENT_STATE),
      waitForEvent(pSlow, SOCKET_EVENTS.EVENT_STATE),
      waitForEvent(pLate, SOCKET_EVENTS.EVENT_STATE),
    ]);

    // Participant trying to emit host action must fail
    const hostActionErr = waitForEvent<{ code: string }>(pFast, SOCKET_EVENTS.ERROR);
    pFast.emit(SOCKET_EVENTS.HOST_START_EVENT);
    expect((await hostActionErr).code).toBe('FORBIDDEN');

    // Host starts event -> question:open received WITHOUT isCorrect!
    const qOpenPromise = waitForEvent<any>(pFast, SOCKET_EVENTS.QUESTION_OPEN);
    hostSocket.emit(SOCKET_EVENTS.HOST_START_EVENT);
    const qOpen = await qOpenPromise;
    expect(qOpen.question.id).toBe(q1Id);
    expect(qOpen.question.options[0].isCorrect).toBeUndefined();

    // FastAlice submits immediately
    const fastAckP = waitForEvent<any>(pFast, SOCKET_EVENTS.ANSWER_ACK);
    pFast.emit(SOCKET_EVENTS.ANSWER_SUBMIT, { questionId: q1Id, optionId: q1CorrectOptId });
    expect((await fastAckP).accepted).toBe(true);

    // FastAlice attempts duplicate submission -> rejected!
    await new Promise((r) => setTimeout(r, 200));
    const dupAckP = waitForEvent<any>(pFast, SOCKET_EVENTS.ANSWER_ACK);
    pFast.emit(SOCKET_EVENTS.ANSWER_SUBMIT, { questionId: q1Id, optionId: q1WrongOptId });
    const dupAck = await dupAckP;
    expect(dupAck.accepted).toBe(false);
    expect(dupAck.reason).toBe('DUPLICATE_ANSWER');

    // SlowBob submits later -> still accepted, earns fewer points than FastAlice
    await new Promise((r) => setTimeout(r, 450));
    const slowAckP = waitForEvent<any>(pSlow, SOCKET_EVENTS.ANSWER_ACK);
    pSlow.emit(SOCKET_EVENTS.ANSWER_SUBMIT, { questionId: q1Id, optionId: q1CorrectOptId });
    expect((await slowAckP).accepted).toBe(true);

    // Host closes question early -> results revealed
    const fastResP = waitForEvent<any>(pFast, SOCKET_EVENTS.PARTICIPANT_RESULT);
    const slowResP = waitForEvent<any>(pSlow, SOCKET_EVENTS.PARTICIPANT_RESULT);
    const projClosedP = waitForEvent<any>(projSocket, SOCKET_EVENTS.QUESTION_CLOSED);

    hostSocket.emit(SOCKET_EVENTS.HOST_CLOSE_QUESTION);

    const [fastRes, slowRes, projClosed] = await Promise.all([fastResP, slowResP, projClosedP]);
    expect(fastRes.isCorrect).toBe(true);
    expect(slowRes.isCorrect).toBe(true);
    expect(fastRes.pointsEarned).toBeGreaterThan(slowRes.pointsEarned);
    expect(fastRes.rank).toBe(1);
    expect(slowRes.rank).toBe(2);
    expect(projClosed.correctOptionId).toBe(q1CorrectOptId);

    // LateCharlie tries to submit after question closed -> rejected!
    const lateAckP = waitForEvent<any>(pLate, SOCKET_EVENTS.ANSWER_ACK);
    pLate.emit(SOCKET_EVENTS.ANSWER_SUBMIT, { questionId: q1Id, optionId: q1CorrectOptId });
    const lateAck = await lateAckP;
    expect(lateAck.accepted).toBe(false);

    // Reveal Top 5
    const top5P = waitForEvent<any>(projSocket, SOCKET_EVENTS.LEADERBOARD_TOP5);
    hostSocket.emit(SOCKET_EVENTS.HOST_REVEAL_LEADERBOARD);
    const top5Payload = await top5P;
    expect(top5Payload.top5[0].displayName).toBe('FastAlice');
    expect(top5Payload.top5[1].displayName).toBe('SlowBob');

    // End Event -> Podium & Final Rankings persisted
    const endP = waitForEvent<any>(projSocket, SOCKET_EVENTS.EVENT_ENDED);
    hostSocket.emit(SOCKET_EVENTS.HOST_END_EVENT);
    const endPayload = await endP;
    expect(endPayload.podium[0].displayName).toBe('FastAlice');

    const resultsRes = await request(baseUrl)
      .get(`/api/events/${sessionId}/results`)
      .set('Cookie', hostCookie)
      .expect(200);
    expect(resultsRes.body.rankings).toHaveLength(3);
    expect(resultsRes.body.rankings[0].displayName).toBe('FastAlice');

    hostSocket.disconnect();
    projSocket.disconnect();
    pFast.disconnect();
    pSlow.disconnect();
    pLate.disconnect();
  });
});
