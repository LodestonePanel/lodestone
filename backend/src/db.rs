//! Database connection and migrations.
//!
//! The API talks to either SQLite (the default) or PostgreSQL through sqlx's
//! `Any` driver. Which one is used is decided at startup by the scheme of
//! `DATABASE_URL`; the rest of the code base only sees [`Db`].
//!
//! Queries are written once in the subset of SQL both databases understand:
//! numbered placeholders (`$1`, `$2`, … — SQLite accepts them too), `RETURNING`
//! instead of `last_insert_rowid()`, `ON CONFLICT … DO NOTHING` instead of
//! `INSERT OR IGNORE`, `LOWER(…)` instead of `COLLATE NOCASE`, integers (i64)
//! for flags and Unix-second timestamps, and no database-specific functions.
//! Each database has its own migration directory because DDL differs.

use sqlx::any::{AnyPoolOptions, install_default_drivers};
use sqlx::migrate::Migrator;
use std::{
    fmt, fs,
    path::{Path as FsPath, PathBuf},
};

/// Connection pool shared by every handler.
pub type Db = sqlx::AnyPool;

/// The default keeps the database file used since the first release.
const DEFAULT_DATABASE_URL: &str = "sqlite://data/lodestone.db";
/// SQLite file used before the rename to Lodestone (see `adopt_legacy_file`).
const LEGACY_DATABASE_FILE: &str = "data/granite.db";
const DATABASE_FILE: &str = "data/lodestone.db";
const DEFAULT_MAX_CONNECTIONS: u32 = 5;

static SQLITE_MIGRATIONS: Migrator = sqlx::migrate!("./migrations/sqlite");
static POSTGRES_MIGRATIONS: Migrator = sqlx::migrate!("./migrations/postgres");

/// Supported database backends.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Backend {
    Sqlite,
    Postgres,
}

impl Backend {
    /// Pick the backend from a connection URL's scheme.
    pub fn from_url(url: &str) -> Result<Self, String> {
        let scheme = url
            .split_once(':')
            .map(|(scheme, _)| scheme.to_ascii_lowercase())
            .unwrap_or_default();
        match scheme.as_str() {
            "sqlite" => Ok(Self::Sqlite),
            "postgres" | "postgresql" => Ok(Self::Postgres),
            _ => Err(format!(
                "DATABASE_URL must start with sqlite:// or postgres:// (got scheme {scheme:?})"
            )),
        }
    }

    fn migrator(self) -> &'static Migrator {
        match self {
            Self::Sqlite => &SQLITE_MIGRATIONS,
            Self::Postgres => &POSTGRES_MIGRATIONS,
        }
    }
}

impl fmt::Display for Backend {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            Self::Sqlite => "SQLite",
            Self::Postgres => "PostgreSQL",
        })
    }
}

/// SQLite only creates a missing database file when asked to (`mode=rwc`);
/// keep the previous create-on-first-start behavior unless the URL sets a mode.
fn sqlite_url(url: &str) -> String {
    let has_mode = url
        .split_once('?')
        .is_some_and(|(_, query)| query.split('&').any(|pair| pair.starts_with("mode=")));
    if has_mode {
        url.to_string()
    } else if url.contains('?') {
        format!("{url}&mode=rwc")
    } else {
        format!("{url}?mode=rwc")
    }
}

fn max_connections() -> Result<u32, String> {
    match std::env::var("DATABASE_MAX_CONNECTIONS") {
        Ok(value) if !value.trim().is_empty() => match value.trim().parse::<u32>() {
            Ok(count) if count > 0 => Ok(count),
            _ => Err(format!(
                "DATABASE_MAX_CONNECTIONS must be a positive integer (got {value:?})"
            )),
        },
        _ => Ok(DEFAULT_MAX_CONNECTIONS),
    }
}

/// Installs from before the rename keep their default SQLite file at
/// `data/granite.db`. Move it (and its WAL/SHM side files) to the new default
/// name, unless a `data/lodestone.db` already exists.
fn adopt_legacy_file(legacy: &FsPath, current: &FsPath) -> std::io::Result<()> {
    if !legacy.exists() || current.exists() {
        return Ok(());
    }
    for suffix in ["-wal", "-shm", "-journal"] {
        let from = PathBuf::from(format!("{}{suffix}", legacy.display()));
        if from.exists() {
            fs::rename(&from, format!("{}{suffix}", current.display()))?;
        }
    }
    fs::rename(legacy, current)?;
    tracing::info!(
        "Renamed {} to {} (Lodestone rename)",
        legacy.display(),
        current.display()
    );
    Ok(())
}

