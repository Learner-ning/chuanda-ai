-- One row per reserved generation attempt, including a possible retry.
-- No passcodes, prompts, original photos or user-provided filenames.
CREATE TABLE tryon_attempts (
  id TEXT PRIMARY KEY,
  day TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('mock','live')),
  model TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running','succeeded','failed')),
  duration_ms INTEGER,
  cost_usd REAL NOT NULL DEFAULT 0,
  result_key TEXT UNIQUE,
  media_type TEXT,
  error_status INTEGER
);
CREATE INDEX tryon_daily ON tryon_attempts(day,mode);
CREATE INDEX tryon_archive ON tryon_attempts(created_at DESC) WHERE result_key IS NOT NULL;
