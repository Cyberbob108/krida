import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { SOCKET_EVENTS } from '@mitraa/shared';
import { AuthService } from '../auth/auth.service';
import { ADMIN_COOKIE_NAME } from '../auth/auth.guard';
import { EventsService } from '../events/events.service';
import { RedisService } from '../redis/redis.service';
import { DatabaseService } from '../database/database.service';
import { QuizEngineService } from './quiz-engine.service';
import { SecureLogger } from '../common/logger';
import { loadConfig } from '../config/env';

type SocketRole = 'participant' | 'projector' | 'host';

interface SocketSessionData {
  role: SocketRole;
  sessionId: string;
  participantId?: string;
  displayName?: string;
  adminId?: string;
  lastAnswerAt?: number;
}

function parseCookies(header?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    out[key] = val;
  }
  return out;
}

@WebSocketGateway({
  maxHttpBufferSize: 16_384,
  allowRequest: (req, callback) => {
    const origin = req.headers.origin;
    if (!origin) return callback(null, true);
    const allowed = loadConfig().corsOrigins;
    if (allowed.includes('*') || allowed.includes(origin)) {
      return callback(null, true);
    }
    try {
      const originUrl = new URL(origin);
      const reqHost = (req.headers['x-forwarded-host'] as string | undefined)?.split(',')[0]?.trim() || req.headers.host;
      const reqProto = (req.headers['x-forwarded-proto'] as string | undefined)?.split(',')[0]?.trim();
      const expectedProto = reqProto === 'https' ? 'https:' : undefined;
      if (reqHost && originUrl.host === reqHost && (!expectedProto || originUrl.protocol === expectedProto)) {
        return callback(null, true);
      }
    } catch {
      // ignore invalid origin URL
    }
    return callback('Origin not allowed by WebSocket CORS policy', false);
  },
  cors: {
    origin: true,
    credentials: true,
  },
})
export class QuizEngineGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server!: Server;

  private readonly countBroadcastTimers = new Map<string, NodeJS.Timeout>();

  constructor(
    private readonly authService: AuthService,
    private readonly eventsService: EventsService,
    private readonly redis: RedisService,
    private readonly db: DatabaseService,
    private readonly engine: QuizEngineService,
    private readonly logger: SecureLogger,
  ) {
    this.engine.registerAutoCloseHandler(async (sessionId) => {
      await this.broadcastQuestionClose(sessionId);
    });
  }

  private eventRoom(sessionId: string): string {
    return `event:${sessionId}`;
  }

  private hostRoom(sessionId: string): string {
    return `host:${sessionId}`;
  }

  private projectorRoom(sessionId: string): string {
    return `projector:${sessionId}`;
  }

  private participantRoom(participantId: string): string {
    return `participant:${participantId}`;
  }

  private scheduleCountBroadcast(sessionId: string): void {
    if (this.countBroadcastTimers.has(sessionId)) return;
    const timer = setTimeout(async () => {
      this.countBroadcastTimers.delete(sessionId);
      const count = await this.redis.getConnectedCount(sessionId);
      this.server.to(this.eventRoom(sessionId)).emit(SOCKET_EVENTS.PARTICIPANT_COUNT, { count });
    }, 150);
    this.countBroadcastTimers.set(sessionId, timer);
  }

  async handleConnection(client: Socket): Promise<void> {
    try {
      const auth = (client.handshake.auth || {}) as Record<string, string>;
      const role = auth.role as SocketRole;

      if (role === 'participant') {
        const token = auth.participantToken;
        if (!token) throw new Error('Missing participantToken');
        const p = await this.eventsService.verifyParticipantToken(token);
        const data: SocketSessionData = {
          role: 'participant',
          sessionId: p.sessionId,
          participantId: p.participantId,
          displayName: p.displayName,
        };
        client.data = data;
        await client.join([this.eventRoom(p.sessionId), this.participantRoom(p.participantId)]);
        await this.redis.markParticipantConnected(p.sessionId, p.participantId);
        this.server.to(this.projectorRoom(p.sessionId)).to(this.hostRoom(p.sessionId)).emit(
          SOCKET_EVENTS.PARTICIPANT_JOINED,
          { participantId: p.participantId, displayName: p.displayName },
        );
        this.scheduleCountBroadcast(p.sessionId);
        await this.sendSyncState(client, data, p.totalScore);
        return;
      }

      if (role === 'projector') {
        const sessionId = auth.sessionId;
        const projectorToken = auth.projectorToken;
        const ok = await this.eventsService.verifyProjectorToken(sessionId, projectorToken);
        if (!ok) throw new Error('Invalid projector token');
        const data: SocketSessionData = { role: 'projector', sessionId };
        client.data = data;
        await client.join([this.eventRoom(sessionId), this.projectorRoom(sessionId)]);
        await this.sendSyncState(client, data);
        return;
      }

      if (role === 'host') {
        const sessionId = auth.sessionId;
        const cookies = parseCookies(client.handshake.headers.cookie);
        const jwtToken = auth.token || cookies[ADMIN_COOKIE_NAME];
        if (!jwtToken || !sessionId) throw new Error('Missing host credentials');
        const admin = await this.authService.verifyToken(jwtToken);
        await this.eventsService.getEventForHost(admin, sessionId);
        const data: SocketSessionData = {
          role: 'host',
          sessionId,
          adminId: admin.sub,
        };
        client.data = data;
        await client.join([this.eventRoom(sessionId), this.hostRoom(sessionId)]);
        await this.sendSyncState(client, data);
        return;
      }

      throw new Error('Unknown socket role');
    } catch (err) {
      this.logger.warn('ws.auth_rejected', { reason: (err as Error).message });
      client.emit(SOCKET_EVENTS.ERROR, { code: 'UNAUTHORIZED', message: 'Authentication failed.' });
      client.disconnect(true);
    }
  }

  handleDisconnect(_client: Socket): void {
    // Reconnection supported seamlessly without clearing participant scores or identity
  }

  private async sendSyncState(
    client: Socket,
    data: SocketSessionData,
    knownScore?: number,
  ): Promise<void> {
    const state = await this.engine.getOrRestoreState(data.sessionId);
    const quiz = await this.engine.getOrLoadQuiz(data.sessionId);
    const count = await this.redis.getConnectedCount(data.sessionId);

    let currentQuestion = null;
    if (state.currentQuestionIndex >= 0 && state.phase === 'QUESTION_OPEN') {
      const q = quiz.questions[state.currentQuestionIndex];
      if (q) currentQuestion = this.engine.toPublicQuestion(q, quiz.questions.length);
    }

    let myTotalScore = knownScore ?? 0;
    let alreadyAnswered = false;
    let myRank = 0;
    if (data.role === 'participant' && data.participantId) {
      if (knownScore === undefined) {
        const pRes = await this.db.query<{ total_score: number }>(
          'SELECT total_score FROM participants WHERE id = $1',
          [data.participantId],
        );
        myTotalScore = pRes.rows[0]?.total_score ?? 0;
      }
      const rankInfo = await this.redis.getParticipantRank(data.sessionId, data.participantId);
      myRank = rankInfo.rank;

      if (state.currentQuestionId) {
        const aRes = await this.db.query<{ id: string }>(
          'SELECT id FROM answers WHERE event_session_id = $1 AND question_id = $2 AND participant_id = $3',
          [data.sessionId, state.currentQuestionId, data.participantId],
        );
        alreadyAnswered = aRes.rows.length > 0;
      }
    }

    const top5 = state.phase === 'LEADERBOARD' || state.phase === 'PODIUM'
      ? await this.redis.getTopLeaderboard(data.sessionId, 5)
      : [];

    client.emit(SOCKET_EVENTS.EVENT_STATE, {
      sessionId: state.sessionId,
      title: state.title,
      status: state.status,
      phase: state.phase,
      currentQuestionIndex: state.currentQuestionIndex,
      totalQuestions: state.totalQuestions,
      question: currentQuestion,
      openedAt: state.openedAt,
      deadlineAt: state.deadlineAt,
      pausedRemainingMs: state.pausedRemainingMs,
      serverNow: Date.now(),
      participantCount: count,
      myTotalScore,
      myRank,
      alreadyAnswered,
      top5,
    });
  }

  private assertHost(client: Socket): SocketSessionData {
    const data = client.data as SocketSessionData | undefined;
    if (!data || data.role !== 'host' || !data.adminId) {
      throw new Error('FORBIDDEN');
    }
    return data;
  }

  private emitHandlerError(client: Socket, err: unknown): { ok: false } {
    const msg = (err as Error).message || 'Action failed';
    const code = msg === 'FORBIDDEN' ? 'FORBIDDEN' : 'ACTION_FAILED';
    client.emit(SOCKET_EVENTS.ERROR, { code, message: msg });
    return { ok: false };
  }

  @SubscribeMessage(SOCKET_EVENTS.HOST_START_EVENT)
  async handleHostStart(@ConnectedSocket() client: Socket) {
    try {
      const host = this.assertHost(client);
      const payload = await this.engine.openQuestionByIndex(host.sessionId, 0, host.adminId!);
      this.server.to(this.eventRoom(host.sessionId)).emit(SOCKET_EVENTS.QUESTION_OPEN, payload);
      return { ok: true };
    } catch (err) {
      return this.emitHandlerError(client, err);
    }
  }

  @SubscribeMessage(SOCKET_EVENTS.HOST_NEXT_QUESTION)
  async handleHostNext(@ConnectedSocket() client: Socket) {
    try {
      const host = this.assertHost(client);
      const state = await this.engine.getOrRestoreState(host.sessionId);
      const nextIdx = state.currentQuestionIndex + 1;
      if (nextIdx >= state.totalQuestions) {
        const result = await this.engine.endEvent(host.sessionId, host.adminId!);
        this.server.to(this.eventRoom(host.sessionId)).emit(SOCKET_EVENTS.EVENT_ENDED, {
          sessionId: host.sessionId,
          top5: result.top5,
          podium: result.podium,
          totalParticipants: result.rankings.length,
        });
        return { ok: true, ended: true };
      }

      const payload = await this.engine.openQuestionByIndex(host.sessionId, nextIdx, host.adminId!);
      this.server.to(this.eventRoom(host.sessionId)).emit(SOCKET_EVENTS.QUESTION_OPEN, payload);
      return { ok: true };
    } catch (err) {
      return this.emitHandlerError(client, err);
    }
  }

  @SubscribeMessage(SOCKET_EVENTS.HOST_CLOSE_QUESTION)
  async handleHostCloseQuestion(@ConnectedSocket() client: Socket) {
    try {
      const host = this.assertHost(client);
      await this.broadcastQuestionClose(host.sessionId);
      return { ok: true };
    } catch (err) {
      return this.emitHandlerError(client, err);
    }
  }

  @SubscribeMessage(SOCKET_EVENTS.HOST_PAUSE_EVENT)
  async handleHostPause(@ConnectedSocket() client: Socket) {
    try {
      const host = this.assertHost(client);
      const res = await this.engine.pauseEvent(host.sessionId, host.adminId!);
      this.server.to(this.eventRoom(host.sessionId)).emit(SOCKET_EVENTS.EVENT_PAUSED, res);
      return { ok: true };
    } catch (err) {
      return this.emitHandlerError(client, err);
    }
  }

  @SubscribeMessage(SOCKET_EVENTS.HOST_RESUME_EVENT)
  async handleHostResume(@ConnectedSocket() client: Socket) {
    try {
      const host = this.assertHost(client);
      const res = await this.engine.resumeEvent(host.sessionId, host.adminId!);
      this.server.to(this.eventRoom(host.sessionId)).emit(SOCKET_EVENTS.EVENT_RESUMED, res);
      return { ok: true };
    } catch (err) {
      return this.emitHandlerError(client, err);
    }
  }

  @SubscribeMessage(SOCKET_EVENTS.HOST_REVEAL_LEADERBOARD)
  async handleRevealLeaderboard(@ConnectedSocket() client: Socket) {
    try {
      const host = this.assertHost(client);
      const top5 = await this.engine.revealTopFive(host.sessionId);
      this.server.to(this.eventRoom(host.sessionId)).emit(SOCKET_EVENTS.LEADERBOARD_TOP5, {
        sessionId: host.sessionId,
        top5,
      });
      return { ok: true };
    } catch (err) {
      return this.emitHandlerError(client, err);
    }
  }

  @SubscribeMessage(SOCKET_EVENTS.HOST_END_EVENT)
  async handleEndEvent(@ConnectedSocket() client: Socket) {
    try {
      const host = this.assertHost(client);
      const result = await this.engine.endEvent(host.sessionId, host.adminId!);
      this.server.to(this.eventRoom(host.sessionId)).emit(SOCKET_EVENTS.EVENT_ENDED, {
        sessionId: host.sessionId,
        top5: result.top5,
        podium: result.podium,
        totalParticipants: result.rankings.length,
      });

      for (const r of result.rankings) {
        this.server.to(this.participantRoom(r.participantId)).emit(SOCKET_EVENTS.PARTICIPANT_RESULT, {
          questionId: 'FINAL',
          answered: true,
          isCorrect: true,
          pointsEarned: 0,
          totalScore: r.totalScore,
          rank: r.rank,
          totalParticipants: result.rankings.length,
          correctOptionId: '',
        });
      }
      return { ok: true };
    } catch (err) {
      return this.emitHandlerError(client, err);
    }
  }

  @SubscribeMessage(SOCKET_EVENTS.ANSWER_SUBMIT)
  async handleAnswerSubmit(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { questionId?: string; optionId?: string },
  ) {
    const data = client.data as SocketSessionData | undefined;
    if (!data || data.role !== 'participant' || !data.participantId) {
      client.emit(SOCKET_EVENTS.ERROR, { code: 'FORBIDDEN', message: 'Only participants may submit answers.' });
      return;
    }

    const now = Date.now();
    if (data.lastAnswerAt && now - data.lastAnswerAt < 150) {
      client.emit(SOCKET_EVENTS.ANSWER_ACK, {
        questionId: body?.questionId || '',
        accepted: false,
        reason: 'RATE_LIMITED',
      });
      return;
    }
    data.lastAnswerAt = now;

    if (!body?.questionId || !body?.optionId) {
      client.emit(SOCKET_EVENTS.ANSWER_ACK, {
        questionId: body?.questionId || '',
        accepted: false,
        reason: 'INVALID_PAYLOAD',
      });
      return;
    }

    const res = await this.engine.submitAnswer({
      sessionId: data.sessionId,
      participantId: data.participantId,
      displayName: data.displayName || 'Participant',
      questionId: body.questionId,
      optionId: body.optionId,
    });

    client.emit(SOCKET_EVENTS.ANSWER_ACK, {
      questionId: body.questionId,
      accepted: res.accepted,
      reason: res.reason,
    });

    if (res.accepted) {
      this.server.to(this.hostRoom(data.sessionId)).to(this.projectorRoom(data.sessionId)).emit(
        SOCKET_EVENTS.ANSWER_STATS,
        {
          sessionId: data.sessionId,
          questionId: body.questionId,
          totalAnswers: res.totalAnswers || 0,
          optionCounts: res.optionStats || {},
        },
      );
    }
  }

  private async broadcastQuestionClose(sessionId: string): Promise<void> {
    const result = await this.engine.closeCurrentQuestion(sessionId);
    if (!result) return;

    this.server.to(this.eventRoom(sessionId)).emit(SOCKET_EVENTS.QUESTION_CLOSED, result.closedPayload);

    for (const p of result.participantResults) {
      this.server.to(this.participantRoom(p.participantId)).emit(SOCKET_EVENTS.PARTICIPANT_RESULT, {
        questionId: result.closedPayload.questionId,
        answered: p.answered,
        isCorrect: p.isCorrect,
        pointsEarned: p.pointsEarned,
        totalScore: p.totalScore,
        rank: p.rank,
        totalParticipants: p.totalParticipants,
        correctOptionId: result.closedPayload.correctOptionId,
      });
    }
  }
}
