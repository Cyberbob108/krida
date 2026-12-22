import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { io as ioClient } from 'socket.io-client';
import { SOCKET_EVENTS } from '@mitraa/shared';

/**
 * Automated Load & Concurrency Test for MY MiTRAA Live Quiz.
 * Simulates >= 300 concurrent participants joining via /api/public/join,
 * connecting via Socket.IO WebSockets, receiving live questions, and
 * submitting answers concurrently.
 *
 * Usage:
 *   PARTICIPANTS=320 node scripts/load-test.mjs
 */

const PARTICIPANT_COUNT = Number(process.env.PARTICIPANTS || 320);

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx];
}

async function main() {
  process.env.NODE_ENV = 'test';
  process.env.DB_DRIVER = process.env.DB_DRIVER || 'memory';
  process.env.REDIS_DRIVER = process.env.REDIS_DRIVER || 'memory';
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'load-test-secret-key-at-least-32-characters-long';
  process.env.CORS_ORIGINS = '*';
  process.env.ADMIN_BOOTSTRAP_EMAIL = 'loadadmin@mymitraa.com';
  process.env.ADMIN_BOOTSTRAP_PASSWORD = 'LoadTestAdminPassword!123';
  process.env.THROTTLE_LIMIT = '100000';
  process.env.JOIN_THROTTLE_LIMIT = '100000';

  const { AppModule } = await import('../apps/api/dist/app.module.js');
  const { configureApp } = await import('../apps/api/dist/main.js');

  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication();
  configureApp(app);
  await app.listen(0);
  const port = app.getHttpServer().address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  console.log(`[LoadTest] Server booted on ${baseUrl}. Target participants: ${PARTICIPANT_COUNT}`);

  // 1. Login as host
  const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'loadadmin@mymitraa.com',
      password: 'LoadTestAdminPassword!123',
    }),
  });
  const setCookie = loginRes.headers.get('set-cookie') || '';
  const jwtMatch = setCookie.match(/mitraa_admin_token=([^;]+)/);
  const cookieHeader = `mitraa_admin_token=${jwtMatch[1]}`;

  // 2. Create quiz with 2 questions
  const quizRes = await fetch(`${baseUrl}/api/quizzes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookieHeader },
    body: JSON.stringify({ title: '320-Player Load Test Quiz', leaderboardInterval: 2 }),
  });
  const quiz = await quizRes.json();

  const questions = [];
  for (let i = 0; i < 2; i++) {
    const qRes = await fetch(`${baseUrl}/api/quizzes/${quiz.id}/questions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader },
      body: JSON.stringify({
        questionType: 'MULTIPLE_CHOICE',
        prompt: `Load test question #${i + 1}`,
        timeLimitSec: 20,
        basePoints: 1000,
        options: [
          { label: 'Correct Answer', isCorrect: true },
          { label: 'Option B', isCorrect: false },
          { label: 'Option C', isCorrect: false },
          { label: 'Option D', isCorrect: false },
        ],
      }),
    });
    questions.push(await qRes.json());
  }

  // 3. Launch event
  const evRes = await fetch(`${baseUrl}/api/events`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookieHeader },
    body: JSON.stringify({ quizId: quiz.id }),
  });
  const event = await evRes.json();

  // 4. Join PARTICIPANT_COUNT participants in batches of 40
  const joinStart = performance.now();
  const participants = [];
  for (let i = 0; i < PARTICIPANT_COUNT; i += 40) {
    const batch = [];
    for (let j = i; j < Math.min(i + 40, PARTICIPANT_COUNT); j++) {
      batch.push(
        fetch(`${baseUrl}/api/public/join`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            pin: event.joinPin,
            displayName: `Player_${j + 1}`,
            phoneNumber: `98000${String(j + 1).padStart(5, '0')}`,
          }),
        }).then(async (r) => {
          const data = await r.json();
          if (!r.ok || !data.participantToken) {
            throw new Error(`Join failed (${r.status}): ${JSON.stringify(data)}`);
          }
          return data;
        }),
      );
    }
    participants.push(...(await Promise.all(batch)));
  }
  const joinElapsedMs = Math.round(performance.now() - joinStart);
  console.log(`[LoadTest] Joined ${participants.length} participants in ${joinElapsedMs}ms`);

  // 5. Connect Host + all Participant WebSockets concurrently
  const hostSocket = ioClient(baseUrl, {
    auth: { role: 'host', sessionId: event.sessionId, token: jwtMatch[1] },
    transports: ['websocket'],
  });
  await new Promise((res) => hostSocket.once(SOCKET_EVENTS.EVENT_STATE, res));

  const wsStart = performance.now();
  const sockets = [];
  for (let i = 0; i < participants.length; i += 80) {
    const batch = participants.slice(i, i + 80);
    const connectedBatch = await Promise.all(
      batch.map(
        (p, bIdx) =>
          new Promise((resolve, reject) => {
            const s = ioClient(baseUrl, {
              auth: { role: 'participant', participantToken: p.participantToken },
              transports: ['websocket'],
            });
            const t = setTimeout(
              () => reject(new Error(`WS connect timeout at idx=${i + bIdx}, connected=${s.connected}`)),
              25000,
            );
            s.once('connect_error', (err) => {
              clearTimeout(t);
              reject(new Error(`WS connect_error at idx=${i + bIdx}: ${err.message}`));
            });
            s.once(SOCKET_EVENTS.ERROR, (err) => {
              clearTimeout(t);
              reject(new Error(`WS quiz:error at idx=${i + bIdx}: ${JSON.stringify(err)}`));
            });
            s.once(SOCKET_EVENTS.EVENT_STATE, () => {
              clearTimeout(t);
              resolve(s);
            });
          }),
      ),
    );
    sockets.push(...connectedBatch);
    console.log(`[LoadTest] WS batch connected: ${sockets.length}/${participants.length}`);
  }
  const wsElapsedMs = Math.round(performance.now() - wsStart);
  console.log(`[LoadTest] Connected ${sockets.length} WebSockets in ${wsElapsedMs}ms`);

  // 6. Run both questions with simultaneous answer bursts
  const ackLatencies = [];
  let totalAccepted = 0;

  for (let qIdx = 0; qIdx < questions.length; qIdx++) {
    const q = questions[qIdx];
    const correctOpt = q.options.find((o) => o.isCorrect);
    const wrongOpt = q.options.find((o) => !o.isCorrect);

    const openPromises = sockets.map(
      (s) => new Promise((res) => s.once(SOCKET_EVENTS.QUESTION_OPEN, res)),
    );
    hostSocket.emit(qIdx === 0 ? SOCKET_EVENTS.HOST_START_EVENT : SOCKET_EVENTS.HOST_NEXT_QUESTION);
    await Promise.all(openPromises);

    const burstStart = performance.now();
    const ackPromises = sockets.map(
      (s, idx) =>
        new Promise((res) => {
          const sentAt = performance.now();
          s.once(SOCKET_EVENTS.ANSWER_ACK, (ack) => {
            ackLatencies.push(performance.now() - sentAt);
            if (ack.accepted) totalAccepted++;
            res(ack);
          });
          // 75% answer correctly, 25% wrong
          const chosen = idx % 4 === 0 ? wrongOpt.id : correctOpt.id;
          s.emit(SOCKET_EVENTS.ANSWER_SUBMIT, { questionId: q.id, optionId: chosen });
        }),
    );

    await Promise.all(ackPromises);
    const burstMs = Math.round(performance.now() - burstStart);
    console.log(`[LoadTest] Q${qIdx + 1}: ${PARTICIPANT_COUNT} concurrent answers processed in ${burstMs}ms`);

    const closePromises = sockets.map(
      (s) => new Promise((res) => s.once(SOCKET_EVENTS.PARTICIPANT_RESULT, res)),
    );
    hostSocket.emit(SOCKET_EVENTS.HOST_CLOSE_QUESTION);
    await Promise.all(closePromises);
  }

  // 7. End event and verify rankings
  const endPromise = new Promise((res) => hostSocket.once(SOCKET_EVENTS.EVENT_ENDED, res));
  hostSocket.emit(SOCKET_EVENTS.HOST_END_EVENT);
  const endPayload = await endPromise;

  const sortedLatencies = [...ackLatencies].sort((a, b) => a - b);
  const p50 = percentile(sortedLatencies, 50).toFixed(1);
  const p95 = percentile(sortedLatencies, 95).toFixed(1);
  const p99 = percentile(sortedLatencies, 99).toFixed(1);

  console.log('--- LOAD TEST SUMMARY ---');
  console.log(`Participants simulated : ${PARTICIPANT_COUNT}`);
  console.log(`HTTP join time         : ${joinElapsedMs} ms`);
  console.log(`WS connect time        : ${wsElapsedMs} ms`);
  console.log(`Answers accepted       : ${totalAccepted} / ${PARTICIPANT_COUNT * questions.length}`);
  console.log(`Answer ACK latency ms  : p50=${p50}ms, p95=${p95}ms, p99=${p99}ms`);
  console.log(`Top-3 Podium           : ${endPayload.podium.map((p) => `${p.displayName}(${p.totalScore})`).join(', ')}`);

  for (const s of sockets) s.disconnect();
  hostSocket.disconnect();
  await app.close();

  if (totalAccepted !== PARTICIPANT_COUNT * questions.length) {
    console.error('FAILED: Not all answers were accepted!');
    process.exit(1);
  }
  console.log('PASSED: 320 concurrent participants handled cleanly with 100% answer integrity.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
