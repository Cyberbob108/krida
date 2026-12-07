export interface ScoreCalculationInput {
  isCorrect: boolean;
  basePoints: number;
  totalTimeMs: number;
  remainingTimeMs: number;
  minRatio?: number;
}

/**
 * Computes server-side points for a single question submission.
 * Default formula: Score = BasePoints * (0.5 + 0.5 * (RemainingTime / TotalTime))
 * Incorrect or late (remainingTimeMs <= 0) submissions always score 0.
 */
export function calculateQuestionScore(input: ScoreCalculationInput): number {
  const { isCorrect, basePoints, totalTimeMs, remainingTimeMs, minRatio = 0.5 } = input;
  if (!isCorrect || basePoints <= 0 || totalTimeMs <= 0 || remainingTimeMs <= 0) {
    return 0;
  }

  const clampedRemaining = Math.min(Math.max(remainingTimeMs, 0), totalTimeMs);
  const speedRatio = clampedRemaining / totalTimeMs;
  const multiplier = minRatio + (1 - minRatio) * speedRatio;
  return Math.round(basePoints * multiplier);
}

export interface LeaderboardEntry {
  participantId: string;
  displayName: string;
  totalScore: number;
  correctCount: number;
  totalCorrectTimeMs: number;
  rank: number;
}

/**
 * Encodes (totalScore, totalCorrectTimeMs) into a deterministic integer score
 * for Redis ZSET sorting while staying safely within IEEE-754 MAX_SAFE_INTEGER.
 * Higher totalScore wins; ties break by lower totalCorrectTimeMs.
 */
export const TIE_BREAK_MULTIPLIER = 1_000_000_000;
export const MAX_TRACKED_TIME_MS = 999_999_999;

export function encodeLeaderboardComposite(totalScore: number, totalCorrectTimeMs: number): number {
  const safeScore = Math.max(0, Math.floor(totalScore));
  const clampedTime = Math.min(Math.max(0, Math.floor(totalCorrectTimeMs)), MAX_TRACKED_TIME_MS);
  return safeScore * TIE_BREAK_MULTIPLIER + (MAX_TRACKED_TIME_MS - clampedTime);
}

/**
 * Deterministic comparator for leaderboard entries:
 * 1) Higher totalScore
 * 2) Lower totalCorrectTimeMs (faster cumulative correct answers)
 * 3) Higher correctCount
 * 4) Lexicographical participantId
 */
export function compareLeaderboardEntries(
  a: Omit<LeaderboardEntry, 'rank'>,
  b: Omit<LeaderboardEntry, 'rank'>,
): number {
  if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
  if (a.totalCorrectTimeMs !== b.totalCorrectTimeMs) return a.totalCorrectTimeMs - b.totalCorrectTimeMs;
  if (b.correctCount !== a.correctCount) return b.correctCount - a.correctCount;
  return a.participantId.localeCompare(b.participantId);
}

export function rankLeaderboardEntries(entries: Array<Omit<LeaderboardEntry, 'rank'>>): LeaderboardEntry[] {
  return [...entries].sort(compareLeaderboardEntries).map((entry, idx) => ({
    ...entry,
    rank: idx + 1,
  }));
}
