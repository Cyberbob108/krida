# MY MiTRAA Live Quiz — Testing & Load Verification

## 1. Automated Test Suites

Run all workspace suites:
```bash
npm run build
npm test
```

### Coverage Breakdown
- **`packages/shared` (`node --test dist/scoring.test.js`)** — 4 tests:
  - Awards `0` for incorrect or late (`remainingTimeMs <= 0`) answers.
  - Awards higher points for faster correct answers (`Score = BasePoints * (0.5 + 0.5 * Remaining / Total)`).
  - Resolves leaderboard ties deterministically by lower cumulative correct response time.
  - Preserves exact ordering in Redis ZSET composite score encoding (`encodeLeaderboardComposite`).
- **`apps/api` (`vitest run`)** — 10 tests across 3 suites:
  - `src/test/unit.spec.ts` (3 tests): HTML/XSS sanitization, safe image URL enforcement (rejecting `javascript:` / `data:` / path traversal), and sensitive field redaction in logs.
  - `src/test/api.integration.spec.ts` (5 tests): Unauthenticated rejection (`401`), Argon2id login verification & `HttpOnly` cookie, RBAC (`SUPER_ADMIN` vs `HOST` `403`), MCQ/True-False validation, unsafe URL rejection, projector token validation, and CSV formula-injection neutralization.
  - `src/test/websocket.spec.ts` (2 tests): Invalid WebSocket auth rejection (`UNAUTHORIZED`), participant attempting host event rejection (`FORBIDDEN`), `question:open` never leaking `isCorrect`, speed-based score difference, duplicate answer rejection (`DUPLICATE_ANSWER`), late submission rejection, Top-5 leaderboard reveal, and final podium + `final_rankings` DB persistence.
- **`apps/web` (`vitest run`)** — 5 tests (`src/test/app.test.tsx`):
  - `JoinPage` MY MiTRAA logo/mascot rendering, QR `?pin=` pre-fill, and PIN/name form validation.
  - `PlayPage` mobile participant lobby rendering.
  - `AdminLoginPage` rendering.
  - `TopFiveBoard` and `Podium` rendering.

## 2. Load Test (320 Concurrent Participants)

Command:
```bash
PARTICIPANTS=320 node scripts/load-test.mjs
```

### Observed Results (`DB_DRIVER=memory`, `REDIS_DRIVER=memory`, single Node.js process on Windows)
- **Participants simulated**: `320`
- **HTTP `/api/public/join` total time**: `1242 ms` (batches of 40)
- **Socket.IO WebSocket connections (`320` concurrent)**: `1377 ms`
- **Question 1 burst (`320` simultaneous answers)**: `1767 ms`
- **Question 2 burst (`320` simultaneous answers)**: `1246 ms`
- **Answers accepted**: `640 / 640` (100% integrity, zero dropped or duplicated answers)
- **Answer ACK latency**: `p50 = 1623.0 ms`, `p95 = 1747.1 ms`, `p99 = 1747.8 ms`

> Note: These local load tests used in-memory PostgreSQL (`pg-mem`) and in-memory Redis (`ioredis-mock`) adapters because PostgreSQL/Redis daemons and Docker are not installed on the local Windows workstation. Before a live production conference, run `scripts/load-test.mjs` against the deployed Docker Compose stack with `DB_DRIVER=postgres` and `REDIS_DRIVER=redis`.