/// Connect to the configured database and apply its bundled migrations.
pub async fn connect() -> Result<Db, Box<dyn std::error::Error + Send + Sync>> {
    install_default_drivers();

    let configured = std::env::var("DATABASE_URL")
        .ok()
        .filter(|value| !value.trim().is_empty());
    if configured.is_none() {
        adopt_legacy_file(
            FsPath::new(LEGACY_DATABASE_FILE),
            FsPath::new(DATABASE_FILE),
        )?;
    }
    let url = configured.unwrap_or_else(|| DEFAULT_DATABASE_URL.to_string());
    let backend = Backend::from_url(&url)?;
    let url = match backend {
        Backend::Sqlite => {
            fs::create_dir_all("data")?;
            sqlite_url(&url)
        }
        Backend::Postgres => url,
    };

    let db = AnyPoolOptions::new()
        .max_connections(max_connections()?)
        .connect(&url)
        .await?;

    backend.migrator().run(&db).await?;
    tracing::info!("Using {backend} database");

    Ok(db)
}

/// A migrated in-memory SQLite database for tests. One connection, because
/// every connection to `sqlite::memory:` is a database of its own.
#[cfg(test)]
pub async fn memory() -> Db {
    install_default_drivers();
    let db = AnyPoolOptions::new()
        .max_connections(1)
        .connect("sqlite::memory:")
        .await
        .expect("in-memory SQLite opens");
    SQLITE_MIGRATIONS.run(&db).await.expect("migrations apply");
    db
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeSet;

    /// A database from before nodes existed keeps every server, its history
    /// and its ports, all on the built-in local node.
    #[tokio::test]
    async fn migrates_a_single_node_database() {
        install_default_drivers();
        let db = AnyPoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();
        SQLITE_MIGRATIONS.run_to(28, &db).await.unwrap();
        sqlx::query("PRAGMA foreign_keys = ON")
            .execute(&db)
            .await
            .unwrap();
        sqlx::query("INSERT INTO users (username, email, password_hash) VALUES ('a', 'a@x', 'x')")
            .execute(&db)
            .await
            .unwrap();
        for (name, port, sftp) in [("one", 25565, 2022), ("two", 25566, 0)] {
            sqlx::query(
                "INSERT INTO servers (name, owner_id, created_by, container_name, port, sftp_port,
                                      status, network_alias)
                 VALUES ($1, 1, 1, $2, $3, $4, 'ready', 'server-1')",
            )
            .bind(name)
            .bind(format!("lodestone-{name}"))
            .bind(port)
            .bind(sftp)
            .execute(&db)
            .await
            .unwrap();
        }
        sqlx::query("INSERT INTO server_activity (server_id, actor_id, kind) VALUES (1, 1, 'x')")
            .execute(&db)
            .await
            .unwrap();
        sqlx::query("INSERT INTO server_subusers (server_id, user_id, added_by) VALUES (2, 1, 1)")
            .execute(&db)
            .await
            .unwrap();

        SQLITE_MIGRATIONS.run(&db).await.unwrap();

        let nodes: Vec<(i64, String, String)> = sqlx::query_as("SELECT id, name, url FROM nodes")
            .fetch_all(&db)
            .await
            .unwrap();
        assert_eq!(nodes, vec![(1, "local".to_string(), "local".to_string())]);
        let servers: Vec<(String, i64, i64, i64, String)> = sqlx::query_as(
            "SELECT name, port, sftp_port, node_id, network_alias FROM servers ORDER BY id",
        )
        .fetch_all(&db)
        .await
        .unwrap();
        assert_eq!(
            servers,
            vec![
                ("one".into(), 25565, 2022, 1, "server-1".into()),
                ("two".into(), 25566, 0, 1, "server-1".into()),
            ]
        );
        // Rows that reference servers survived the table rebuild...
        let activity: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM server_activity")
            .fetch_one(&db)
            .await
            .unwrap();
        let subusers: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM server_subusers")
            .fetch_one(&db)
            .await
            .unwrap();
        assert_eq!((activity, subusers), (1, 1));
        let broken: Vec<(String, i64, String, i64)> = sqlx::query_as("PRAGMA foreign_key_check")
            .fetch_all(&db)
            .await
            .unwrap();
        assert!(broken.is_empty(), "{broken:?}");
        // ...and still cascade with them.
        sqlx::query("DELETE FROM servers WHERE id = 1")
            .execute(&db)
            .await
            .unwrap();
        let activity: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM server_activity")
            .fetch_one(&db)
            .await
            .unwrap();
        assert_eq!(activity, 0);

        // Ports are now unique per node, not panel-wide.
        sqlx::query("INSERT INTO nodes (name, url) VALUES ('b', 'http://b:8443')")
            .execute(&db)
            .await
            .unwrap();
        let insert = |container: &'static str, node: i64| {
            sqlx::query(
                "INSERT INTO servers (name, owner_id, created_by, container_name, port, node_id)
                 VALUES ('x', 1, 1, $1, 25566, $2)",
            )
            .bind(container)
            .bind(node)
        };
        insert("on-b", 2).execute(&db).await.unwrap();
        assert!(insert("again-on-local", 1).execute(&db).await.is_err());
        assert!(insert("again-on-b", 2).execute(&db).await.is_err());
    }

    #[test]
    fn adopts_the_legacy_database_file() {
        let dir = std::env::temp_dir().join(format!("lodestone-db-{:x}", rand::random::<u64>()));
        fs::create_dir_all(&dir).unwrap();
        let legacy = dir.join("granite.db");
        let current = dir.join("lodestone.db");
        fs::write(&legacy, "db").unwrap();
        fs::write(dir.join("granite.db-wal"), "wal").unwrap();

        adopt_legacy_file(&legacy, &current).unwrap();
        assert!(!legacy.exists());
        assert_eq!(fs::read_to_string(&current).unwrap(), "db");
        assert_eq!(
            fs::read_to_string(dir.join("lodestone.db-wal")).unwrap(),
            "wal"
        );

        // An existing new file is never overwritten.
        fs::write(&legacy, "old").unwrap();
        adopt_legacy_file(&legacy, &current).unwrap();
        assert_eq!(fs::read_to_string(&current).unwrap(), "db");
        assert!(legacy.exists());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn backend_follows_url_scheme() {
        assert_eq!(
            Backend::from_url("sqlite://data/lodestone.db"),
            Ok(Backend::Sqlite)
        );
        assert_eq!(Backend::from_url("sqlite::memory:"), Ok(Backend::Sqlite));
        assert_eq!(
            Backend::from_url("postgres://u:p@localhost/lodestone"),
            Ok(Backend::Postgres)
        );
        assert_eq!(
            Backend::from_url("PostgreSQL://localhost/lodestone"),
            Ok(Backend::Postgres)
        );
        assert!(Backend::from_url("mysql://localhost/x").is_err());
        assert!(Backend::from_url("data/lodestone.db").is_err());
    }

    #[test]
    fn sqlite_urls_create_missing_files_by_default() {
        assert_eq!(
            sqlite_url("sqlite://data/lodestone.db"),
            "sqlite://data/lodestone.db?mode=rwc"
        );
        assert_eq!(
            sqlite_url("sqlite://data/lodestone.db?cache=shared"),
            "sqlite://data/lodestone.db?cache=shared&mode=rwc"
        );
        assert_eq!(
            sqlite_url("sqlite://data/lodestone.db?mode=ro"),
            "sqlite://data/lodestone.db?mode=ro"
        );
    }

    /// Migrations after the PostgreSQL baseline (which covers SQLite
    /// 0001-0018) must exist for both databases under the same version.
    #[test]
    fn migrations_stay_in_sync() {
        const BASELINE: i64 = 18;
        let versions = |migrator: &Migrator| -> BTreeSet<i64> {
            migrator
                .iter()
                .map(|migration| migration.version)
                .filter(|version| *version > BASELINE)
                .collect()
        };
        assert_eq!(
            versions(&SQLITE_MIGRATIONS),
            versions(&POSTGRES_MIGRATIONS),
            "add every new migration to both migrations/sqlite and migrations/postgres"
        );
        assert!(
            POSTGRES_MIGRATIONS
                .iter()
                .all(|migration| migration.version == 1 || migration.version > BASELINE),
            "PostgreSQL versions 2-{BASELINE} are reserved by the baseline schema"
        );
    }
}
