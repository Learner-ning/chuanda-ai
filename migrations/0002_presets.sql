CREATE TABLE presets (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('scene', 'pose')),
  name TEXT NOT NULL,
  UNIQUE(owner, kind, name)
);
