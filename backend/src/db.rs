//! SQLite database layer for persistent storage.
//!
//! Replaces JSON file storage with a proper relational database.
//! All tables are created on startup; migrations are additive only.

use std::path::Path;

use anyhow::Context as _;
use chrono::{DateTime, Utc};
use sqlx::{SqlitePool, sqlite::SqlitePoolOptions};

use crate::identity::Identity;

pub mod auth;
pub mod node;
pub mod passkey;
pub mod server;
pub mod service;
pub mod totp;

pub use auth::AuthStore;
pub use node::NodeStore;
pub use passkey::PasskeyStore;
pub use server::ServerStore;
pub use service::ServiceStore;
pub use totp::TotpStore;

/// Database connection pool and schema initialization.
#[derive(Clone)]
pub struct Database {
    pool: SqlitePool,
}

impl Database {
    /// Open (or create) the SQLite database at `path` and run migrations.
    pub async fn connect(path: &Path) -> anyhow::Result<Self> {
        // Ensure parent directory exists
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).context("create state directory")?;
        }

        let url = format!("sqlite://{}?mode=rwc", path.display());
        let pool = SqlitePoolOptions::new()
            .max_connections(10)
            .connect(&url)
            .await
            .context("open SQLite pool")?;

        // Run schema initialization
        Self::migrate(&pool).await?;

        Ok(Self { pool })
    }

    pub fn auth(&self) -> AuthStore {
        AuthStore::new(self.pool.clone())
    }

    pub fn nodes(&self) -> NodeStore {
        NodeStore::new(self.pool.clone())
    }

    pub fn servers(&self) -> ServerStore {
        ServerStore::new(self.pool.clone())
    }

    pub fn services(&self) -> ServiceStore {
        ServiceStore::new(self.pool.clone())
    }

    pub fn passkeys(&self) -> PasskeyStore {
        PasskeyStore::new(self.pool.clone())
    }

    pub fn totp(&self) -> TotpStore {
        TotpStore::new(self.pool.clone())
    }

    pub fn pool(&self) -> &SqlitePool {
        &self.pool
    }

    /// Create all tables if they don't exist.
    pub async fn migrate(pool: &SqlitePool) -> anyhow::Result<()> {
        sqlx::query(
            r#"
            CREATE TABLE IF NOT EXISTS services (
                key       TEXT PRIMARY KEY,
                name      TEXT NOT NULL,
                author    TEXT NOT NULL,
                description TEXT NOT NULL,
                image     TEXT NOT NULL,
                software  TEXT NOT NULL,
                startup_command TEXT NOT NULL,
                container_port INTEGER NOT NULL,
                memory_mb INTEGER NOT NULL,
                cpu_cores INTEGER NOT NULL,
                source    TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );
            "#,
        )
        .execute(pool)
        .await?;

        sqlx::query(
            r#"
            CREATE TABLE IF NOT EXISTS service_docker_images (
                service_key TEXT NOT NULL REFERENCES services(key) ON DELETE CASCADE,
                name        TEXT NOT NULL,
                image       TEXT NOT NULL,
                PRIMARY KEY (service_key, name)
            );
            "#,
        )
        .execute(pool)
        .await?;

        sqlx::query(
            r#"
            CREATE TABLE IF NOT EXISTS service_startup_commands (
                service_key TEXT NOT NULL REFERENCES services(key) ON DELETE CASCADE,
                name        TEXT NOT NULL,
                command     TEXT NOT NULL,
                PRIMARY KEY (service_key, name)
            );
            "#,
        )
        .execute(pool)
        .await?;

        sqlx::query(
            r#"
            CREATE TABLE IF NOT EXISTS servers (
                id          TEXT PRIMARY KEY,
                name        TEXT NOT NULL,
                description TEXT NOT NULL DEFAULT '',
                service_key TEXT NOT NULL REFERENCES services(key),
                software    TEXT NOT NULL,
                image       TEXT NOT NULL,
                image_name  TEXT NOT NULL,
                node_id     TEXT NOT NULL,
                node_name   TEXT NOT NULL,
                address     TEXT NOT NULL,
                port        INTEGER NOT NULL,
                status      TEXT NOT NULL,
                created_at  TEXT NOT NULL DEFAULT (datetime('now'))
            );
            "#,
        )
        .execute(pool)
        .await?;

        sqlx::query(
            r#"
            CREATE TABLE IF NOT EXISTS server_resources (
                server_id  TEXT PRIMARY KEY REFERENCES servers(id) ON DELETE CASCADE,
                cpu_mode   TEXT NOT NULL,
                cpu_value  REAL,
                mem_mode   TEXT NOT NULL,
                mem_value  INTEGER,
                disk_mode  TEXT NOT NULL,
                disk_value INTEGER,
                swap_mode  TEXT NOT NULL,
                swap_value INTEGER,
                oom_killer INTEGER NOT NULL DEFAULT 0
            );
            "#,
        )
        .execute(pool)
        .await?;

        sqlx::query(
            r#"
            CREATE TABLE IF NOT EXISTS nodes (
                id          TEXT PRIMARY KEY,
                name        TEXT NOT NULL,
                description TEXT NOT NULL DEFAULT '',
                url         TEXT NOT NULL,
                key         TEXT NOT NULL,
                created_at  TEXT NOT NULL DEFAULT (datetime('now'))
            );
            "#,
        )
        .execute(pool)
        .await?;

        sqlx::query(
            r#"
            CREATE TABLE IF NOT EXISTS node_states (
                node_id    TEXT PRIMARY KEY REFERENCES nodes(id) ON DELETE CASCADE,
                state      TEXT NOT NULL,
                message    TEXT,
                info_name  TEXT,
                info_version TEXT,
                info_platform TEXT,
                info_arch  TEXT,
                info_podman INTEGER NOT NULL DEFAULT 0,
                updated_at TEXT NOT NULL DEFAULT (datetime('now'))
            );
            "#,
        )
        .execute(pool)
        .await?;

        sqlx::query(
            r#"
            CREATE TABLE IF NOT EXISTS users (
                id            TEXT PRIMARY KEY,
                username      TEXT NOT NULL UNIQUE,
                password_hash TEXT NOT NULL,
                display_name  TEXT NOT NULL DEFAULT '',
                email         TEXT NOT NULL DEFAULT '',
                avatar_key    TEXT NOT NULL DEFAULT '',
                role          TEXT NOT NULL DEFAULT 'user',
                created_at    TEXT NOT NULL DEFAULT (datetime('now')),
                totp_secret   TEXT NOT NULL DEFAULT '',
                totp_enabled  INTEGER NOT NULL DEFAULT 0
            );
            "#,
        )
        .execute(pool)
        .await?;

        // Add TOTP columns if upgrading from older schema
        sqlx::query("ALTER TABLE users ADD COLUMN totp_secret TEXT NOT NULL DEFAULT '';")
            .execute(pool)
            .await
            .ok();
        sqlx::query("ALTER TABLE users ADD COLUMN totp_enabled INTEGER NOT NULL DEFAULT 0;")
            .execute(pool)
            .await
            .ok();
        sqlx::query("ALTER TABLE users ADD COLUMN display_name TEXT NOT NULL DEFAULT '';")
            .execute(pool)
            .await
            .ok();
        sqlx::query("ALTER TABLE users ADD COLUMN email TEXT NOT NULL DEFAULT '';")
            .execute(pool)
            .await
            .ok();
        sqlx::query("ALTER TABLE users ADD COLUMN avatar_key TEXT NOT NULL DEFAULT '';")
            .execute(pool)
            .await
            .ok();

        sqlx::query(
            r#"
            CREATE TABLE IF NOT EXISTS sessions (
                token      TEXT PRIMARY KEY,
                username   TEXT NOT NULL REFERENCES users(username) ON DELETE CASCADE,
                expires_at TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );
            "#,
        )
        .execute(pool)
        .await?;

        sqlx::query(
            r#"
            CREATE TABLE IF NOT EXISTS daemon_identity (
                id       INTEGER PRIMARY KEY CHECK (id = 1),
                key      TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );
            "#,
        )
        .execute(pool)
        .await?;

        // WebAuthn credentials. `credential` holds a serialised webauthn-rs
        // Passkey (public key + counter + backup flags); no private keys here.
        sqlx::query(
            r#"
            CREATE TABLE IF NOT EXISTS passkey_credentials (
                id           TEXT PRIMARY KEY,
                username     TEXT NOT NULL REFERENCES users(username) ON DELETE CASCADE,
                user_handle  TEXT NOT NULL,
                name         TEXT NOT NULL,
                credential   TEXT NOT NULL,
                created_at   TEXT NOT NULL DEFAULT (datetime('now'))
            );
            "#,
        )
        .execute(pool)
        .await?;

        // Create indexes
        sqlx::query("CREATE INDEX IF NOT EXISTS idx_servers_node_id ON servers(node_id);")
            .execute(pool)
            .await?;
        sqlx::query("CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);")
            .execute(pool)
            .await?;
        sqlx::query(
            "CREATE INDEX IF NOT EXISTS idx_passkeys_username ON passkey_credentials(username);",
        )
        .execute(pool)
        .await?;
        sqlx::query("CREATE INDEX IF NOT EXISTS idx_passkeys_user_handle ON passkey_credentials(user_handle);")
            .execute(pool)
            .await?;
        sqlx::query("CREATE INDEX IF NOT EXISTS idx_nodes_url ON nodes(url);")
            .execute(pool)
            .await?;

        Ok(())
    }
}

