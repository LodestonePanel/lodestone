-- Users other than the owner who have been granted access to a server.
-- The owner is stored on servers.owner_id and is never a row here.
CREATE TABLE IF NOT EXISTS server_subusers (
    server_id INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    user_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role      TEXT NOT NULL CHECK (role IN ('admin', 'viewer')),
    added_by  INTEGER NOT NULL REFERENCES users(id),
    created_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s', 'now') AS INTEGER)),
    PRIMARY KEY (server_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_server_subusers_user_id ON server_subusers(user_id);
