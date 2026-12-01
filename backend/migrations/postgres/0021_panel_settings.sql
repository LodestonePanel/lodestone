-- Panel-wide key/value state (same schema as
-- migrations/sqlite/0021_panel_settings.sql, which documents
-- `setup.first_admin`).
CREATE TABLE panel_settings (
    key        TEXT PRIMARY KEY,
    value      TEXT NOT NULL DEFAULT '',
    updated_at BIGINT NOT NULL DEFAULT 0
);

INSERT INTO panel_settings (key, value, updated_at)
SELECT 'setup.first_admin', CAST(MIN(id) AS TEXT), EXTRACT(EPOCH FROM now())::BIGINT
  FROM users
HAVING COUNT(*) > 0;
