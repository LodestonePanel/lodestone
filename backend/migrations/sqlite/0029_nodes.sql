-- no-transaction
-- Multi-node: every server runs on a node (see src/nodes/). The built-in node
-- `local` (id 1, url `local`) is the panel's own machine, driven directly
-- through lodestone-runtime; other nodes are agents reached over HTTP(S).
--
-- `token_hash` is the SHA-256 of the node's token (to recognise it without
-- decrypting); `token_encrypted` is the token itself, encrypted with the key
-- from NODE_SECRET_KEY (or the key generated on first start), because the
-- panel needs the plaintext to sign requests.
--
-- Host ports are unique per node, not panel-wide, so `servers.port` loses
-- its column-level UNIQUE in favour of UNIQUE (node_id, port). SQLite cannot
-- drop a column constraint, so `servers` is rebuilt (the documented 12-step
-- procedure). Foreign keys must be off while the old table is dropped, or
-- the drop would cascade into every table that references servers, and the
-- pragma only works outside a transaction; hence `no-transaction` above and
-- the explicit BEGIN/COMMIT.
PRAGMA foreign_keys = OFF;

BEGIN;

CREATE TABLE nodes (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    name            TEXT NOT NULL UNIQUE,
    url             TEXT NOT NULL,
    token_hash      TEXT NOT NULL DEFAULT '',
    token_encrypted TEXT NOT NULL DEFAULT '',
    -- Host name or IP players and SFTP clients connect to; empty = the
    -- browser's host name (sensible for `local`).
    public_host     TEXT NOT NULL DEFAULT '',
    port_base       INTEGER NOT NULL DEFAULT 25565,
    sftp_port_base  INTEGER NOT NULL DEFAULT 2022,
    -- Disabled nodes keep running their servers but get no new ones.
    enabled         INTEGER NOT NULL DEFAULT 1,
    last_seen_at    INTEGER,
    version         TEXT NOT NULL DEFAULT '',
    created_at      INTEGER NOT NULL DEFAULT (CAST(strftime('%s', 'now') AS INTEGER))
);

INSERT INTO nodes (id, name, url) VALUES (1, 'local', 'local');

CREATE TABLE servers_new (
    id                 INTEGER PRIMARY KEY AUTOINCREMENT,
    name               TEXT NOT NULL,
    description        TEXT NOT NULL DEFAULT '',
    owner_id           INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_by         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    container_name     TEXT NOT NULL UNIQUE,
    port               INTEGER NOT NULL,
    -- provisioning: container is being pulled/created
    -- ready:        container was created successfully
    -- failed:       creation failed, see `error`
    status             TEXT NOT NULL DEFAULT 'provisioning',
    error              TEXT,
    created_at         INTEGER NOT NULL DEFAULT (CAST(strftime('%s', 'now') AS INTEGER)),
    software           TEXT NOT NULL DEFAULT 'vanilla',
    icon               TEXT NOT NULL DEFAULT 'letter',
    kind               TEXT NOT NULL DEFAULT 'minecraft',
    image              TEXT NOT NULL DEFAULT '',
    installing         INTEGER NOT NULL DEFAULT 0,
    avatar_key         TEXT NOT NULL DEFAULT '',
    memory_mb          INTEGER NOT NULL DEFAULT 0,
    cpu_cores          INTEGER NOT NULL DEFAULT 0,
    pids_limit         INTEGER NOT NULL DEFAULT 0,
    service_key        TEXT NOT NULL DEFAULT '',
    service_name       TEXT NOT NULL DEFAULT '',
    service_collection TEXT NOT NULL DEFAULT '',
    version            TEXT NOT NULL DEFAULT '',
    build              TEXT NOT NULL DEFAULT '',
    exposure           TEXT NOT NULL DEFAULT 'public',
    network_alias      TEXT NOT NULL DEFAULT '',
    connection         TEXT NOT NULL DEFAULT '',
    sftp_port          INTEGER NOT NULL DEFAULT 0,
    sftp_password      TEXT NOT NULL DEFAULT '',
    sftp_username      TEXT NOT NULL DEFAULT '',
    sftp_user_id       INTEGER,
    node_id            INTEGER NOT NULL DEFAULT 1 REFERENCES nodes(id),
    UNIQUE (node_id, port)
);

INSERT INTO servers_new
       (id, name, description, owner_id, created_by, container_name, port, status, error,
        created_at, software, icon, kind, image, installing, avatar_key, memory_mb,
        cpu_cores, pids_limit, service_key, service_name, service_collection, version,
        build, exposure, network_alias, connection, sftp_port, sftp_password,
        sftp_username, sftp_user_id, node_id)
SELECT id, name, description, owner_id, created_by, container_name, port, status, error,
       created_at, software, icon, kind, image, installing, avatar_key, memory_mb,
       cpu_cores, pids_limit, service_key, service_name, service_collection, version,
       build, exposure, network_alias, connection, sftp_port, sftp_password,
       sftp_username, sftp_user_id, 1
  FROM servers;

DROP TABLE servers;
ALTER TABLE servers_new RENAME TO servers;

CREATE INDEX idx_servers_owner_id ON servers(owner_id);
CREATE INDEX idx_servers_created_by ON servers(created_by);
CREATE INDEX idx_servers_node_id ON servers(node_id);

COMMIT;

PRAGMA foreign_keys = ON;
