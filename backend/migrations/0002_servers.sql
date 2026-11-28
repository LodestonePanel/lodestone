-- Minecraft servers managed by Lodestone. Each row maps to one container.
CREATE TABLE IF NOT EXISTS servers (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    name           TEXT NOT NULL,
    description    TEXT NOT NULL DEFAULT '',
    owner_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_by     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    container_name TEXT NOT NULL UNIQUE,
    port           INTEGER NOT NULL UNIQUE,
    -- provisioning: container is being pulled/created
    -- ready:        container was created successfully
    -- failed:       creation failed, see `error`
    status         TEXT NOT NULL DEFAULT 'provisioning',
    error          TEXT,
    created_at     INTEGER NOT NULL DEFAULT (CAST(strftime('%s', 'now') AS INTEGER))
);

CREATE INDEX IF NOT EXISTS idx_servers_owner_id ON servers(owner_id);
CREATE INDEX IF NOT EXISTS idx_servers_created_by ON servers(created_by);
