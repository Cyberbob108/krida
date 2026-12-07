import { Injectable, OnModuleDestroy } from '@nestjs/common';
import * as crypto from 'crypto';
import {
  calculateQuestionScore,
  LeaderboardEntry,
  OptionDistributionItem,
  PublicQuestionDto,
  QuestionClosedPayload,
  QuestionOpenPayload,
  rankLeaderboardEntries,
} from '@mitraa/shared';
import { DatabaseService } from '../database/database.service';
import { LiveEventState, RedisService } from '../redis/redis.service';
import { QuestionRecord, QuizzesService } from '../quizzes/quizzes.service';
import { AuditService } from '../audit/audit.service';
import { SecureLogger } from '../common/logger';

export interface ActiveQuizCache {
  quizId: string;
  scoringMinRatio: number;
  leaderboardInterval: number;
  questions: QuestionRecord[];
}

@Injectable()
export class QuizEngineService implements OnModuleDestroy {
  private readonly quizCache = new Map<string, ActiveQuizCache>();
  private readonly timers = new Map<string, NodeJS.Timeout>();
  private readonly closingLocks = new Set<string>();
  private onQuestionAutoClose?: (sessionId: string) => Promise<void>;

  constructor(
    private readonly db: DatabaseService,
    private readonly redis: RedisService,
    private readonly quizzesService: QuizzesService,
    private readonly audit: AuditService,
    private readonly logger: SecureLogger,
  ) {}

  onModuleDestroy(): void {
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
  }

  registerAutoCloseHandler(handler: (sessionId: string) => Promise<void>): void {
    this.onQuestionAutoClose = handler;
  }

  private clearTimer(sessionId: string): void {
    const existing = this.timers.get(sessionId);
    if (existing) {
      clearTimeout(timerRef(existing));
      this.timers.delete(sessionId);
    }
  }

  private scheduleTimer(sessionId: string, delayMs: number): void {
    this.clearTimer(sessionId);
    const timer = setTimeout(() => {
      this.timers.delete(sessionId);
      if (this.onQuestionAutoClose) {
        this.onQuestionAutoClose(sessionId).catch((err) =>
          this.logger.error('engine.auto_close_failed', { sessionId, error: (err as Error).message }),
        );
      }
    }, Math.max(50, delayMs));
    this.timers.set(sessionId, timer);
  }

  async getOrLoadQuiz(sessionId: string): Promise<ActiveQuizCache> {
    const state = await this.getOrRestoreState(sessionId);
    const cached = this.quizCache.get(state.quizId);
    if (cached) return cached;

    const quiz = await this.quizzesService.getQuizWithQuestions(state.quizId);
    const entry: ActiveQuizCache = {
      quizId: quiz.id,
      scoringMinRatio: quiz.scoringMinRatio,
      leaderboardInterval: quiz.leaderboardInterval,
      questions: quiz.questions,
    };
    this.quizCache.set(quiz.id, entry);
    return entry;
  }

  async getOrRestoreState(sessionId: string): Promise<LiveEventState> {
    const existing = await this.redis.getEventState(sessionId);
    if (existing) return existing;

    const res = await this.db.query<{
      id: string;
      quiz_id: string;
      title: string;
      join_pin: string;
      status: 'LOBBY' | 'LIVE' | 'PAUSED' | 'ENDED';
      current_question_index: number;
    }>('SELECT id, quiz_id, title, join_pin, status, current_question_index FROM event_sessions WHERE id = $1', [
      sessionId,
    ]);
    const row = res.rows[0];
    if (!row) throw new Error('Event session not found.');

    const quiz = await this.quizzesService.getQuizWithQuestions(row.quiz_id);
    const restored: LiveEventState = {
      sessionId: row.id,
      quizId: row.quiz_id,
      title: row.title,
      joinPin: row.join_pin,
      status: row.status,
      phase: row.status === 'ENDED' ? 'PODIUM' : 'IDLE',
      currentQuestionIndex: row.current_question_index,
      currentQuestionId: null,
      openedAt: null,
      deadlineAt: null,
      pausedRemainingMs: null,
      totalQuestions: quiz.questions.length,
      leaderboardInterval: quiz.leaderboardInterval,
      scoringMinRatio: quiz.scoringMinRatio,
    };
    await this.redis.setEventState(restored);
    return restored;
  }

  toPublicQuestion(q: QuestionRecord, totalQuestions: number): PublicQuestionDto {
    return {
      id: q.id,
      questionType: q.questionType,
      prompt: q.prompt,
      imageUrl: q.imageUrl,
      timeLimitSec: q.timeLimitSec,
      basePoints: q.basePoints,
      orderIndex: q.orderIndex,
      totalQuestions,
      // Explicitly omit isCorrect from every public payload
      options: q.options.map((o) => ({
        id: o.id,
        label: o.label,
        optionIndex: o.optionIndex,
      })),
    };
  }