/// Initialize the database with default services if empty, and ensure daemon identity exists.
pub async fn initialize_database(
    db: &Database,
    services_dir: &Path,
    identity: &Identity,
    dev_mode: bool,
    local_port: u16,
) -> anyhow::Result<()> {
    // Ensure daemon identity is stored
    let existing: Option<String> =
        sqlx::query_scalar("SELECT key FROM daemon_identity WHERE id = 1")
            .fetch_optional(db.pool())
            .await?;
    if existing.is_none() {
        sqlx::query("INSERT INTO daemon_identity (id, key) VALUES (1, ?)")
            .bind(identity.key())
            .execute(db.pool())
            .await?;
    }

    // In dev mode, ensure local node exists
    if dev_mode {
        let local_url = format!("http://127.0.0.1:{local_port}");
        let existing: Option<String> =
            sqlx::query_scalar("SELECT id FROM nodes WHERE id = 'node-local'")
                .fetch_optional(db.pool())
                .await?;
        if existing.is_none() {
            sqlx::query(
                r#"
                INSERT INTO nodes (id, name, description, url, key)
                VALUES ('node-local', 'Local development node', 'Development node registered automatically.', ?, ?)
                "#,
            )
            .bind(&local_url)
            .bind(identity.key())
            .execute(db.pool())
            .await?;
        }
    }

    // Load default services from TOML files if services table is empty
    let count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM services")
        .fetch_one(db.pool())
        .await?;
    if count == 0 {
        load_default_services(db, services_dir).await?;
    }

    Ok(())
}

