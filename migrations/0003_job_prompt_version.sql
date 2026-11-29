-- Jobs created before this column used the first wardrobe prompt template.
ALTER TABLE generation_jobs ADD COLUMN prompt_version TEXT NOT NULL DEFAULT 'wardrobe-v1';
