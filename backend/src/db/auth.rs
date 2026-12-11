//! Account authentication store backed by SQLite.

use std::time::{SystemTime, UNIX_EPOCH};

use argon2::{
    Argon2,
    password_hash::{PasswordHasher, PasswordVerifier, phc::PasswordHash},
};
use sqlx::{Row, SqlitePool};

use crate::identity;

pub(crate) const SESSION_SECONDS: u64 = 7 * 24 * 60 * 60;

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PublicUser {
    pub id: String,
    pub username: String,
    pub display_name: String,
    pub email: String,
    /// Relative URL of the avatar; `None` when no picture is uploaded.
    pub avatar_url: Option<String>,
    pub role: String,
    pub created_at: u64,
}

/// Build the public representation from a row that selects every profile column.
pub(crate) fn public_user_from_row(row: &sqlx::sqlite::SqliteRow) -> PublicUser {
    let id: String = row.get("id");
    let avatar_key: String = row.get("avatar_key");
    PublicUser {
        avatar_url: if avatar_key.is_empty() {
            None
        } else {
            Some(format!("/api/avatars/{id}"))
        },
        id,
        username: row.get("username"),
        display_name: row.get("display_name"),
        email: row.get("email"),
        role: row.get("role"),
        created_at: parse_iso(&row.get::<String, _>("created_at")).timestamp() as u64,
    }
}

