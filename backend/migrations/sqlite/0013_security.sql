-- Session renewal must respect the lifetime chosen at login.
ALTER TABLE sessions ADD COLUMN renewable INTEGER NOT NULL DEFAULT 1;
ALTER TABLE sessions ADD COLUMN max_expires_at INTEGER NOT NULL DEFAULT 0;
UPDATE sessions SET max_expires_at = expires_at;
