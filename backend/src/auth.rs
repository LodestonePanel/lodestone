use argon2::{
    Argon2,
    password_hash::{PasswordHasher, PasswordVerifier, phc::PasswordHash},
};
use axum::{
    Json,
    extract::State,
    http::StatusCode,
    response::{IntoResponse, Response},
};
use axum_extra::extract::cookie::{Cookie, CookieJar, SameSite};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use sqlx::{FromRow, SqlitePool};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use time::Duration as CookieDuration;

use crate::AppState;

pub const SESSION_COOKIE: &str = "granite_session";
const SESSION_TTL: Duration = Duration::from_secs(60 * 60 * 24 * 7);

#[derive(Debug, Deserialize)]
pub struct RegisterInput {
    pub email: String,
    pub username: String,
    pub password: String,
}

#[derive(Debug, Deserialize)]
pub struct LoginInput {
    pub email: String,
    pub password: String,
}

#[derive(Debug, Serialize, FromRow)]
pub struct User {
    pub id: i64,
    pub email: String,
    pub username: String,
}

/// Public view of a user, safe to show to other signed-in users (no email).
#[derive(Debug, Clone, Serialize, FromRow)]
pub struct UserSummary {
    pub id: i64,
    pub username: String,
}

#[derive(Serialize)]
pub struct UsersResponse {
    pub users: Vec<UserSummary>,
}

#[derive(Debug, FromRow)]
struct UserRecord {
    id: i64,
    email: String,
    username: String,
    password_hash: String,
}

#[derive(Serialize)]
pub struct AuthResponse {
    pub user: User,
}

#[derive(Serialize)]
struct ErrorBody {
    error: String,
}

#[derive(Debug)]
pub struct ApiError {
    status: StatusCode,
    message: String,
}

impl ApiError {
    pub fn new(status: StatusCode, message: impl Into<String>) -> Self {
        Self {
            status,
            message: message.into(),
        }
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        (
            self.status,
            Json(ErrorBody {
                error: self.message,
            }),
        )
            .into_response()
    }
}

pub fn bad_request(message: impl Into<String>) -> ApiError {
    ApiError::new(StatusCode::BAD_REQUEST, message)
}

pub fn unauthorized() -> ApiError {
    ApiError::new(StatusCode::UNAUTHORIZED, "Invalid or missing session.")
}

pub fn internal(message: impl Into<String>) -> ApiError {
    ApiError::new(StatusCode::INTERNAL_SERVER_ERROR, message)
}

pub fn forbidden(message: impl Into<String>) -> ApiError {
    ApiError::new(StatusCode::FORBIDDEN, message)
}

pub fn not_found(message: impl Into<String>) -> ApiError {
    ApiError::new(StatusCode::NOT_FOUND, message)
}

pub fn conflict(message: impl Into<String>) -> ApiError {
    ApiError::new(StatusCode::CONFLICT, message)
}

fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs() as i64
}

fn hash_token(token: &str) -> String {
    Sha256::digest(token.as_bytes())
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

fn hash_password(password: &str) -> Result<String, ApiError> {
    Argon2::default()
        .hash_password(password.as_bytes())
        .map(|hash| hash.to_string())
        .map_err(|_| internal("Could not hash password."))
}

fn verify_password(password: &str, stored: &str) -> Result<(), ApiError> {
    let parsed = PasswordHash::new(stored).map_err(|_| unauthorized())?;
    Argon2::default()
        .verify_password(password.as_bytes(), &parsed)
        .map_err(|_| unauthorized())
}

fn validate_registration(email: &str, username: &str, password: &str) -> Result<(), ApiError> {
    if email.is_empty() || email.len() > 254 || !email.contains('@') {
        return Err(bad_request("Enter a valid email address."));
    }

    let username_length = username.chars().count();
    if !(3..=32).contains(&username_length)
        || !username
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || ch == '_')
    {
        return Err(bad_request(
            "Username must be 3-32 letters, numbers, or underscores.",
        ));
    }

    if password.chars().count() < 8 {
        return Err(bad_request("Password must be at least 8 characters."));
    }

    Ok(())
}

