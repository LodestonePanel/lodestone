-- Collections group service definitions (eggs) together so administrators can
-- organise the templates they offer at server-creation time. Service
-- definitions themselves are TOML files under `services/`; this migration only
-- tracks the collections and their membership.
CREATE TABLE IF NOT EXISTS collections (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    created_by  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at  INTEGER NOT NULL DEFAULT (CAST(strftime('%s','now') AS INTEGER))
);

CREATE INDEX IF NOT EXISTS idx_collections_created_by ON collections(created_by);

CREATE TABLE IF NOT EXISTS collection_members (
    collection_id INTEGER NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
    service_id    TEXT NOT NULL, -- stem of the matching `services/*.toml` file
    created_at    INTEGER NOT NULL DEFAULT (CAST(strftime('%s','now') AS INTEGER)),
    PRIMARY KEY (collection_id, service_id)
);

CREATE INDEX IF NOT EXISTS idx_collection_members_service ON collection_members(service_id);
