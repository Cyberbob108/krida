# MY MiTRAA Live Quiz

Secure, interactive, Kahoot-inspired live event quiz platform built for **MY MiTRAA Technology Private Limited**.

## Key Features
- **Three Branded Interfaces**:
  - **Admin / Host Dashboard**: Secure Argon2id + JWT authentication, quiz & question builder (Multiple Choice 2–4 options & True/False, configurable timers, points, optional images, preview), live event controller, real-time answer distribution, periodic Top-5 reveal, and CSV/JSON export.
  - **Participant Mobile Arena**: Zero-account joining via QR code or 6-digit PIN + display name, responsive mobile-first answer buttons, server-synchronized countdown, instant confirmation & score/rank feedback.
  - **Projector / Event Display**: Full-screen MY MiTRAA cosmos interface with official logo, animated techie penguin mascot expressions, floating participant names, live answer stats, Top-5 leaderboard, and animated Top-3 winner podium.
- **Security & Reliability**:
  - Server-side scoring, deadlines, and deterministic tie-breaking.
  - Atomic duplicate-answer protection (`Redis SET NX` + PostgreSQL `UNIQUE` constraint).
  - Never reveals correct answers before question closure.
  - Rate limiting, input sanitization, CSV formula-injection protection, and redacted audit logging.

## Technology Stack
- **Frontend**: React 19 + TypeScript + Vite + Tailwind CSS + Framer Motion + Socket.IO Client
- **Backend**: Node.js + NestJS + Socket.IO + Argon2id + Helmet
- **Persistence & Cache**: PostgreSQL 16 + Redis 7
- **Deployment**: Docker + Docker Compose + Nginx

## Local Development Setup
1. Copy `.env.example` to `.env` and fill in generated secrets (e.g. `openssl rand -hex 32` for `JWT_SECRET`):
   ```bash
   cp .env.example .env
   ```
2. Install dependencies and build:
   ```bash
   npm install
   npm run build
   ```
3. Run PostgreSQL and Redis (or use `docker compose up -d postgres redis`) and start API & Web:
   ```bash
   npm run dev:api
   npm run dev:web
   ```
4. Open:
   - Participant Join: `http://localhost:5173/join`
   - Host Login: `http://localhost:5173/admin/login`

## Production Deployment (Docker Compose + Nginx)
1. Provision `.env` with strong secrets (`NODE_ENV=production`, `COOKIE_SECURE=true`, strong `JWT_SECRET`, `POSTGRES_PASSWORD`, `REDIS_PASSWORD`, `ADMIN_BOOTSTRAP_EMAIL`, `ADMIN_BOOTSTRAP_PASSWORD`).
2. Place TLS certificates (`fullchain.pem`, `privkey.pem`) in `./certs/`.
3. Launch the hardened production stack:
   ```bash
   docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
   ```
4. Rotate or remove `ADMIN_BOOTSTRAP_PASSWORD` from `.env` after initial admin bootstrap.

## Documentation Index
- [ARCHITECTURE.md](./ARCHITECTURE.md) — System design, Redis/PostgreSQL layout, state machine
- [SECURITY.md](./SECURITY.md) — Security controls, retention policy, and checklist
- [TESTING.md](./TESTING.md) — Automated test suites and 320-participant load test results
- [PROJECT_STATUS.md](./PROJECT_STATUS.md) — MVP implementation & verification status
- [docs/API.md](./docs/API.md) — REST API reference
- [docs/WEBSOCKET.md](./docs/WEBSOCKET.md) — Socket.IO event contract
- [docs/BACKUP_RECOVERY.md](./docs/BACKUP_RECOVERY.md) — Encrypted backup & restore procedures
