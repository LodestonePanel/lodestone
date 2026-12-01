-- Single-use invite links for administrator-provisioned accounts. Only the
-- SHA-256 hash of each token is stored; the raw token lives in the link sent
-- to the invitee.
CREATE TABLE invites (
    token_hash TEXT PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s','now') AS INTEGER)),
    expires_at INTEGER NOT NULL,
    used_at    INTEGER
);
CREATE INDEX idx_invites_user ON invites(user_id);
