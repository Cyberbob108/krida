# MY MiTRAA Live Quiz — Security Architecture & Checklist

## 1. Authentication & Authorization
- **Password Hashing**: Administrator passwords are hashed with **Argon2id** (`memoryCost: 65536`, `timeCost: 3`, `parallelism: 1`) in `apps/api/src/auth/auth.service.ts`.
- **Role-Based Access Control (RBAC)**:
  - `SUPER_ADMIN`: Full access including creating additional `HOST` or `SUPER_ADMIN` accounts.
  - `HOST`: Manage own quizzes, launch/control own events, export own event results.
  - Enforced via `JwtAuthGuard` and `@Roles(...)` metadata on REST controllers, plus ownership checks in `QuizzesService` and `EventsService`.
- **Session Management**:
  - Admin JWTs are delivered via `HttpOnly`, `SameSite=Lax`, `Secure` (in production/HTTPS) cookies (`mitraa_admin_token`).
  - Projector views use a dedicated, rotatable 256-bit `projectorToken` (stored SHA-256 hashed in `event_sessions.projector_token_hash` and compared with `crypto.timingSafeEqual`).
  - Participants receive an unpredictable 256-bit `participantToken` (stored SHA-256 hashed in `participants.token_hash`) scoped to one event session.

## 2. Application & WebSocket Security
- **Zero Client Trust**: Scoring, deadlines, tie-breaking, and question transitions are strictly server-controlled.
- **No Premature Answer Leaks**: `QuizEngineService.toPublicQuestion` strips `isCorrect` before emitting `question:open` or `event:state`.
- **Duplicate & Late Submission Prevention**:
  - Server checks `Date.now() <= deadlineAt` before accepting answers.
  - Atomic Redis `SET ... NX` lock + PostgreSQL `UNIQUE (event_session_id, question_id, participant_id)` constraint reject duplicate submissions.
- **Input Validation & Sanitization**:
  - NestJS global `ValidationPipe` (`whitelist: true`, `forbidNonWhitelisted: true`, `transform: true`).
  - HTML tags and control characters stripped from quiz text and participant display names (`apps/api/src/common/sanitize.ts`).
  - Question image URLs restricted to `http://`, `https://`, or validated `/uploads/` paths (rejects `javascript:` / `data:`).
  - Uploaded images validated via binary magic bytes (PNG/JPEG/WEBP) with 2 MB size cap and UUID filenames.
  - CSV exports escape leading `=`, `+`, `-`, `@`, `\t`, `\r` to prevent CSV formula injection.
- **SQL Injection & Rate Limiting**:
  - All SQL statements use parameterized `$1, $2, ...` queries (`pg` Pool).
  - Global API throttling + stricter limits on `/api/auth/login` (15/min) and `/api/public/join` (25/min), reinforced by Nginx `limit_req_zone`.
- **WebSocket Origin & Auth**:
  - Socket.IO CORS validates `CORS_ORIGINS`.
  - Every WebSocket connection must authenticate as `participant`, `projector`, or `host` during `handleConnection` or is immediately disconnected.

## 3. Infrastructure Security, Logging & Data Privacy
- **Secrets Management**: Secrets (`JWT_SECRET`, DB/Redis passwords) are supplied exclusively via environment variables (`.env` excluded from Git; `.env.example` contains placeholders only). Production startup fails fast if `JWT_SECRET` is `< 32` characters.
- **Network Isolation**: `docker-compose.yml` places PostgreSQL and Redis on an internal bridge network (`backend_net`, `internal: true`) unreachable from the public internet.
- **Least-Privilege Database Role**: `db/init-roles.sql` defines `mitraa_quiz_app` (`NOSUPERUSER NOCREATEDB NOCREATEROLE`).
- **Secure Logging**: `SecureLogger` and `AuditService` redact `password`, `token`, `tokenHash`, `authorization`, `cookie`, and `secret` fields.
- **Data Minimization & Retention**:
  - Participants submit only a display name (no email, phone number, or persistent IP address stored).
  - Recommended retention policy: purge finished `event_sessions` (cascading to `participants`, `answers`, and `final_rankings`) after 30 days once CSV/JSON event reports are archived, and keep `audit_logs` for 90 days.

## 4. Security Checklist
- [x] Argon2id password hashing
- [x] HttpOnly JWT cookie + RBAC guards
- [x] Rotatable projector token & unpredictable participant tokens (SHA-256 hashed at rest)
- [x] Server-side timer, deadline enforcement, and scoring
- [x] Duplicate answer prevention (Redis NX + PostgreSQL UNIQUE)
- [x] Input sanitization, magic-byte image checks, CSV formula neutralization
- [x] Parameterized SQL queries throughout
- [x] Rate limiting at both Nginx and NestJS layers
- [x] WebSocket origin and role authentication
- [x] Redacted structured logging and audit trail
- [x] TLS 1.2/1.3 + HSTS Nginx production configuration
- [x] Encrypted `pg_dump` backup/restore scripts
