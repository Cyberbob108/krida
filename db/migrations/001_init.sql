CREATE TABLE IF NOT EXISTS schema_migrations (
  version VARCHAR(64) PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS admins (
  id UUID PRIMARY KEY,
  email VARCHAR(255) NOT NULL UNIQUE,
  display_name VARCHAR(120) NOT NULL,
  role VARCHAR(32) NOT NULL DEFAULT 'HOST' CHECK (role IN ('SUPER_ADMIN', 'HOST')),
  password_hash TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS quizzes (
  id UUID PRIMARY KEY,
  created_by UUID NOT NULL REFERENCES admins(id) ON DELETE RESTRICT,
  title VARCHAR(200) NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  scoring_min_ratio NUMERIC(4,2) NOT NULL DEFAULT 0.50,
  leaderboard_interval INTEGER NOT NULL DEFAULT 3 CHECK (leaderboard_interval >= 1 AND leaderboard_interval <= 20),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS questions (
  id UUID PRIMARY KEY,
  quiz_id UUID NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
  question_type VARCHAR(32) NOT NULL CHECK (question_type IN ('MULTIPLE_CHOICE', 'TRUE_FALSE')),
  prompt TEXT NOT NULL,
  image_url TEXT NULL,
  time_limit_sec INTEGER NOT NULL DEFAULT 20 CHECK (time_limit_sec >= 5 AND time_limit_sec <= 180),
  base_points INTEGER NOT NULL DEFAULT 1000 CHECK (base_points >= 100 AND base_points <= 5000),
  order_index INTEGER NOT NULL CHECK (order_index >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_questions_quiz_order ON questions(quiz_id, order_index);

CREATE TABLE IF NOT EXISTS answer_options (
  id UUID PRIMARY KEY,
  question_id UUID NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  label VARCHAR(200) NOT NULL,
  is_correct BOOLEAN NOT NULL DEFAULT FALSE,
  option_index INTEGER NOT NULL CHECK (option_index >= 0 AND option_index < 4)
);

CREATE INDEX IF NOT EXISTS idx_options_question ON answer_options(question_id, option_index);

CREATE TABLE IF NOT EXISTS event_sessions (
  id UUID PRIMARY KEY,
  quiz_id UUID NOT NULL REFERENCES quizzes(id) ON DELETE RESTRICT,
  host_admin_id UUID NOT NULL REFERENCES admins(id) ON DELETE RESTRICT,
  title VARCHAR(200) NOT NULL,
  join_pin VARCHAR(12) NOT NULL UNIQUE,
  projector_token_hash TEXT NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'LOBBY' CHECK (status IN ('LOBBY', 'LIVE', 'PAUSED', 'ENDED')),
  current_question_index INTEGER NOT NULL DEFAULT -1,
  started_at TIMESTAMPTZ NULL,
  ended_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_event_sessions_pin ON event_sessions(join_pin);
CREATE INDEX IF NOT EXISTS idx_event_sessions_host ON event_sessions(host_admin_id, created_at DESC);

CREATE TABLE IF NOT EXISTS participants (
  id UUID PRIMARY KEY,
  event_session_id UUID NOT NULL REFERENCES event_sessions(id) ON DELETE CASCADE,
  display_name VARCHAR(40) NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  total_score INTEGER NOT NULL DEFAULT 0,
  correct_count INTEGER NOT NULL DEFAULT 0,
  total_correct_time_ms INTEGER NOT NULL DEFAULT 0,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_participants_event ON participants(event_session_id, total_score DESC);

CREATE TABLE IF NOT EXISTS answers (
  id UUID PRIMARY KEY,
  event_session_id UUID NOT NULL REFERENCES event_sessions(id) ON DELETE CASCADE,
  question_id UUID NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  participant_id UUID NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
  option_id UUID NOT NULL REFERENCES answer_options(id) ON DELETE CASCADE,
  is_correct BOOLEAN NOT NULL,
  points_earned INTEGER NOT NULL DEFAULT 0,
  response_time_ms INTEGER NOT NULL DEFAULT 0,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_one_answer_per_participant_question UNIQUE (event_session_id, question_id, participant_id)
);

CREATE INDEX IF NOT EXISTS idx_answers_event_question ON answers(event_session_id, question_id);

CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY,
  actor_admin_id UUID NULL REFERENCES admins(id) ON DELETE SET NULL,
  action VARCHAR(80) NOT NULL,
  resource_type VARCHAR(60) NOT NULL,
  resource_id VARCHAR(80) NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at DESC);
