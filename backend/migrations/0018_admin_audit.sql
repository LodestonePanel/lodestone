-- Audit trail for administrative actions that are not tied to one server:
-- role changes, account deletion, and collection / service-template edits.
--
-- The actor's username is copied into each row and there are deliberately no
-- foreign keys, so the history survives when an account is later deleted.
-- `created_at` is always written by the API (Unix seconds) rather than by a
-- database-specific default.
CREATE TABLE IF NOT EXISTS admin_audit (
    id             INTEGER PRIMARY KEY,
    actor_id       INTEGER NOT NULL,
    actor_username TEXT NOT NULL,
    action         TEXT NOT NULL,
    target         TEXT NOT NULL,
    detail         TEXT,
    created_at     INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_created ON admin_audit(created_at);
