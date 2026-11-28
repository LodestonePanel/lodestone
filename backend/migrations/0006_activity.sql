-- Audit trail of meaningful actions on a server, shown on the Activity tab.
CREATE TABLE IF NOT EXISTS server_activity (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    server_id  INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    actor_id   INTEGER NOT NULL REFERENCES users(id),
    kind       TEXT NOT NULL,
    detail     TEXT,
    created_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s', 'now') AS INTEGER))
);

CREATE INDEX IF NOT EXISTS idx_server_activity_server
    ON server_activity(server_id, created_at DESC, id DESC);
