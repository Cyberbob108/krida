import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateQuestionScore,
  encodeLeaderboardComposite,
  rankLeaderboardEntries,
} from './scoring';

test('calculateQuestionScore awards 0 for incorrect or late answers', () => {
  assert.equal(
    calculateQuestionScore({ isCorrect: false, basePoints: 1000, totalTimeMs: 20000, remainingTimeMs: 15000 }),
    0,
  );
  assert.equal(
    calculateQuestionScore({ isCorrect: true, basePoints: 1000, totalTimeMs: 20000, remainingTimeMs: 0 }),
    0,
  );
  assert.equal(
    calculateQuestionScore({ isCorrect: true, basePoints: 1000, totalTimeMs: 20000, remainingTimeMs: -500 }),
    0,
  );
});

test('calculateQuestionScore gives higher score for faster correct answers', () => {
  const fast = calculateQuestionScore({
    isCorrect: true,
    basePoints: 1000,
    totalTimeMs: 20000,
    remainingTimeMs: 18000,
  });
  const slow = calculateQuestionScore({
    isCorrect: true,
    basePoints: 1000,
    totalTimeMs: 20000,
    remainingTimeMs: 2000,
  });
  assert.equal(fast, 950);
  assert.equal(slow, 550);
  assert.ok(fast > slow);
});

test('rankLeaderboardEntries resolves ties deterministically by faster cumulative time', () => {
  const ranked = rankLeaderboardEntries([
    { participantId: 'p2', displayName: 'Bob', totalScore: 1800, correctCount: 2, totalCorrectTimeMs: 9500 },
    { participantId: 'p1', displayName: 'Alice', totalScore: 1800, correctCount: 2, totalCorrectTimeMs: 6200 },
    { participantId: 'p3', displayName: 'Charlie', totalScore: 2200, correctCount: 3, totalCorrectTimeMs: 12000 },
  ]);
  assert.deepEqual(
    ranked.map((r) => ({ id: r.participantId, rank: r.rank })),
    [
      { id: 'p3', rank: 1 },
      { id: 'p1', rank: 2 },
      { id: 'p2', rank: 3 },
    ],
  );
});

test('encodeLeaderboardComposite preserves score and tie-breaker ordering', () => {
  const faster = encodeLeaderboardComposite(1800, 6200);
  const slower = encodeLeaderboardComposite(1800, 9500);
  const higher = encodeLeaderboardComposite(1801, 50000);
  assert.ok(higher > faster);
  assert.ok(faster > slower);
  assert.ok(higher <= Number.MAX_SAFE_INTEGER);
});