/// Load service TOML files from the services directory into the database.
async fn load_default_services(db: &Database, services_dir: &Path) -> anyhow::Result<()> {
    let mut entries = std::fs::read_dir(services_dir)?
        .filter_map(|e| e.ok())
        .filter(|e| e.path().extension().is_some_and(|ext| ext == "toml"))
        .collect::<Vec<_>>();
    entries.sort_by_key(|e| e.file_name());

    for entry in entries {
        let source = std::fs::read_to_string(entry.path())?;
        let file: crate::ServiceFile = toml::from_str(&source)?;
        let service = crate::service_from_file(
            entry
                .path()
                .file_stem()
                .unwrap()
                .to_string_lossy()
                .to_string(),
            source,
            file,
        )
        .map_err(|error| anyhow::anyhow!("{error}"))?;
        ServiceStore::create(db.pool(), &service)
            .await
            .map_err(|error| anyhow::anyhow!("{error}"))?;
    }
    Ok(())
}

/// Helper to get current timestamp as ISO 8601 string.
pub fn now_iso() -> String {
    Utc::now().to_rfc3339()
}

/// Parse ISO 8601 string to DateTime<Utc>.
pub fn parse_iso(s: &str) -> DateTime<Utc> {
    DateTime::parse_from_rfc3339(s)
        .map(|dt| dt.with_timezone(&Utc))
        .unwrap_or_else(|_| Utc::now())
}
