# MY MiTRAA Live Quiz — System Architecture

## 1. Architectural Style
MY MiTRAA Live Quiz uses a **modular monolithic architecture** designed for 200–300 simultaneous event participants (initial target < 500 concurrent participants) with low operational overhead and deterministic real-time state.

```
[Participant Mobile Browser] ──┐
[Projector Event Display]    ──┼──► [Nginx Reverse Proxy (TLS, Rate Limit, WS Upgrade)]
[Host / Admin Dashboard]     ──┘          │
                                          ├──► [React + TypeScript SPA (apps/web)]
                                          └──► [NestJS API + Socket.IO Gateway (apps/api)]
                                                      ├──► [Redis 7: Live State, Locks, ZSET Leaderboard]
                                                      └──► [PostgreSQL 16: Persistent Data & Final Rankings]
```

## 2. Workspace Structure
- `packages/shared`: Shared TypeScript DTOs, Socket.IO event constants (`SOCKET_EVENTS`), server-side scoring formula (`calculateQuestionScore`), and deterministic tie-breaker (`encodeLeaderboardComposite`, `rankLeaderboardEntries`).
- `apps/api`: NestJS modular monolith:
  - `auth`: Argon2id password hashing, JWT (`HttpOnly` cookie), RBAC (`SUPER_ADMIN`, `HOST`).
  - `quizzes`: Quiz, Multiple-Choice (2–4 options), True/False (2 options), and validated image upload CRUD.
  - `events`: Event launch, 6-digit CSPRNG PIN, rotating projector tokens, public PIN/QR join, CSV/JSON export.
  - `quiz-engine`: Socket.IO gateway, authoritative server-side timer, pause/resume, duplicate lock, live stats, Top-5 leaderboard, final rankings persistence.
  - `audit`: Redacted security audit log persisted to PostgreSQL `audit_logs`.
- `apps/web`: React + TypeScript + Tailwind CSS + Framer Motion SPA with official MY MiTRAA branding (`#514AD7`, `#6C63FF`, `#06002C` cosmos theme, official SVG wordmark, and animated penguin mascot poses).

## 3. Real-Time State Machine & Clock Sync
1. **LOBBY**: Event created; participants join via `/join?pin=...` or QR code; animated participant names appear on Projector.
2. **QUESTION_OPEN**: Host triggers start/next question. Server records `openedAt`, `deadlineAt = openedAt + timeLimitSec * 1000`, and schedules an authoritative `setTimeout`. `serverNow` is included so clients compute clock offset (`serverNow - Date.now()`) without trusting client clocks. `isCorrect` is stripped from all public payloads.
3. **PAUSED / RESUMED**: Host can pause mid-question. Server computes `pausedRemainingMs`, clears timer, and recalculates `deadlineAt` on resume.
4. **QUESTION_CLOSED**: Triggered when timer expires or host closes early. Server broadcasts `correctOptionId`, option distribution, and individual `participant:result` messages.
5. **LEADERBOARD**: Host reveals Top-5 standings (UI recommends every 3–5 questions).
6. **ENDED**: Server persists `final_rankings` in PostgreSQL and broadcasts Top-3 podium + Top-5 rankings.

## 4. Redis & PostgreSQL Responsibilities
- **Redis (`mitraa:event:{sessionId}:*`)**:
  - `state`: JSON snapshot of current event phase/question/deadlines.
  - `q:{questionId}:p:{participantId}`: `SET ... NX EX` atomic lock guaranteeing at most one answer per participant per question.
  - `q:{questionId}:stats`: Hash of option selection counts.
  - `lb`: `ZSET` using `totalScore * 1e9 + (999999999 - totalCorrectTimeMs)` for O(log N) Top-5 retrieval with deterministic tie-breaking.
  - `lb_meta`: Hash storing display name, score, correct count, and cumulative time.
- **PostgreSQL**:
  - Persistent storage for `admins`, `quizzes`, `questions`, `answer_options`, `event_sessions`, `participants`, `answers` (`UNIQUE (event_session_id, question_id, participant_id)`), `final_rankings`, and `audit_logs`.
