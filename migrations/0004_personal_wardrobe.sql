ALTER TABLE library ADD COLUMN source TEXT NOT NULL DEFAULT 'owned'
  CHECK (source IN ('owned', 'considering'));

CREATE TABLE personal_combinations (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  title TEXT NOT NULL,
  avatar_id TEXT NOT NULL REFERENCES library(id),
  top_id TEXT REFERENCES library(id),
  bottom_id TEXT REFERENCES library(id),
  dress_id TEXT REFERENCES library(id),
  pose TEXT NOT NULL CHECK (pose IN ('正面', '行走', '侧身')),
  created_at INTEGER NOT NULL,
  CHECK (top_id <> bottom_id),
  CHECK ((dress_id IS NULL AND (top_id IS NOT NULL OR bottom_id IS NOT NULL))
      OR (dress_id IS NOT NULL AND top_id IS NULL AND bottom_id IS NULL))
);
CREATE INDEX personal_combinations_owner ON personal_combinations(owner, created_at DESC, id);
