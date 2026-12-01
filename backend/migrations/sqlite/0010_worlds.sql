-- Worlds registered on a Minecraft server. World data lives in the server's
-- /data/worlds/<slug>/<dimension> directory; this table is the registry the
-- panel shows and searches.
CREATE TABLE IF NOT EXISTS worlds (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    server_id   INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    name        TEXT NOT NULL,
    slug        TEXT NOT NULL,
    seed        TEXT NOT NULL DEFAULT '',
    dimension   TEXT NOT NULL DEFAULT 'overworld',
    world_type  TEXT NOT NULL DEFAULT 'default',
    created_at  INTEGER NOT NULL DEFAULT (CAST(strftime('%s', 'now') AS INTEGER)),
    UNIQUE(server_id, slug)
);

CREATE INDEX IF NOT EXISTS idx_worlds_server ON worlds(server_id, id);
