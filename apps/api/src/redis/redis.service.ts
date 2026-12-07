import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import Redis from 'ioredis';
import {
  encodeLeaderboardComposite,
  EventStatus,
  LeaderboardEntry,
  QuestionPhase,
} from '@mitraa/shared';
import { loadConfig } from '../config/env';
import { SecureLogger } from '../common/logger';

export interface LiveEventState {
  sessionId: string;
  quizId: string;
  title: string;
  joinPin: string;
  status: EventStatus;
  phase: QuestionPhase;
  currentQuestionIndex: number;
  currentQuestionId: string | null;
  openedAt: number | null;
  deadlineAt: number | null;
  pausedRemainingMs: number | null;
  totalQuestions: number;
  leaderboardInterval: number;
  scoringMinRatio: number;
}

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private client!: Redis;

  constructor(private readonly logger: SecureLogger) {}

  async onModuleInit(): Promise<void> {
    await this.init();
  }

  async init(): Promise<void> {
    if (this.client) return;
    const config = loadConfig();
    if (config.redisDriver === 'memory') {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const RedisMock = require('ioredis-mock');
      this.client = new RedisMock();
      this.logger.info('redis.initialized', { driver: 'memory' });
    } else {
      this.client = new Redis(config.redisUrl, {
        maxRetriesPerRequest: 3,
        enableReadyCheck: true,
      });
      this.logger.info('redis.initialized', { driver: 'redis' });
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.client) {
      await this.client.quit().catch(() => undefined);
    }
  }

  private stateKey(sessionId: string): string {
    return `mitraa:event:${sessionId}:state`;
  }

  private lbKey(sessionId: string): string {
    return `mitraa:event:${sessionId}:lb`;
  }

  private lbMetaKey(sessionId: string): string {
    return `mitraa:event:${sessionId}:lb_meta`;
  }

  private answerGuardKey(sessionId: string, questionId: string, participantId: string): string {
    return `mitraa:event:${sessionId}:q:${questionId}:p:${participantId}`;
  }

  private connectedKey(sessionId: string): string {
    return `mitraa:event:${sessionId}:connected`;
  }

  private optionStatsKey(sessionId: string, questionId: string): string {
    return `mitraa:event:${sessionId}:q:${questionId}:stats`;
  }

  async setEventState(state: LiveEventState): Promise<void> {
    await this.client.set(this.stateKey(state.sessionId), JSON.stringify(state), 'EX', 60 * 60 * 24);
  }

  async getEventState(sessionId: string): Promise<LiveEventState | null> {
    const raw = await this.client.get(this.stateKey(sessionId));
    if (!raw) return null;
    return JSON.parse(raw) as LiveEventState;
  }

  /**
   * Atomically claims the right to submit one answer for (session, question, participant).
   * Returns true if this is the first submission, false if duplicate.
   */
  async acquireAnswerLock(sessionId: string, questionId: string, participantId: string): Promise<boolean> {
    const res = await this.client.set(
      this.answerGuardKey(sessionId, questionId, participantId),
      '1',
      'EX',
      60 * 60 * 12,
      'NX',
    );
    return res === 'OK';
  }

  async incrementOptionStat(sessionId: string, questionId: string, optionId: string): Promise<number> {
    return this.client.hincrby(this.optionStatsKey(sessionId, questionId), optionId, 1);
  }

  async getOptionStats(sessionId: string, questionId: string): Promise<Record<string, number>> {
    const raw = await this.client.hgetall(this.optionStatsKey(sessionId, questionId));
    const result: Record<string, number> = {};
    for (const [k, v] of Object.entries(raw)) {
      result[k] = Number(v) || 0;
    }
    return result;
  }

  async upsertParticipantLeaderboard(
    sessionId: string,
    participantId: string,
    displayName: string,
    totalScore: number,
    correctCount: number,
    totalCorrectTimeMs: number,
  ): Promise<void> {
    const composite = encodeLeaderboardComposite(totalScore, totalCorrectTimeMs);
    await this.client
      .multi()
      .zadd(this.lbKey(sessionId), composite, participantId)
      .hset(
        this.lbMetaKey(sessionId),
        participantId,
        JSON.stringify({ displayName, totalScore, correctCount, totalCorrectTimeMs }),
      )
      .expire(this.lbKey(sessionId), 60 * 60 * 24)
      .expire(this.lbMetaKey(sessionId), 60 * 60 * 24)
      .exec();
  }

  async getTopLeaderboard(sessionId: string, limit = 5): Promise<LeaderboardEntry[]> {
    const ids = await this.client.zrevrange(this.lbKey(sessionId), 0, limit - 1);
    if (!ids.length) return [];
    const metas = await this.client.hmget(this.lbMetaKey(sessionId), ...ids);
    const entries: LeaderboardEntry[] = [];
    ids.forEach((participantId, idx) => {
      const raw = metas[idx];
      if (!raw) return;
      const meta = JSON.parse(raw) as {
        displayName: string;
        totalScore: number;
        correctCount: number;
        totalCorrectTimeMs: number;
      };
      entries.push({
        participantId,
        displayName: meta.displayName,
        totalScore: meta.totalScore,
        correctCount: meta.correctCount,
        totalCorrectTimeMs: meta.totalCorrectTimeMs,
        rank: idx + 1,
      });
    });
    return entries;
  }

  async getParticipantRank(
    sessionId: string,
    participantId: string,
  ): Promise<{ rank: number; totalParticipants: number }> {
    const [revRank, total] = await Promise.all([
      this.client.zrevrank(this.lbKey(sessionId), participantId),
      this.client.zcard(this.lbKey(sessionId)),
    ]);
    return {
      rank: revRank !== null ? revRank + 1 : total,
      totalParticipants: total,
    };
  }

  async markParticipantConnected(sessionId: string, participantId: string): Promise<number> {
    await this.client.sadd(this.connectedKey(sessionId), participantId);
    return this.client.scard(this.connectedKey(sessionId));
  }

  async getConnectedCount(sessionId: string): Promise<number> {
    return this.client.scard(this.connectedKey(sessionId));
  }
}