  async openQuestionByIndex(sessionId: string, questionIndex: number, actorAdminId: string): Promise<QuestionOpenPayload> {
    const quiz = await this.getOrLoadQuiz(sessionId);
    const state = await this.getOrRestoreState(sessionId);
    const question = quiz.questions[questionIndex];
    if (!question) {
      throw new Error(`No question at index ${questionIndex}`);
    }

    const now = Date.now();
    const deadlineAt = now + question.timeLimitSec * 1000;

    const nextState: LiveEventState = {
      ...state,
      status: 'LIVE',
      phase: 'QUESTION_OPEN',
      currentQuestionIndex: questionIndex,
      currentQuestionId: question.id,
      openedAt: now,
      deadlineAt,
      pausedRemainingMs: null,
    };
    await this.redis.setEventState(nextState);

    await this.db.query(
      `UPDATE event_sessions
       SET status = 'LIVE', current_question_index = $1, started_at = COALESCE(started_at, NOW())
       WHERE id = $2`,
      [questionIndex, sessionId],
    );

    this.scheduleTimer(sessionId, question.timeLimitSec * 1000);

    await this.audit.log({
      actorAdminId,
      action: 'QUESTION_OPENED',
      resourceType: 'event_session',
      resourceId: sessionId,
      metadata: { questionIndex, questionId: question.id },
    });

    return {
      sessionId,
      question: this.toPublicQuestion(question, quiz.questions.length),
      openedAt: now,
      deadlineAt,
      serverNow: now,
    };
  }

  async pauseEvent(sessionId: string, actorAdminId: string) {
    const state = await this.getOrRestoreState(sessionId);
    if (state.status !== 'LIVE') {
      throw new Error('Only a live event can be paused.');
    }

    this.clearTimer(sessionId);
    const now = Date.now();
    const remainingMs =
      state.phase === 'QUESTION_OPEN' && state.deadlineAt ? Math.max(0, state.deadlineAt - now) : null;

    const nextState: LiveEventState = {
      ...state,
      status: 'PAUSED',
      pausedRemainingMs: remainingMs,
    };
    await this.redis.setEventState(nextState);
    await this.db.query("UPDATE event_sessions SET status = 'PAUSED' WHERE id = $1", [sessionId]);

    await this.audit.log({
      actorAdminId,
      action: 'EVENT_PAUSED',
      resourceType: 'event_session',
      resourceId: sessionId,
    });

    return { sessionId, status: 'PAUSED' as const, pausedRemainingMs: remainingMs };
  }

  async resumeEvent(sessionId: string, actorAdminId: string) {
    const state = await this.getOrRestoreState(sessionId);
    if (state.status !== 'PAUSED') {
      throw new Error('Event is not paused.');
    }

    const now = Date.now();
    let deadlineAt = state.deadlineAt;
    if (state.phase === 'QUESTION_OPEN' && state.pausedRemainingMs !== null) {
      deadlineAt = now + state.pausedRemainingMs;
      this.scheduleTimer(sessionId, state.pausedRemainingMs);
    }

    const nextState: LiveEventState = {
      ...state,
      status: 'LIVE',
      deadlineAt,
      pausedRemainingMs: null,
    };
    await this.redis.setEventState(nextState);
    await this.db.query("UPDATE event_sessions SET status = 'LIVE' WHERE id = $1", [sessionId]);

    await this.audit.log({
      actorAdminId,
      action: 'EVENT_RESUMED',
      resourceType: 'event_session',
      resourceId: sessionId,
    });

    return { sessionId, status: 'LIVE' as const, deadlineAt, serverNow: now };
  }

