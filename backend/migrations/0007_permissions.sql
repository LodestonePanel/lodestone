-- Replace fixed Admin/Viewer roles with explicit permissions. Role-based
-- grants are removed; the owner can add people back with precise access.
DROP TABLE IF EXISTS server_subusers;

CREATE TABLE server_subusers (
    server_id  INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    permissions TEXT NOT NULL DEFAULT '[]',
    added_by   INTEGER NOT NULL REFERENCES users(id),
    created_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s', 'now') AS INTEGER)),
    PRIMARY KEY (server_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_server_subusers_user_id ON server_subusers(user_id);