async fn start_session(
    db: &SqlitePool,
    jar: CookieJar,
    user_id: i64,
) -> Result<CookieJar, ApiError> {
    let token = format!(
        "{:032x}{:032x}",
        rand::random::<u128>(),
        rand::random::<u128>()
    );

    sqlx::query("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)")
        .bind(hash_token(&token))
        .bind(user_id)
        .bind(now() + SESSION_TTL.as_secs() as i64)
        .execute(db)
        .await
        .map_err(|_| internal("Could not create session."))?;

    let cookie = Cookie::build((SESSION_COOKIE, token))
        .http_only(true)
        .same_site(SameSite::Lax)
        .path("/")
        .secure(!cfg!(debug_assertions))
        .max_age(CookieDuration::seconds(SESSION_TTL.as_secs() as i64))
        .build();

    Ok(jar.add(cookie))
}

pub async fn current_user(db: &SqlitePool, jar: &CookieJar) -> Result<User, ApiError> {
    let Some(cookie) = jar.get(SESSION_COOKIE) else {
        return Err(unauthorized());
    };

    sqlx::query_as::<_, User>(
        "SELECT u.id, u.email, u.username
           FROM sessions s
           JOIN users u ON u.id = s.user_id
          WHERE s.token_hash = ? AND s.expires_at > ?",
    )
    .bind(hash_token(cookie.value()))
    .bind(now())
    .fetch_optional(db)
    .await
    .map_err(|_| internal("Could not look up the session."))?
    .ok_or_else(unauthorized)
}

pub async fn register(
    State(state): State<AppState>,
    jar: CookieJar,
    Json(input): Json<RegisterInput>,
) -> Result<(CookieJar, Json<AuthResponse>), ApiError> {
    let email = input.email.trim().to_lowercase();
    let username = input.username.trim().to_string();
    validate_registration(&email, &username, &input.password)?;

    let password_hash = hash_password(&input.password)?;
    let user_id =
        match sqlx::query("INSERT INTO users (email, username, password_hash) VALUES (?, ?, ?)")
            .bind(&email)
            .bind(&username)
            .bind(&password_hash)
            .execute(&state.db)
            .await
        {
            Ok(result) => result.last_insert_rowid(),
            Err(sqlx::Error::Database(error)) if error.is_unique_violation() => {
                return Err(bad_request(
                    "That email address or username is already registered.",
                ));
            }
            Err(_) => return Err(internal("Could not create the account.")),
        };

    let user = User {
        id: user_id,
        email,
        username,
    };
    let jar = start_session(&state.db, jar, user_id).await?;
    Ok((jar, Json(AuthResponse { user })))
}

pub async fn login(
    State(state): State<AppState>,
    jar: CookieJar,
    Json(input): Json<LoginInput>,
) -> Result<(CookieJar, Json<AuthResponse>), ApiError> {
    let email = input.email.trim().to_lowercase();
    if email.is_empty() || input.password.is_empty() {
        return Err(bad_request("Email and password are required."));
    }

    let record: Option<UserRecord> =
        sqlx::query_as("SELECT id, email, username, password_hash FROM users WHERE email = ?")
            .bind(&email)
            .fetch_optional(&state.db)
            .await
            .map_err(|_| internal("Could not look up the account."))?;

    let Some(record) = record else {
        return Err(unauthorized());
    };

    verify_password(&input.password, &record.password_hash)?;

    let user = User {
        id: record.id,
        email: record.email,
        username: record.username,
    };
    let jar = start_session(&state.db, jar, user.id).await?;
    Ok((jar, Json(AuthResponse { user })))
}

pub async fn me(
    State(state): State<AppState>,
    jar: CookieJar,
) -> Result<Json<AuthResponse>, ApiError> {
    let user = current_user(&state.db, &jar).await?;
    Ok(Json(AuthResponse { user }))
}

pub async fn logout(State(state): State<AppState>, jar: CookieJar) -> (CookieJar, StatusCode) {
    if let Some(cookie) = jar.get(SESSION_COOKIE) {
        let _ = sqlx::query("DELETE FROM sessions WHERE token_hash = ?")
            .bind(hash_token(cookie.value()))
            .execute(&state.db)
            .await;
    }

    let jar = jar.remove(Cookie::from(SESSION_COOKIE));
    (jar, StatusCode::NO_CONTENT)
}

/// All registered users, used e.g. to pick a server owner.
pub async fn list_users(
    State(state): State<AppState>,
    jar: CookieJar,
) -> Result<Json<UsersResponse>, ApiError> {
    current_user(&state.db, &jar).await?;

    let users = sqlx::query_as::<_, UserSummary>(
        "SELECT id, username FROM users ORDER BY username COLLATE NOCASE",
    )
    .fetch_all(&state.db)
    .await
    .map_err(|_| internal("Could not list users."))?;

    Ok(Json(UsersResponse { users }))
}
