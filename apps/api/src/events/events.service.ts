import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import * as crypto from 'crypto';
import { EventStatus, LeaderboardEntry } from '@mitraa/shared';
import { DatabaseService } from '../database/database.service';
import { RedisService } from '../redis/redis.service';
import { QuizzesService } from '../quizzes/quizzes.service';
import { AdminUserPayload } from '../auth/auth.service';
import { AuditService } from '../audit/audit.service';
import { sanitizeDisplayName, sanitizePhoneNumber, sanitizePlainText } from '../common/sanitize';
import { loadConfig } from '../config/env';

export function hashOpaqueToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function escapeCsvCell(value: string | number): string {
  const str = String(value);
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

@Injectable()
export class EventsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly redis: RedisService,
    private readonly quizzesService: QuizzesService,
    private readonly audit: AuditService,
  ) {}

  private async generateUniquePin(): Promise<string> {
    for (let attempt = 0; attempt < 15; attempt++) {
      const pin = String(crypto.randomInt(100000, 999999));
      const existing = await this.db.query<{ id: string }>(
        "SELECT id FROM event_sessions WHERE join_pin = $1 AND status <> 'ENDED'",
        [pin],
      );
      if (existing.rows.length === 0) return pin;
    }
    throw new Error('Failed to generate unique event PIN.');
  }

  private resolveJoinBaseUrl(requestBaseUrl?: string): string {
    const config = loadConfig();
    if (config.publicJoinBaseUrl && config.publicJoinBaseUrl !== 'auto') {
      return config.publicJoinBaseUrl.replace(/\/+$/, '');
    }
    if (requestBaseUrl) {
      return requestBaseUrl.replace(/\/+$/, '');
    }
    return config.appUrl.replace(/\/+$/, '');
  }

  async createEvent(
    user: AdminUserPayload,
    input: { quizId: string; title?: string },
    requestBaseUrl?: string,
  ) {
    const quiz = await this.quizzesService.getQuizWithQuestions(input.quizId, user);
    if (quiz.questions.length === 0) {
      throw new BadRequestException('Cannot launch an event for a quiz with zero questions.');
    }

    const sessionId = crypto.randomUUID();
    const joinPin = await this.generateUniquePin();
    const projectorToken = crypto.randomBytes(32).toString('base64url');
    const projectorTokenHash = hashOpaqueToken(projectorToken);
    const title = sanitizePlainText(input.title || quiz.title, 200) || quiz.title;

    await this.db.query(
      `INSERT INTO event_sessions (id, quiz_id, host_admin_id, title, join_pin, projector_token_hash, status)
       VALUES ($1, $2, $3, $4, $5, $6, 'LOBBY')`,
      [sessionId, quiz.id, user.sub, title, joinPin, projectorTokenHash],
    );

    await this.redis.setEventState({
      sessionId,
      quizId: quiz.id,
      title,
      joinPin,
      status: 'LOBBY',
      phase: 'IDLE',
      currentQuestionIndex: -1,
      currentQuestionId: null,
      openedAt: null,
      deadlineAt: null,
      pausedRemainingMs: null,
      totalQuestions: quiz.questions.length,
      leaderboardInterval: quiz.leaderboardInterval,
      scoringMinRatio: quiz.scoringMinRatio,
    });

    await this.audit.log({
      actorAdminId: user.sub,
      action: 'EVENT_CREATED',
      resourceType: 'event_session',
      resourceId: sessionId,
      metadata: { quizId: quiz.id },
    });

    const joinBaseUrl = this.resolveJoinBaseUrl(requestBaseUrl);
    return {
      sessionId,
      quizId: quiz.id,
      title,
      joinPin,
      status: 'LOBBY' as EventStatus,
      projectorToken,
      joinUrl: `${joinBaseUrl}/join?pin=${joinPin}`,
      projectorUrl: `/projector/${sessionId}?token=${projectorToken}`,
      totalQuestions: quiz.questions.length,
    };
  }

  async listEvents(user: AdminUserPayload) {
    const query =
      user.role === 'SUPER_ADMIN'
        ? `SELECT es.id, es.quiz_id, es.title, es.join_pin, es.status, es.current_question_index,
                  es.started_at, es.ended_at, es.created_at, COUNT(p.id)::int AS participant_count
           FROM event_sessions es
           LEFT JOIN participants p ON p.event_session_id = es.id
           GROUP BY es.id
           ORDER BY es.created_at DESC`
        : `SELECT es.id, es.quiz_id, es.title, es.join_pin, es.status, es.current_question_index,
                  es.started_at, es.ended_at, es.created_at, COUNT(p.id)::int AS participant_count
           FROM event_sessions es
           LEFT JOIN participants p ON p.event_session_id = es.id
           WHERE es.host_admin_id = $1
           GROUP BY es.id
           ORDER BY es.created_at DESC`;

    const res = await this.db.query<{
      id: string;
      quiz_id: string;
      title: string;
      join_pin: string;
      status: EventStatus;
      current_question_index: number;
      started_at: string | null;
      ended_at: string | null;
      created_at: string;
      participant_count: number;
    }>(query, user.role === 'SUPER_ADMIN' ? [] : [user.sub]);

    return res.rows.map((r) => ({
      sessionId: r.id,
      quizId: r.quiz_id,
      title: r.title,
      joinPin: r.join_pin,
      status: r.status,
      currentQuestionIndex: r.current_question_index,
      participantCount: Number(r.participant_count || 0),
      startedAt: r.started_at,
      endedAt: r.ended_at,
      createdAt: r.created_at,
    }));
  }

  async getEventForHost(user: AdminUserPayload, sessionId: string, requestBaseUrl?: string) {
    const res = await this.db.query<{
      id: string;
      quiz_id: string;
      host_admin_id: string;
      title: string;
      join_pin: string;
      status: EventStatus;
      current_question_index: number;
      started_at: string | null;
      ended_at: string | null;
      created_at: string;
    }>('SELECT * FROM event_sessions WHERE id = $1', [sessionId]);

    const row = res.rows[0];
    if (!row) throw new NotFoundException('Event session not found.');
    if (user.role !== 'SUPER_ADMIN' && row.host_admin_id !== user.sub) {
      throw new ForbiddenException('You do not have permission to manage this event.');
    }

    const quiz = await this.quizzesService.getQuizWithQuestions(row.quiz_id);
    const participantsRes = await this.db.query<{
      id: string;
      display_name: string;
      phone_number: string;
      total_score: number;
      correct_count: number;
      total_correct_time_ms: number;
      joined_at: string;
    }>(
      `SELECT id, display_name, phone_number, total_score, correct_count, total_correct_time_ms, joined_at
       FROM participants WHERE event_session_id = $1 ORDER BY total_score DESC, total_correct_time_ms ASC`,
      [sessionId],
    );

    const liveState = await this.redis.getEventState(sessionId);
    const top5 = await this.redis.getTopLeaderboard(sessionId, 5);
    const joinBaseUrl = this.resolveJoinBaseUrl(requestBaseUrl);

    return {
      sessionId: row.id,
      quizId: row.quiz_id,
      title: row.title,
      joinPin: row.join_pin,
      joinUrl: `${joinBaseUrl}/join?pin=${row.join_pin}`,
      status: liveState?.status || row.status,
      phase: liveState?.phase || (row.status === 'ENDED' ? 'PODIUM' : 'IDLE'),
      currentQuestionIndex: liveState?.currentQuestionIndex ?? row.current_question_index,
      totalQuestions: quiz.questions.length,
      leaderboardInterval: quiz.leaderboardInterval,
      questions: quiz.questions,
      participants: participantsRes.rows.map((p) => ({
        participantId: p.id,
        displayName: p.display_name,
        phoneNumber: p.phone_number,
        totalScore: p.total_score,
        correctCount: p.correct_count,
        totalCorrectTimeMs: p.total_correct_time_ms,
        joinedAt: p.joined_at,
      })),
      top5,
      startedAt: row.started_at,
      endedAt: row.ended_at,
    };
  }

  async rotateProjectorToken(user: AdminUserPayload, sessionId: string) {
    await this.getEventForHost(user, sessionId);
    const projectorToken = crypto.randomBytes(32).toString('base64url');
    await this.db.query('UPDATE event_sessions SET projector_token_hash = $1 WHERE id = $2', [
      hashOpaqueToken(projectorToken),
      sessionId,
    ]);
    await this.audit.log({
      actorAdminId: user.sub,
      action: 'PROJECTOR_TOKEN_ROTATED',
      resourceType: 'event_session',
      resourceId: sessionId,
    });
    return {
      projectorToken,
      projectorUrl: `/projector/${sessionId}?token=${projectorToken}`,
    };
  }

  async joinByPin(input: { pin: string; displayName: string; phoneNumber?: string }) {
    const pin = input.pin.trim();
    const displayName = sanitizeDisplayName(input.displayName);
    if (displayName.length < 2) {
      throw new BadRequestException('Display name must be at least 2 valid characters.');
    }

    let phoneNumber: string;
    try {
      phoneNumber = sanitizePhoneNumber(input.phoneNumber);
    } catch (err) {
      throw new BadRequestException((err as Error).message);
    }

    const sessionRes = await this.db.query<{
      id: string;
      quiz_id: string;
      title: string;
      join_pin: string;
      status: EventStatus;
    }>("SELECT id, quiz_id, title, join_pin, status FROM event_sessions WHERE join_pin = $1 AND status <> 'ENDED'", [
      pin,
    ]);

    const session = sessionRes.rows[0];
    if (!session) {
      throw new NotFoundException('Invalid or ended event PIN.');
    }

    const maxParticipants = Number(process.env.MAX_PARTICIPANTS_PER_EVENT || 500);
    const countRes = await this.db.query<{ cnt: number }>(
      'SELECT COUNT(*)::int AS cnt FROM participants WHERE event_session_id = $1',
      [session.id],
    );
    if (Number(countRes.rows[0]?.cnt || 0) >= maxParticipants) {
      throw new BadRequestException('This event session has reached maximum participant capacity.');
    }

    const participantId = crypto.randomUUID();
    const participantToken = crypto.randomBytes(32).toString('base64url');
    const tokenHash = hashOpaqueToken(participantToken);

    await this.db.query(
      `INSERT INTO participants (id, event_session_id, display_name, phone_number, token_hash)
       VALUES ($1, $2, $3, $4, $5)`,
      [participantId, session.id, displayName, phoneNumber, tokenHash],
    );

    await this.redis.upsertParticipantLeaderboard(session.id, participantId, displayName, 0, 0, 0);
    await this.redis.markParticipantConnected(session.id, participantId);

    return {
      sessionId: session.id,
      eventTitle: session.title,
      joinPin: session.join_pin,
      status: session.status,
      participantId,
      displayName,
      participantToken,
    };
  }

  async verifyParticipantToken(token: string) {
    const tokenHash = hashOpaqueToken(token);
    const res = await this.db.query<{
      id: string;
      event_session_id: string;
      display_name: string;
      total_score: number;
      correct_count: number;
      total_correct_time_ms: number;
    }>(
      `SELECT id, event_session_id, display_name, total_score, correct_count, total_correct_time_ms
       FROM participants WHERE token_hash = $1`,
      [tokenHash],
    );
    const p = res.rows[0];
    if (!p) throw new UnauthorizedException('Invalid participant session.');
    return {
      participantId: p.id,
      sessionId: p.event_session_id,
      displayName: p.display_name,
      totalScore: p.total_score,
      correctCount: p.correct_count,
      totalCorrectTimeMs: p.total_correct_time_ms,
    };
  }

  async verifyProjectorToken(sessionId: string, token: string): Promise<boolean> {
    if (!token) return false;
    const res = await this.db.query<{ projector_token_hash: string }>(
      'SELECT projector_token_hash FROM event_sessions WHERE id = $1',
      [sessionId],
    );
    const row = res.rows[0];
    if (!row) return false;
    const candidate = Buffer.from(hashOpaqueToken(token), 'hex');
    const expected = Buffer.from(row.projector_token_hash, 'hex');
    if (candidate.length !== expected.length) return false;
    return crypto.timingSafeEqual(candidate, expected);
  }

  async getProjectorSnapshot(sessionId: string, projectorToken: string, requestBaseUrl?: string) {
    const valid = await this.verifyProjectorToken(sessionId, projectorToken);
    if (!valid) throw new UnauthorizedException('Invalid projector access token.');

    const sessionRes = await this.db.query<{
      id: string;
      title: string;
      join_pin: string;
      status: EventStatus;
    }>('SELECT id, title, join_pin, status FROM event_sessions WHERE id = $1', [sessionId]);
    const session = sessionRes.rows[0];
    if (!session) throw new NotFoundException('Event not found.');

    const participantsRes = await this.db.query<{ id: string; display_name: string }>(
      'SELECT id, display_name FROM participants WHERE event_session_id = $1 ORDER BY joined_at ASC LIMIT 300',
      [sessionId],
    );

    const liveState = await this.redis.getEventState(sessionId);
    const top5 = await this.redis.getTopLeaderboard(sessionId, 5);
    const joinBaseUrl = this.resolveJoinBaseUrl(requestBaseUrl);

    return {
      sessionId: session.id,
      title: session.title,
      joinPin: session.join_pin,
      joinUrl: `${joinBaseUrl}/join?pin=${session.join_pin}`,
      status: liveState?.status || session.status,
      phase: liveState?.phase || (session.status === 'ENDED' ? 'PODIUM' : 'IDLE'),
      participantCount: participantsRes.rows.length,
      participants: participantsRes.rows.map((p) => ({
        participantId: p.id,
        displayName: p.display_name,
      })),
      top5,
    };
  }

  async getEventResults(user: AdminUserPayload, sessionId: string) {
    const event = await this.getEventForHost(user, sessionId);
    const finalRes = await this.db.query<{
      participant_id: string;
      display_name: string;
      rank: number;
      total_score: number;
      correct_count: number;
      total_correct_time_ms: number;
    }>(
      `SELECT participant_id, display_name, rank, total_score, correct_count, total_correct_time_ms
       FROM final_rankings WHERE event_session_id = $1 ORDER BY rank ASC`,
      [sessionId],
    );

    const phoneMap = new Map(event.participants.map((p) => [p.participantId, p.phoneNumber]));
    const rankings: Array<LeaderboardEntry & { phoneNumber: string }> =
      finalRes.rows.length > 0
        ? finalRes.rows.map((r) => ({
            participantId: r.participant_id,
            displayName: r.display_name,
            phoneNumber: phoneMap.get(r.participant_id) || '',
            rank: r.rank,
            totalScore: r.total_score,
            correctCount: r.correct_count,
            totalCorrectTimeMs: r.total_correct_time_ms,
          }))
        : event.participants.map((p, idx) => ({
            participantId: p.participantId,
            displayName: p.displayName,
            phoneNumber: p.phoneNumber,
            rank: idx + 1,
            totalScore: p.totalScore,
            correctCount: p.correctCount,
            totalCorrectTimeMs: p.totalCorrectTimeMs,
          }));

    return {
      sessionId: event.sessionId,
      title: event.title,
      joinPin: event.joinPin,
      status: event.status,
      totalParticipants: event.participants.length,
      rankings,
    };
  }

  async exportResultsCsv(user: AdminUserPayload, sessionId: string): Promise<string> {
    const results = await this.getEventResults(user, sessionId);
    const header = [
      'Rank',
      'Participant Name',
      'Phone Number',
      'Total Score',
      'Correct Answers',
      'Cumulative Time (ms)',
    ];
    const lines = [header.map(escapeCsvCell).join(',')];
    for (const r of results.rankings) {
      lines.push(
        [
          r.rank,
          r.displayName,
          r.phoneNumber,
          r.totalScore,
          r.correctCount,
          r.totalCorrectTimeMs,
        ]
          .map(escapeCsvCell)
          .join(','),
      );
    }
    return lines.join('\n');
  }
}
