-- Panel-wide key/value state.
--
-- `setup.first_admin` makes "the first account to sign up becomes admin"
-- atomic: registration inserts this row with ON CONFLICT DO NOTHING in the
-- same transaction as the new account, and only the transaction that
-- actually inserted it grants the admin role. The primary key guarantees
-- that at most one sign-up ever wins, on SQLite and PostgreSQL alike, no
-- matter how many arrive at once. Installations that already have accounts
-- are marked as set up here (the value is the id of the first account).
CREATE TABLE panel_settings (
    key        TEXT PRIMARY KEY,
    value      TEXT NOT NULL DEFAULT '',
    updated_at INTEGER NOT NULL DEFAULT 0
);

INSERT INTO panel_settings (key, value, updated_at)
SELECT 'setup.first_admin', CAST(MIN(id) AS TEXT), CAST(strftime('%s', 'now') AS INTEGER)
  FROM users
HAVING COUNT(*) > 0;
