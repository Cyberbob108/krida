# REST API Documentation

Base URL: `/api`

## Health
- `GET /api/health` — Public health check (`{ status: "ok", service, timestamp }`).

## Authentication (`/api/auth`)
- `POST /api/auth/login` — Body: `{ email, password }`. Sets `HttpOnly` cookie `mitraa_admin_token`. Returns `{ user }`.
- `POST /api/auth/logout` — Clears session cookie.
- `GET /api/auth/me` — *(Auth Required)* Returns `{ user }`.
- `POST /api/auth/admins` — *(`SUPER_ADMIN` Only)* Body: `{ email, displayName, password, role }`.

## Quizzes (`/api/quizzes`) *(Auth Required: `SUPER_ADMIN` or `HOST`)*
- `GET /api/quizzes` — List quizzes accessible to current host.
- `GET /api/quizzes/:id` — Get quiz details with ordered questions & options.
- `POST /api/quizzes` — Body: `{ title, description?, scoringMinRatio?, leaderboardInterval? }`.
- `PUT /api/quizzes/:id` — Update quiz metadata/scoring settings.
- `DELETE /api/quizzes/:id` — Delete quiz (blocked if an active event exists).
- `POST /api/quizzes/:id/questions` — Body: `{ questionType: "MULTIPLE_CHOICE" | "TRUE_FALSE", prompt, imageUrl?, timeLimitSec, basePoints, options: [{ label, isCorrect }] }`.
- `PUT /api/quizzes/:id/questions/:questionId` — Update question and options.
- `DELETE /api/quizzes/:id/questions/:questionId` — Delete question and re-index remaining questions.
- `POST /api/quizzes/upload-image` — Multipart form (`file`, max 2 MB, PNG/JPEG/WEBP validated by magic bytes). Returns `{ imageUrl }`.

## Events & Reporting (`/api/events`) *(Auth Required)*
- `POST /api/events` — Body: `{ quizId, title? }`. Launches an event in `LOBBY` state and returns `{ sessionId, joinPin, projectorToken, joinUrl, projectorUrl, totalQuestions }`.
- `GET /api/events` — List host's event sessions.
- `GET /api/events/:id` — Full host dashboard state (quiz, participants, top5).
- `POST /api/events/:id/projector-token` — Generates a fresh `projectorToken` and invalidates the previous one.
- `GET /api/events/:id/results` — Returns deterministic final or current rankings.
- `GET /api/events/:id/export?format=csv|json` — Downloads CSV (formula-injection safe) or JSON report.

## Public Participant & Projector Endpoints
- `POST /api/public/join` — Rate-limited (`25/min`). Body: `{ pin: "123456", displayName }`. Returns `{ sessionId, eventTitle, joinPin, status, participantId, displayName, participantToken }`.
- `GET /api/public/projector/:id?token=...` — Validates `projectorToken` and returns initial lobby/stage snapshot.
