CREATE TABLE IF NOT EXISTS final_rankings (
  id UUID PRIMARY KEY,
  event_session_id UUID NOT NULL REFERENCES event_sessions(id) ON DELETE CASCADE,
  participant_id UUID NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
  display_name VARCHAR(40) NOT NULL,
  rank INTEGER NOT NULL CHECK (rank >= 1),
  total_score INTEGER NOT NULL DEFAULT 0,
  correct_count INTEGER NOT NULL DEFAULT 0,
  total_correct_time_ms INTEGER NOT NULL DEFAULT 0,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_final_ranking_participant UNIQUE (event_session_id, participant_id)
);

CREATE INDEX IF NOT EXISTS idx_final_rankings_event_rank ON final_rankings(event_session_id, rank ASC);