#[derive(Debug, Clone, sqlx::FromRow)]
struct StoredUser {
    id: String,
    username: String,
    password_hash: String,
    display_name: String,
    email: String,
    avatar_key: String,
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
            "INSERT INTO users (id, username, password_hash, display_name, role, created_at) VALUES (?, ?, ?, ?, ?, ?)"
        )
        .bind(&user_id)
        .bind(&username)
        .bind(&password_hash)
        .bind(&username)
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
                avatar_url: None,
                display_name: username.clone(),
                email: String::new(),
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
            "SELECT id, username, password_hash, display_name, email, avatar_key, role, created_at FROM users WHERE LOWER(username) = LOWER(?)"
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
                avatar_url: if user.avatar_key.is_empty() {
                    None
                } else {
                    Some(format!("/api/avatars/{}", user.id))
                },
                id: user.id,
                username: user.username,
                display_name: user.display_name,
                email: user.email,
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
            SELECT u.id, u.username, u.display_name, u.email, u.avatar_key, u.role, u.created_at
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

        Some(public_user_from_row(&row))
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

    pub async fn get_public(&self, id: &str) -> Result<PublicUser, String> {
        let row = sqlx::query(
            "SELECT id, username, display_name, email, avatar_key, role, created_at FROM users WHERE id = ?",
        )
        .bind(id)
        .fetch_optional(&self.pool)
        .await
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "User not found.".to_string())?;
        Ok(public_user_from_row(&row))
    }

    /// Update profile fields. A username change is propagated to sessions and
    /// passkeys inside one transaction with foreign keys temporarily disabled
    /// on this dedicated connection (SQLite cannot cascade to a renamed key).
    pub async fn update_profile(
        &self,
        id: &str,
        display_name: &str,
        username: &str,
        email: &str,
    ) -> Result<PublicUser, String> {
        let username = validate_username(username)?;
        let display_name = display_name.trim();
        if display_name.is_empty() || display_name.len() > 64 {
            return Err("Display name must be between 1 and 64 characters.".into());
        }
        let email = email.trim();
        if email.len() > 254 || (!email.is_empty() && !email.contains('@')) {
            return Err("Enter a valid email address or leave it blank.".into());
        }

        let mut conn = self.pool.acquire().await.map_err(|e| e.to_string())?;

        // PRAGMA foreign_keys is a no-op inside a transaction, so set it first.
        sqlx::query("PRAGMA foreign_keys = OFF")
            .execute(&mut *conn)
            .await
            .map_err(|e| e.to_string())?;
        sqlx::query("BEGIN")
            .execute(&mut *conn)
            .await
            .map_err(|e| e.to_string())?;

        let result = async {
            let old_username: String =
                sqlx::query_scalar("SELECT username FROM users WHERE id = ?")
                    .bind(id)
                    .fetch_optional(&mut *conn)
                    .await
                    .map_err(|e| e.to_string())?
                    .ok_or_else(|| "User not found.".to_string())?;

            if old_username != username {
                let taken: Option<String> =
                    sqlx::query_scalar("SELECT id FROM users WHERE LOWER(username) = LOWER(?) AND id != ?")
                        .bind(&username)
                        .bind(id)
                        .fetch_optional(&mut *conn)
                        .await
                        .map_err(|e| e.to_string())?;
                if taken.is_some() {
                    return Err("That username is already taken.".into());
                }
            }

            if old_username != username {
                sqlx::query("UPDATE sessions SET username = ? WHERE username = ?")
                    .bind(&username)
                    .bind(&old_username)
                    .execute(&mut *conn)
                    .await
                    .map_err(|e| e.to_string())?;
                sqlx::query("UPDATE passkey_credentials SET username = ? WHERE username = ?")
                    .bind(&username)
                    .bind(&old_username)
                    .execute(&mut *conn)
                    .await
                    .map_err(|e| e.to_string())?;
            }

            sqlx::query(
                "UPDATE users SET username = ?, display_name = ?, email = ? WHERE id = ?",
            )
            .bind(&username)
            .bind(display_name)
            .bind(email)
            .bind(id)
            .execute(&mut *conn)
            .await
            .map_err(|e| e.to_string())?;

            Ok::<(), String>(())
        }
        .await;

        match result {
            Ok(()) => {
                sqlx::query("COMMIT")
                    .execute(&mut *conn)
                    .await
                    .map_err(|e| e.to_string())?;
            }
            Err(error) => {
                let _ = sqlx::query("ROLLBACK").execute(&mut *conn).await;
                sqlx::query("PRAGMA foreign_keys = ON")
                    .execute(&mut *conn)
                    .await
                    .ok();
                return Err(error);
            }
        }
        sqlx::query("PRAGMA foreign_keys = ON")
            .execute(&mut *conn)
            .await
            .map_err(|e| e.to_string())?;

        self.get_public(id).await
    }

    pub async fn update_password(
        &self,
        id: &str,
        current_password: &str,
        new_password: &str,
    ) -> Result<(), String> {
        if !(8..=128).contains(&new_password.len()) {
            return Err("Password must be between 8 and 128 characters.".into());
        }
        let hash: String = sqlx::query_scalar("SELECT password_hash FROM users WHERE id = ?")
            .bind(id)
            .fetch_optional(&self.pool)
            .await
            .map_err(|e| e.to_string())?
            .ok_or_else(|| "User not found.".to_string())?;
        let parsed = PasswordHash::new(&hash)
            .map_err(|_| "Stored password hash is invalid.".to_string())?;
        if Argon2::default()
            .verify_password(current_password.as_bytes(), &parsed)
            .is_err()
        {
            return Err("Current password is incorrect.".into());
        }
        let new_hash = Argon2::default()
            .hash_password(new_password.as_bytes())
            .map_err(|e| format!("could not hash password: {e}"))?
            .to_string();
        sqlx::query("UPDATE users SET password_hash = ? WHERE id = ?")
            .bind(new_hash)
            .bind(id)
            .execute(&self.pool)
            .await
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub async fn set_avatar_key(&self, id: &str, key: &str) -> Result<PublicUser, String> {
        sqlx::query("UPDATE users SET avatar_key = ? WHERE id = ?")
            .bind(key)
            .bind(id)
            .execute(&self.pool)
            .await
            .map_err(|e| e.to_string())?;
        self.get_public(id).await
    }

    pub async fn avatar_key_by_id(&self, id: &str) -> Result<Option<String>, String> {
        let key: Option<String> =
            sqlx::query_scalar("SELECT avatar_key FROM users WHERE id = ?")
                .bind(id)
                .fetch_optional(&self.pool)
                .await
                .map_err(|e| e.to_string())?;
        Ok(key.filter(|k| !k.is_empty()))
    }

    pub async fn is_first_user(&self) -> bool {
        let count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM users")
            .fetch_one(&self.pool)
            .await
            .unwrap_or(0);
        count == 0
    }
}

fn validate_username(username: &str) -> Result<String, String> {
    let username = username.trim();
    if !(3..=32).contains(&username.len())
        || !username.bytes().all(|byte| {
            byte.is_ascii_alphanumeric() || byte == b'_' || byte == b'-' || byte == b'.'
        })
    {
        return Err("Username must be 3–32 characters using letters, numbers, _, - or .".into());
    }
    Ok(username.to_string())
}

fn validate_credentials(username: &str, password: &str) -> Result<String, String> {
    let username = validate_username(username)?;
    if !(8..=128).contains(&password.len()) {
        return Err("Password must be between 8 and 128 characters.".into());
    }
    Ok(username)
}

pub(crate) fn now_iso() -> String {
    chrono::Utc::now().to_rfc3339()
}

pub(crate) fn iso_plus_seconds(seconds: u64) -> String {
    (chrono::Utc::now() + chrono::Duration::seconds(seconds as i64)).to_rfc3339()
}

pub(crate) fn parse_iso(s: &str) -> chrono::DateTime<chrono::Utc> {
    chrono::DateTime::parse_from_rfc3339(s)
        .map(|dt| dt.with_timezone(&chrono::Utc))
        .unwrap_or_else(|_| chrono::Utc::now())
}
