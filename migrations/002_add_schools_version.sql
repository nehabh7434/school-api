-- Migration: add optimistic concurrency versioning for schools
ALTER TABLE schools
  ADD COLUMN IF NOT EXISTS version INT NOT NULL DEFAULT 0;
