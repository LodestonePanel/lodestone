use sqlx::sqlite::{SqliteConnectOptions, SqlitePool, SqlitePoolOptions};
use std::{fs, str::FromStr};

#[derive(Clone)]
pub struct AppState {
    pub db: SqlitePool,
}

/// Open (and create if needed) the SQLite database, then apply bundled migrations.
pub async fn connect() -> Result<AppState, Box<dyn std::error::Error + Send + Sync>> {
    fs::create_dir_all("data")?;

    let url =
        std::env::var("DATABASE_URL").unwrap_or_else(|_| "sqlite://data/granite.db".to_string());
    let options = SqliteConnectOptions::from_str(&url)?.create_if_missing(true);
    let db = SqlitePoolOptions::new()
        .max_connections(5)
        .connect_with(options)
        .await?;

    sqlx::migrate!("./migrations").run(&db).await?;

    Ok(AppState { db })
}