  async submitAnswer(params: {
    sessionId: string;
    participantId: string;
    displayName: string;
    questionId: string;
    optionId: string;
  }): Promise<{
    accepted: boolean;
    reason?: string;
    totalAnswers?: number;
    optionStats?: Record<string, number>;
  }> {
    const state = await this.getOrRestoreState(params.sessionId);
    if (state.status !== 'LIVE' || state.phase !== 'QUESTION_OPEN') {
      return { accepted: false, reason: 'QUESTION_NOT_OPEN' };
    }
    if (state.currentQuestionId !== params.questionId || !state.deadlineAt || !state.openedAt) {
      return { accepted: false, reason: 'QUESTION_MISMATCH' };
    }

    const now = Date.now();
    const remainingTimeMs = state.deadlineAt - now;
    if (remainingTimeMs <= 0) {
      return { accepted: false, reason: 'LATE_SUBMISSION' };
    }

    const quiz = await this.getOrLoadQuiz(params.sessionId);
    const question = quiz.questions.find((q) => q.id === params.questionId);
    if (!question) {
      return { accepted: false, reason: 'QUESTION_NOT_FOUND' };
    }
    const option = question.options.find((o) => o.id === params.optionId);
    if (!option) {
      return { accepted: false, reason: 'INVALID_OPTION' };
    }

    // Atomic duplicate submission guard in Redis
    const lockAcquired = await this.redis.acquireAnswerLock(
      params.sessionId,
      params.questionId,
      params.participantId,
    );
    if (!lockAcquired) {
      return { accepted: false, reason: 'DUPLICATE_ANSWER' };
    }

    const totalTimeMs = question.timeLimitSec * 1000;
    const responseTimeMs = Math.min(Math.max(0, now - state.openedAt), totalTimeMs);
    const pointsEarned = calculateQuestionScore({
      isCorrect: option.isCorrect,
      basePoints: question.basePoints,
      totalTimeMs,
      remainingTimeMs,
      minRatio: quiz.scoringMinRatio,
    });

    let updatedRow: {
      total_score: number;
      correct_count: number;
      total_correct_time_ms: number;
    };

    try {
      updatedRow = await this.db.withTransaction(async (client) => {
        await client.query(
          `INSERT INTO answers (id, event_session_id, question_id, participant_id, option_id, is_correct, points_earned, response_time_ms)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [
            crypto.randomUUID(),
            params.sessionId,
            params.questionId,
            params.participantId,
            params.optionId,
            option.isCorrect,
            pointsEarned,
            responseTimeMs,
          ],
        );

        const pRes = await client.query<{
          total_score: number;
          correct_count: number;
          total_correct_time_ms: number;
        }>(
          `UPDATE participants
           SET total_score = total_score + $1,
               correct_count = correct_count + $2,
               total_correct_time_ms = total_correct_time_ms + $3
           WHERE id = $4
           RETURNING total_score, correct_count, total_correct_time_ms`,
          [pointsEarned, option.isCorrect ? 1 : 0, option.isCorrect ? responseTimeMs : 0, params.participantId],
        );
        return pRes.rows[0];
      });
    } catch (err) {
      this.logger.warn('engine.duplicate_or_db_reject', {
        sessionId: params.sessionId,
        participantId: params.participantId,
        error: (err as Error).message,
      });
      return { accepted: false, reason: 'DUPLICATE_ANSWER' };
    }

    await this.redis.upsertParticipantLeaderboard(
      params.sessionId,
      params.participantId,
      params.displayName,
      updatedRow.total_score,
      updatedRow.correct_count,
      updatedRow.total_correct_time_ms,
    );
    await this.redis.incrementOptionStat(params.sessionId, params.questionId, params.optionId);
    const optionStats = await this.redis.getOptionStats(params.sessionId, params.questionId);
    const totalAnswers = Object.values(optionStats).reduce((a, b) => a + b, 0);

    return { accepted: true, totalAnswers, optionStats };
  }

  async closeCurrentQuestion(sessionId: string): Promise<{
    closedPayload: QuestionClosedPayload;
    participantResults: Array<{
      participantId: string;
      answered: boolean;
      isCorrect: boolean;
      pointsEarned: number;
      totalScore: number;
      rank: number;
      totalParticipants: number;
    }>;
  } | null> {
    if (this.closingLocks.has(sessionId)) return null;
    this.closingLocks.add(sessionId);
    try {
      const state = await this.getOrRestoreState(sessionId);
      if (state.phase !== 'QUESTION_OPEN' || !state.currentQuestionId) {
        return null;
      }

      this.clearTimer(sessionId);

      const quiz = await this.getOrLoadQuiz(sessionId);
      const question = quiz.questions.find((q) => q.id === state.currentQuestionId);
      if (!question) return null;

      const nextState: LiveEventState = {
        ...state,
        phase: 'QUESTION_CLOSED',
        pausedRemainingMs: null,
      };
      await this.redis.setEventState(nextState);

      const stats = await this.redis.getOptionStats(sessionId, question.id);
      const correctOption = question.options.find((o) => o.isCorrect)!;
      const distribution: OptionDistributionItem[] = question.options.map((o) => ({
        optionId: o.id,
        label: o.label,
        count: stats[o.id] || 0,
        isCorrect: o.isCorrect,
      }));
      const totalAnswers = distribution.reduce((sum, d) => sum + d.count, 0);

      const questionNumber = state.currentQuestionIndex + 1;
      const suggestLeaderboard =
        questionNumber % quiz.leaderboardInterval === 0 || questionNumber === quiz.questions.length;

      // Load all participants & their answer for this question to send accurate individual feedback & ranks
      const participantsRes = await this.db.query<{
        id: string;
        display_name: string;
        total_score: number;
        correct_count: number;
        total_correct_time_ms: number;
      }>(
        'SELECT id, display_name, total_score, correct_count, total_correct_time_ms FROM participants WHERE event_session_id = $1',
        [sessionId],
      );

      const answersRes = await this.db.query<{
        participant_id: string;
        is_correct: boolean;
        points_earned: number;
      }>('SELECT participant_id, is_correct, points_earned FROM answers WHERE event_session_id = $1 AND question_id = $2', [
        sessionId,
        question.id,
      ]);

      const answerMap = new Map(answersRes.rows.map((a) => [a.participant_id, a]));
      const ranked = rankLeaderboardEntries(
        participantsRes.rows.map((p) => ({
          participantId: p.id,
          displayName: p.display_name,
          totalScore: p.total_score,
          correctCount: p.correct_count,
          totalCorrectTimeMs: p.total_correct_time_ms,
        })),
      );

      const totalParticipants = ranked.length;
      const participantResults = ranked.map((r) => {
        const ans = answerMap.get(r.participantId);
        return {
          participantId: r.participantId,
          answered: Boolean(ans),
          isCorrect: ans ? ans.is_correct : false,
          pointsEarned: ans ? ans.points_earned : 0,
          totalScore: r.totalScore,
          rank: r.rank,
          totalParticipants,
        };
      });

      return {
        closedPayload: {
          sessionId,
          questionId: question.id,
          correctOptionId: correctOption.id,
          totalAnswers,
          distribution,
          suggestLeaderboard,
          questionNumber,
          totalQuestions: quiz.questions.length,
        },
        participantResults,
      };
    } finally {
      this.closingLocks.delete(sessionId);
    }
  }

  async revealTopFive(sessionId: string): Promise<LeaderboardEntry[]> {
    const state = await this.getOrRestoreState(sessionId);
    const top5 = await this.redis.getTopLeaderboard(sessionId, 5);
    await this.redis.setEventState({
      ...state,
      phase: 'LEADERBOARD',
    });
    return top5;
  }

  async endEvent(sessionId: string, actorAdminId: string): Promise<{
    rankings: LeaderboardEntry[];
    top5: LeaderboardEntry[];
    podium: LeaderboardEntry[];
  }> {
    this.clearTimer(sessionId);
    const state = await this.getOrRestoreState(sessionId);

    const participantsRes = await this.db.query<{
      id: string;
      display_name: string;
      total_score: number;
      correct_count: number;
      total_correct_time_ms: number;
    }>(
      'SELECT id, display_name, total_score, correct_count, total_correct_time_ms FROM participants WHERE event_session_id = $1',
      [sessionId],
    );

    const rankings = rankLeaderboardEntries(
      participantsRes.rows.map((p) => ({
        participantId: p.id,
        displayName: p.display_name,
        totalScore: p.total_score,
        correctCount: p.correct_count,
        totalCorrectTimeMs: p.total_correct_time_ms,
      })),
    );

    await this.db.withTransaction(async (client) => {
      await client.query(
        "UPDATE event_sessions SET status = 'ENDED', ended_at = NOW() WHERE id = $1",
        [sessionId],
      );
      await client.query('DELETE FROM final_rankings WHERE event_session_id = $1', [sessionId]);
      for (const r of rankings) {
        await client.query(
          `INSERT INTO final_rankings (id, event_session_id, participant_id, display_name, rank, total_score, correct_count, total_correct_time_ms)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [
            crypto.randomUUID(),
            sessionId,
            r.participantId,
            r.displayName,
            r.rank,
            r.totalScore,
            r.correctCount,
            r.totalCorrectTimeMs,
          ],
        );
      }
    });

    await this.redis.setEventState({
      ...state,
      status: 'ENDED',
      phase: 'PODIUM',
      pausedRemainingMs: null,
    });

    await this.audit.log({
      actorAdminId,
      action: 'EVENT_ENDED',
      resourceType: 'event_session',
      resourceId: sessionId,
      metadata: { totalParticipants: rankings.length },
    });

    return {
      rankings,
      top5: rankings.slice(0, 5),
      podium: rankings.slice(0, 3),
    };
  }
}

function timerRef(t: NodeJS.Timeout): NodeJS.Timeout {
  return t;
}
