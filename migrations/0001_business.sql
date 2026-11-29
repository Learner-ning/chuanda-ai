CREATE TABLE library (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('avatar', 'garment')),
  category TEXT NOT NULL,
  color TEXT NOT NULL,
  season TEXT NOT NULL,
  tags TEXT NOT NULL CHECK (json_valid(tags)),
  image_key TEXT NOT NULL UNIQUE,
  ready INTEGER NOT NULL DEFAULT 0 CHECK (ready IN (0, 1)),
  created_at INTEGER NOT NULL
);
CREATE INDEX library_owner ON library(owner, ready, created_at DESC);

CREATE TABLE generation_jobs (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  request_json TEXT NOT NULL,
  avatar_id TEXT NOT NULL,
  garment_id TEXT NOT NULL,
  avatar_key TEXT NOT NULL,
  garment_key TEXT NOT NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  result_key TEXT NOT NULL UNIQUE,
  outfit_id TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL CHECK (status IN ('queued','running','succeeded','failed','cancelled')),
  error TEXT,
  created_at INTEGER NOT NULL,
  started_at INTEGER,
  finished_at INTEGER,
  dispatch_after INTEGER NOT NULL DEFAULT 0,
  preflight_failures INTEGER NOT NULL DEFAULT 0,
  UNIQUE (owner, idempotency_key)
);
CREATE INDEX jobs_owner_date ON generation_jobs(owner, created_at DESC);
CREATE INDEX jobs_owner_status ON generation_jobs(owner, status);
CREATE INDEX jobs_dispatch ON generation_jobs(status, dispatch_after);
CREATE INDEX jobs_started ON generation_jobs(status, started_at);
CREATE INDEX jobs_avatar ON generation_jobs(avatar_id, status);
CREATE INDEX jobs_garment ON generation_jobs(garment_id, status);

CREATE TABLE outfits (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL UNIQUE REFERENCES generation_jobs(id),
  owner TEXT NOT NULL,
  title TEXT NOT NULL,
  scene TEXT NOT NULL,
  pose TEXT NOT NULL,
  tags TEXT NOT NULL CHECK (json_valid(tags)),
  image_key TEXT NOT NULL UNIQUE,
  public_key TEXT UNIQUE,
  pending_key TEXT UNIQUE,
  publish_started_at INTEGER,
  publish_version INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX outfits_owner ON outfits(owner, created_at DESC);
CREATE INDEX outfits_showcase ON outfits(created_at DESC) WHERE public_key IS NOT NULL;

-- Each bucket is swept in bounded pages. Only keys reserved by this application
-- are eligible. All writers reserve a fresh key in D1 before their R2 put.
CREATE TABLE image_sweep_cursors (
  bucket TEXT PRIMARY KEY,
  cursor TEXT
);
