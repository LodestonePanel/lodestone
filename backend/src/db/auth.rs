//! Account authentication store backed by SQLite.

use std::time::{SystemTime, UNIX_EPOCH};

use argon2::{
    Argon2,
    password_hash::{PasswordHasher, PasswordVerifier, phc::PasswordHash},
};
use sqlx::{Row, SqlitePool};

use crate::identity;

const SESSION_SECONDS: u64 = 7 * 24 * 60 * 60;

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PublicUser {
    pub id: String,
    pub username: String,
    pub role: String,
    pub created_at: u64,
}

#[derive(Debug, Clone, sqlx::FromRow)]
struct StoredUser {
    id: String,
    username: String,
    password_hash: String,
    role: String,
    created_at: String, // ISO 8601
}

pub struct AuthStore {
    pool: SqlitePool,
}

impl AuthStore {
    pub fn new(pool: SqlitePool) -> Self {
        Self { pool }
    }

    pub async fn register(
        &self,
        username: &str,
        password: &str,
    ) -> Result<(PublicUser, String), String> {
        let username = validate_credentials(username, password)?;

        let mut tx = self.pool.begin().await.map_err(|e| e.to_string())?;

        // Clean expired sessions. Compare against the same RFC 3339 format we
        // store, not SQLite's `datetime('now')`, which uses a space separator.
        sqlx::query("DELETE FROM sessions WHERE expires_at < ?")
            .bind(now_iso())
            .execute(&mut *tx)
            .await
            .map_err(|e| e.to_string())?;

        // Check for existing user (case-insensitive)
        let existing: Option<String> =
            sqlx::query_scalar("SELECT id FROM users WHERE LOWER(username) = LOWER(?)")
                .bind(&username)
                .fetch_optional(&mut *tx)
                .await
                .map_err(|e| e.to_string())?;
        if existing.is_some() {
            return Err("That username is already taken.".into());
        }

        // Determine role: first user = admin
        let count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM users")
            .fetch_one(&mut *tx)
            .await
            .map_err(|e| e.to_string())?;
        let role = if count == 0 { "admin" } else { "user" };

        // Hash password
        let password_hash = Argon2::default()
            .hash_password(password.as_bytes())
            .map_err(|error| format!("could not hash password: {error}"))?
            .to_string();

        let user_id = identity::random_hex(8)?;
        let now = now_iso();

        sqlx::query(
            "INSERT INTO users (id, username, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)"
        )
        .bind(&user_id)
        .bind(&username)
        .bind(&password_hash)
        .bind(role)
        .bind(&now)
        .execute(&mut *tx)
        .await
        .map_err(|e| e.to_string())?;

        // Create session
        let token = identity::random_hex(32)?;
        let expires_at = iso_plus_seconds(SESSION_SECONDS);

        sqlx::query("INSERT INTO sessions (token, username, expires_at) VALUES (?, ?, ?)")
            .bind(&token)
            .bind(&username)
            .bind(&expires_at)
            .execute(&mut *tx)
            .await
            .map_err(|e| e.to_string())?;

        tx.commit().await.map_err(|e| e.to_string())?;

        let created_at_secs = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs();

        Ok((
            PublicUser {
                id: user_id,
                username,
                role: role.to_string(),
                created_at: created_at_secs,
            },
            token,
        ))
    }

    pub async fn login(
        &self,
        username: &str,
        password: &str,
    ) -> Result<(PublicUser, String), String> {
        let mut tx = self.pool.begin().await.map_err(|e| e.to_string())?;

        // Clean expired sessions
        sqlx::query("DELETE FROM sessions WHERE expires_at < ?")
            .bind(now_iso())
            .execute(&mut *tx)
            .await
            .map_err(|e| e.to_string())?;

        let user: StoredUser = sqlx::query_as(
            "SELECT id, username, password_hash, role, created_at FROM users WHERE LOWER(username) = LOWER(?)"
        )
        .bind(username.trim())
        .fetch_optional(&mut *tx)
        .await
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "Invalid username or password.".to_string())?;

        let parsed = PasswordHash::new(&user.password_hash)
            .map_err(|_| "Stored password hash is invalid.".to_string())?;
        if Argon2::default()
            .verify_password(password.as_bytes(), &parsed)
            .is_err()
        {
            return Err("Invalid username or password.".into());
        }

        let token = identity::random_hex(32)?;
        let expires_at = iso_plus_seconds(SESSION_SECONDS);

        sqlx::query("INSERT INTO sessions (token, username, expires_at) VALUES (?, ?, ?)")
            .bind(&token)
            .bind(&user.username)
            .bind(&expires_at)
            .execute(&mut *tx)
            .await
            .map_err(|e| e.to_string())?;

        tx.commit().await.map_err(|e| e.to_string())?;

        let created_at = parse_iso(&user.created_at).timestamp() as u64;

        Ok((
            PublicUser {
                id: user.id,
                username: user.username,
                role: user.role,
                created_at,
            },
            token,
        ))
    }

    pub async fn authenticate(&self, token: &str) -> Option<PublicUser> {
        if token.is_empty() {
            return None;
        }

        let row = sqlx::query(
            r#"
            SELECT u.id, u.username, u.role, u.created_at
            FROM users u
            JOIN sessions s ON s.username = u.username
            WHERE s.token = ? AND s.expires_at > ?
            "#,
        )
        .bind(token)
        .bind(now_iso())
        .fetch_optional(&self.pool)
        .await
        .ok()??;

        let id: String = row.get("id");
        let username: String = row.get("username");
        let role: String = row.get("role");
        let created_at_str: String = row.get("created_at");
        let created_at = parse_iso(&created_at_str).timestamp() as u64;

        Some(PublicUser {
            id,
            username,
            role,
            created_at,
        })
    }

    pub async fn logout(&self, token: &str) {
        if token.is_empty() {
            return;
        }
        let _ = sqlx::query("DELETE FROM sessions WHERE token = ?")
            .bind(token)
            .execute(&self.pool)
            .await;
    }

    pub async fn is_first_user(&self) -> bool {
        let count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM users")
            .fetch_one(&self.pool)
            .await
            .unwrap_or(0);
        count == 0
    }
}

fn validate_credentials(username: &str, password: &str) -> Result<String, String> {
    let username = username.trim();
    if !(3..=32).contains(&username.len())
        || !username.bytes().all(|byte| {
            byte.is_ascii_alphanumeric() || byte == b'_' || byte == b'-' || byte == b'.'
        })
    {
        return Err("Username must be 3–32 characters using letters, numbers, _, - or .".into());
    }
    if !(8..=128).contains(&password.len()) {
        return Err("Password must be between 8 and 128 characters.".into());
    }
    Ok(username.to_string())
}

fn now_iso() -> String {
    chrono::Utc::now().to_rfc3339()
}

fn iso_plus_seconds(seconds: u64) -> String {
    (chrono::Utc::now() + chrono::Duration::seconds(seconds as i64)).to_rfc3339()
}

fn parse_iso(s: &str) -> chrono::DateTime<chrono::Utc> {
    chrono::DateTime::parse_from_rfc3339(s)
        .map(|dt| dt.with_timezone(&chrono::Utc))
        .unwrap_or_else(|_| chrono::Utc::now())
}
