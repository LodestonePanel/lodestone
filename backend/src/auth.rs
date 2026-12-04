use argon2::{
    Argon2,
    password_hash::{PasswordHasher, PasswordVerifier, phc::PasswordHash},
};
use axum::{
    Json,
    extract::State,
    http::{StatusCode, Uri},
    response::{IntoResponse, Response},
};
use axum_extra::extract::cookie::{Cookie, CookieJar, SameSite};
use serde::{Deserialize, Serialize};
use serde_json::json;
use sqlx::FromRow;
use std::{sync::LazyLock, time::Duration};
use time::{Duration as CookieDuration, OffsetDateTime};

use crate::{
    AppState,
    db::Db,
    roles::{self, Permission},
    util::{hash_token, now, random_token, secure_cookie},
};

pub const SESSION_COOKIE: &str = "lodestone_session";
/// Cookie name used before the rename to Lodestone. Still accepted, so
/// existing sign-ins keep working; the web app moves it to the new name.
pub const LEGACY_SESSION_COOKIE: &str = "granite_session";

/// The session token from the current or the legacy cookie.
fn session_token(jar: &CookieJar) -> Option<String> {
    jar.get(SESSION_COOKIE)
        .or_else(|| jar.get(LEGACY_SESSION_COOKIE))
        .map(|cookie| cookie.value().to_string())
}
/// Default session lifetime. Active sessions are renewed on use, so staying
/// active keeps the user signed in without a new login.
const SESSION_TTL: Duration = Duration::from_secs(60 * 60 * 24 * 30);
/// "Keep me signed in" lasts a year; opting out still allows a short session.
const REMEMBER_TTL: Duration = Duration::from_secs(60 * 60 * 24 * 365);
const SHORT_TTL: Duration = Duration::from_secs(60 * 60 * 12);

#[derive(Debug, Deserialize)]
pub struct RegisterInput {
    pub email: String,
    pub username: String,
    pub password: String,
    /// Same meaning as on login: keep the new account signed in.
    #[serde(default = "default_remember")]
    pub remember: bool,
}

#[derive(Debug, Deserialize)]
pub struct LoginInput {
    pub email: String,
    pub password: String,
    /// Defaults to true so an ordinary login survives new tabs and restarts.
    #[serde(default = "default_remember")]
    pub remember: bool,
}

fn default_remember() -> bool {
    true
}

/// A signed-in account with its role and the panel permissions it grants.
#[derive(Debug, Serialize)]
pub struct User {
    pub id: i64,
    pub email: String,
    pub username: String,
    pub display_name: String,
    pub avatar_key: String,
    pub role_id: i64,
    /// Name of the role, e.g. `admin` or `user`.
    pub role: String,
    /// Effective panel permissions (see `roles.rs`).
    pub permissions: Vec<Permission>,
}

impl User {
    pub fn can(&self, permission: Permission) -> bool {
        self.permissions.contains(&permission)
    }

    pub fn can_any(&self, permissions: &[Permission]) -> bool {
        permissions.iter().any(|permission| self.can(*permission))
    }
}

/// Database shape of [`User`]; see [`select_user!`].
#[derive(Debug, FromRow)]
pub struct UserRow {
    id: i64,
    email: String,
    username: String,
    display_name: String,
    avatar_key: String,
    role_id: i64,
    role_name: String,
    role_permissions: String,
}

impl From<UserRow> for User {
    fn from(row: UserRow) -> Self {
        Self {
            permissions: roles::effective(row.role_id, &row.role_permissions),
            id: row.id,
            email: row.email,
            username: row.username,
            display_name: row.display_name,
            avatar_key: row.avatar_key,
            role_id: row.role_id,
            role: row.role_name,
        }
    }
}

/// Base query for [`UserRow`]; the argument (joins, filters, ordering) is
/// appended at compile time so the SQL stays a static string. A missing role
/// grants nothing instead of hiding the account.
macro_rules! select_user {
    ($tail:literal) => {
        concat!(
            "SELECT u.id, u.email, u.username, u.display_name, u.avatar_key, u.role_id,
                    COALESCE(r.name, '') AS role_name,
                    COALESCE(r.permissions, '[]') AS role_permissions
               FROM users u
               LEFT JOIN roles r ON r.id = u.role_id ",
            $tail
        )
    };
}

/// Load one account with its role.
pub async fn load_user(db: &Db, id: i64) -> Result<Option<User>, sqlx::Error> {
    sqlx::query_as::<_, UserRow>(select_user!("WHERE u.id = $1"))
        .bind(id)
        .fetch_optional(db)
        .await
        .map(|row| row.map(User::from))
}

/// Public view of a user, safe to show to other signed-in users (no email).
#[derive(Debug, Clone, Serialize, FromRow)]
pub struct UserSummary {
    pub id: i64,
    pub username: String,
}

#[derive(Debug, FromRow)]
struct UserRecord {
    id: i64,
    password_hash: String,
}

#[derive(Debug, Deserialize)]
pub struct UpdateProfileInput {
    pub email: Option<String>,
    pub username: Option<String>,
    pub display_name: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct ChangePasswordInput {
    pub current_password: String,
    pub new_password: String,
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

    pub fn message(&self) -> &str {
        &self.message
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

/// Failed login, deliberately identical for an unknown address and a wrong
/// password so the response cannot be used to discover registered emails.
pub fn invalid_credentials() -> ApiError {
    ApiError::new(StatusCode::UNAUTHORIZED, "Incorrect email or password.")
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

/// Verified against when an email does not exist, so a missing account costs
/// the same time as a wrong password.
static DUMMY_HASH: LazyLock<String> = LazyLock::new(|| {
    Argon2::default()
        .hash_password(b"lodestone-timing-equalizer")
        .map(|hash| hash.to_string())
        .unwrap_or_default()
});

/// Argon2 is CPU- and memory-hard; run it on the blocking pool instead of
/// stalling the async executor.
pub(crate) async fn hash_password(password: &str) -> Result<String, ApiError> {
    let password = password.to_owned();
    tokio::task::spawn_blocking(move || {
        Argon2::default()
            .hash_password(password.as_bytes())
            .map(|hash| hash.to_string())
    })
    .await
    .map_err(|_| internal("Could not hash password."))?
    .map_err(|_| internal("Could not hash password."))
}

/// Returns whether the password matches. A malformed stored hash simply does
/// not match; callers decide which error to surface.
pub(crate) async fn verify_password(password: &str, stored: &str) -> Result<bool, ApiError> {
    let password = password.to_owned();
    let stored = stored.to_owned();
    tokio::task::spawn_blocking(move || {
        PasswordHash::new(&stored).ok().is_some_and(|parsed| {
            Argon2::default()
                .verify_password(password.as_bytes(), &parsed)
                .is_ok()
        })
    })
    .await
    .map_err(|_| internal("Could not verify the password."))
}

pub(crate) fn validate_email(email: &str) -> Result<(), ApiError> {
    let valid = email.len() <= 254
        && !email.chars().any(char::is_control)
        && !email.chars().any(char::is_whitespace)
        && email.split_once('@').is_some_and(|(local, domain)| {
            !local.is_empty()
                && local.len() <= 64
                && domain.len() >= 3
                && domain.contains('.')
                && !domain.starts_with('.')
                && !domain.ends_with('.')
                && domain
                    .chars()
                    .all(|ch| ch.is_ascii_alphanumeric() || ch == '.' || ch == '-')
        });
    if !valid {
        return Err(bad_request("Enter a valid email address."));
    }
    Ok(())
}

pub(crate) fn validate_username(username: &str) -> Result<(), ApiError> {
    let length = username.chars().count();
    if !(3..=32).contains(&length)
        || !username
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || ch == '_')
    {
        return Err(bad_request(
            "Username must be 3-32 letters, numbers, or underscores.",
        ));
    }
    Ok(())
}

pub(crate) fn validate_password(password: &str) -> Result<(), ApiError> {
    let length = password.chars().count();
    if length < 8 {
        return Err(bad_request("Password must be at least 8 characters."));
    }
    if length > 128 {
        return Err(bad_request("Password can be at most 128 characters."));
    }
    Ok(())
}

fn validate_registration(email: &str, username: &str, password: &str) -> Result<(), ApiError> {
    validate_email(email)?;
    validate_username(username)?;
    validate_password(password)
}

pub(crate) fn validate_display_name(name: &str) -> Result<(), ApiError> {
    if name.chars().count() > 50 {
        return Err(bad_request("Display name can be at most 50 characters."));
    }
    if name.chars().any(char::is_control) {
        return Err(bad_request(
            "Display name cannot contain control characters.",
        ));
    }
    Ok(())
}

pub(crate) async fn start_session(
    db: &Db,
    jar: CookieJar,
    user_id: i64,
    ttl: Duration,
    secure: bool,
) -> Result<CookieJar, ApiError> {
    let token = random_token();

    // Expired rows are never valid, but clearing the user's own history keeps
    // the table from growing without bound on long-lived deployments.
    let _ = sqlx::query("DELETE FROM sessions WHERE user_id = $1 AND expires_at <= $2")
        .bind(user_id)
        .bind(now())
        .execute(db)
        .await;

    let expires = now() + ttl.as_secs() as i64;
    sqlx::query(
        "INSERT INTO sessions
            (token_hash, user_id, expires_at, max_expires_at, renewable)
         VALUES ($1, $2, $3, $4, $5)",
    )
    .bind(hash_token(&token))
    .bind(user_id)
    .bind(expires)
    .bind(expires)
    .bind(i64::from(ttl >= SESSION_TTL))
    .execute(db)
    .await
    .map_err(|_| internal("Could not create session."))?;

    let lifetime = CookieDuration::seconds(ttl.as_secs() as i64);
    let cookie = Cookie::build((SESSION_COOKIE, token))
        .http_only(true)
        .same_site(SameSite::Lax)
        .path("/")
        // Mark Secure only when the request itself is HTTPS. A production
        // build served over plain HTTP on a LAN address must still persist.
        .secure(secure)
        .max_age(lifetime)
        .expires(OffsetDateTime::now_utc() + lifetime)
        .build();

    Ok(jar.add(cookie))
}

pub async fn current_user(db: &Db, jar: &CookieJar) -> Result<User, ApiError> {
    let Some(token) = session_token(jar) else {
        return Err(unauthorized());
    };

    let token_hash = hash_token(&token);
    let user: User = sqlx::query_as::<_, UserRow>(select_user!(
        "JOIN sessions s ON s.user_id = u.id
          WHERE s.token_hash = $1 AND s.expires_at > $2"
    ))
    .bind(&token_hash)
    .bind(now())
    .fetch_optional(db)
    .await
    .map_err(|_| internal("Could not look up the session."))?
    .ok_or_else(unauthorized)?
    .into();

    // Sliding renewal only for sessions whose chosen lifetime allows it: a
    // short "do not keep me signed in" session must stay short.
    let session: Option<(i64, i64, i64)> = sqlx::query_as(
        "SELECT expires_at, renewable, max_expires_at FROM sessions WHERE token_hash = $1",
    )
    .bind(&token_hash)
    .fetch_optional(db)
    .await
    .unwrap_or(None);

    if let Some((expires_at, renewable, max_expires_at)) = session {
        let horizon = now() + 60 * 60;
        if renewable != 0 && expires_at < horizon {
            let renewed = (now() + SESSION_TTL.as_secs() as i64).min(max_expires_at);
            let _ = sqlx::query(
                "UPDATE sessions SET expires_at = $1
                  WHERE token_hash = $2 AND expires_at < $3",
            )
            .bind(renewed)
            .bind(&token_hash)
            .bind(horizon)
            .execute(db)
            .await;
        }
    }

    Ok(user)
}

/// The signed-in user, provided their role grants `permission`.
pub async fn require_permission(
    db: &Db,
    jar: &CookieJar,
    permission: Permission,
    message: &str,
) -> Result<User, ApiError> {
    let user = current_user(db, jar).await?;
    if !user.can(permission) {
        return Err(forbidden(message));
    }
    Ok(user)
}

/// The signed-in user, provided their role grants any of `permissions`.
pub async fn require_any_permission(
    db: &Db,
    jar: &CookieJar,
    permissions: &[Permission],
    message: &str,
) -> Result<User, ApiError> {
    let user = current_user(db, jar).await?;
    if !user.can_any(permissions) {
        return Err(forbidden(message));
    }
    Ok(user)
}

/// Setting that records that the panel has its first administrator.
const FIRST_ADMIN_SETTING: &str = "setup.first_admin";

/// Insert a self-registered account. The very first account gets the
/// built-in admin role, every later one the default `user` role.
///
/// "First" is decided atomically: the account is created with the `user`
/// role, then the same transaction tries to claim the `setup.first_admin`
/// row in `panel_settings` with `ON CONFLICT DO NOTHING`. Its primary key
/// lets exactly one transaction ever insert it; concurrent sign-ups wait for
/// that transaction (PostgreSQL blocks on the conflicting key, SQLite on its
/// single writer) and then insert nothing. Counting accounts instead would
/// let two simultaneous first sign-ups both see zero and both become admin.
async fn create_account(
    db: &Db,
    email: &str,
    username: &str,
    password_hash: &str,
) -> Result<i64, ApiError> {
    let failed = || internal("Could not create the account.");
    let mut tx = db.begin().await.map_err(|_| failed())?;
    let user_id = match sqlx::query_scalar::<_, i64>(
        "INSERT INTO users (email, username, display_name, password_hash, role_id)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id",
    )
    .bind(email)
    .bind(username)
    .bind(username)
    .bind(password_hash)
    .bind(roles::USER_ROLE_ID)
    .fetch_one(&mut *tx)
    .await
    {
        Ok(id) => id,
        Err(sqlx::Error::Database(error)) if error.is_unique_violation() => {
            return Err(bad_request(
                "That email address or username is already registered.",
            ));
        }
        Err(_) => return Err(failed()),
    };

    let claimed = sqlx::query(
        "INSERT INTO panel_settings (key, value, updated_at)
         VALUES ($1, $2, $3)
         ON CONFLICT (key) DO NOTHING",
    )
    .bind(FIRST_ADMIN_SETTING)
    .bind(user_id.to_string())
    .bind(now())
    .execute(&mut *tx)
    .await
    .map_err(|_| failed())?
    .rows_affected()
        == 1;
    if claimed {
        sqlx::query("UPDATE users SET role_id = $1 WHERE id = $2")
            .bind(roles::ADMIN_ROLE_ID)
            .bind(user_id)
            .execute(&mut *tx)
            .await
            .map_err(|_| failed())?;
    }
    tx.commit().await.map_err(|_| failed())?;
    Ok(user_id)
}

pub async fn register(
    State(state): State<AppState>,
    uri: Uri,
    jar: CookieJar,
    Json(input): Json<RegisterInput>,
) -> Result<(CookieJar, Json<AuthResponse>), ApiError> {
    state.register_limit.check("register")?;

    let email = input.email.trim().to_lowercase();
    let username = input.username.trim().to_string();
    validate_registration(&email, &username, &input.password)?;

    // Usernames are looked up case-insensitively (e.g. when adding sub-users),
    // so names differing only in case would be ambiguous. The column's UNIQUE
    // constraint is case-sensitive, hence the explicit check.
    let username_taken =
        sqlx::query_scalar::<_, i64>("SELECT id FROM users WHERE LOWER(username) = LOWER($1)")
            .bind(&username)
            .fetch_optional(&state.db)
            .await
            .map_err(|_| internal("Could not create the account."))?
            .is_some();
    if username_taken {
        return Err(bad_request(
            "That email address or username is already registered.",
        ));
    }

    let password_hash = hash_password(&input.password).await?;
    let user_id = create_account(&state.db, &email, &username, &password_hash).await?;

    let user = load_user(&state.db, user_id)
        .await
        .map_err(|_| internal("Could not load the new account."))?
        .ok_or_else(|| internal("Could not load the new account."))?;
    let ttl = if input.remember {
        REMEMBER_TTL
    } else {
        SHORT_TTL
    };
    let jar = start_session(&state.db, jar, user_id, ttl, secure_cookie(&uri)).await?;
    Ok((jar, Json(AuthResponse { user })))
}

pub async fn login(
    State(state): State<AppState>,
    uri: Uri,
    jar: CookieJar,
    Json(input): Json<LoginInput>,
) -> Result<(CookieJar, Json<AuthResponse>), ApiError> {
    let email = input.email.trim().to_lowercase();
    if email.is_empty() || input.password.is_empty() {
        return Err(bad_request("Email and password are required."));
    }
    let limit_key = format!("login:{email}");
    // Only failed attempts count, so signing in successfully never locks a
    // user out of their own account.
    state.login_limit.peek(&limit_key)?;

    let record: Option<UserRecord> =
        sqlx::query_as("SELECT id, password_hash FROM users WHERE email = $1")
            .bind(&email)
            .fetch_optional(&state.db)
            .await
            .map_err(|_| internal("Could not look up the account."))?;

    let Some(record) = record else {
        // Spend the same hashing time as a real account so the response does
        // not reveal whether this email is registered.
        let _ = verify_password(&input.password, &DUMMY_HASH).await;
        state.login_limit.record(&limit_key);
        return Err(invalid_credentials());
    };

    if !verify_password(&input.password, &record.password_hash).await? {
        state.login_limit.record(&limit_key);
        return Err(invalid_credentials());
    }

    let user = load_user(&state.db, record.id)
        .await
        .map_err(|_| internal("Could not look up the account."))?
        .ok_or_else(unauthorized)?;
    let ttl = if input.remember {
        REMEMBER_TTL
    } else {
        SHORT_TTL
    };
    let jar = start_session(&state.db, jar, user.id, ttl, secure_cookie(&uri)).await?;
    Ok((jar, Json(AuthResponse { user })))
}

pub async fn me(
    State(state): State<AppState>,
    jar: CookieJar,
) -> Result<Json<AuthResponse>, ApiError> {
    let user = current_user(&state.db, &jar).await?;
    Ok(Json(AuthResponse { user }))
}

/// Update the signed-in user's public profile. Only provided fields change.
pub async fn update_profile(
    State(state): State<AppState>,
    jar: CookieJar,
    Json(input): Json<UpdateProfileInput>,
) -> Result<Json<AuthResponse>, ApiError> {
    let user = current_user(&state.db, &jar).await?;

    let email = input.email.map(|value| value.trim().to_lowercase());
    let username = input.username.map(|value| value.trim().to_string());
    let display_name = input.display_name.map(|value| value.trim().to_string());

    if email.is_none() && username.is_none() && display_name.is_none() {
        return Err(bad_request("Nothing to update."));
    }
    if let Some(value) = &email {
        validate_email(value)?;
    }
    if let Some(value) = &username {
        validate_username(value)?;
    }

    let display_name = match display_name {
        Some(value) => {
            validate_display_name(&value)?;
            // A blank display name falls back to the (possibly new) username.
            Some(if value.is_empty() {
                username.clone().unwrap_or_else(|| user.username.clone())
            } else {
                value
            })
        }
        None => None,
    };

    if let Some(value) = &email {
        let taken =
            sqlx::query_scalar::<_, i64>("SELECT id FROM users WHERE email = $1 AND id <> $2")
                .bind(value)
                .bind(user.id)
                .fetch_optional(&state.db)
                .await
                .map_err(|_| internal("Could not check that email address."))?
                .is_some();
        if taken {
            return Err(conflict("That email address is already in use."));
        }
    }
    if let Some(value) = &username {
        let taken = sqlx::query_scalar::<_, i64>(
            "SELECT id FROM users WHERE LOWER(username) = LOWER($1) AND id <> $2",
        )
        .bind(value)
        .bind(user.id)
        .fetch_optional(&state.db)
        .await
        .map_err(|_| internal("Could not check that username."))?
        .is_some();
        if taken {
            return Err(conflict("That username is already taken."));
        }
    }

    sqlx::query(
        "UPDATE users
            SET email = COALESCE($1, email),
                username = COALESCE($2, username),
                display_name = COALESCE($3, display_name)
          WHERE id = $4",
    )
    .bind(email)
    .bind(username)
    .bind(display_name)
    .bind(user.id)
    .execute(&state.db)
    .await
    .map_err(|_| internal("Could not save your profile."))?;

    Ok(Json(AuthResponse {
        user: current_user(&state.db, &jar).await?,
    }))
}

/// Change the signed-in user's password after verifying the current one.
pub async fn change_password(
    State(state): State<AppState>,
    jar: CookieJar,
    Json(input): Json<ChangePasswordInput>,
) -> Result<StatusCode, ApiError> {
    let user = current_user(&state.db, &jar).await?;
    state.login_limit.check(&format!("password:{}", user.id))?;
    validate_password(&input.new_password)?;
    if input.current_password == input.new_password {
        return Err(bad_request("Choose a different password."));
    }

    let stored: String = sqlx::query_scalar("SELECT password_hash FROM users WHERE id = $1")
        .bind(user.id)
        .fetch_one(&state.db)
        .await
        .map_err(|_| internal("Could not look up your account."))?;
    if !verify_password(&input.current_password, &stored).await? {
        return Err(bad_request("Current password is incorrect."));
    }

    let hash = hash_password(&input.new_password).await?;
    sqlx::query("UPDATE users SET password_hash = $1 WHERE id = $2")
        .bind(hash)
        .bind(user.id)
        .execute(&state.db)
        .await
        .map_err(|_| internal("Could not save your new password."))?;

    // A password reset should end every other session, including ones an
    // attacker may have started with a stolen password.
    let current_hash = session_token(&jar)
        .map(|token| hash_token(&token))
        .unwrap_or_default();
    let _ = sqlx::query("DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2")
        .bind(user.id)
        .bind(current_hash)
        .execute(&state.db)
        .await;

    Ok(StatusCode::NO_CONTENT)
}

/// `DELETE /v0/auth/account` — close this account, including its services.
///
/// Self-service counterpart to `admin::delete_user`: the user decides, so all
/// servers they own are removed with their containers and volumes. The last
/// administrator is protected, and records that merely name the account are
/// handed to another user (or removed) so foreign keys stay valid.
pub async fn delete_account(
    State(state): State<AppState>,
    jar: CookieJar,
) -> Result<(CookieJar, StatusCode), ApiError> {
    let user = current_user(&state.db, &jar).await?;
    let admins: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM users WHERE role_id = $1")
        .bind(roles::ADMIN_ROLE_ID)
        .fetch_one(&state.db)
        .await
        .map_err(|_| internal("Could not check administrator accounts."))?;
    if user.role_id == roles::ADMIN_ROLE_ID && admins <= 1 {
        return Err(bad_request(
            "The last administrator cannot delete their account.",
        ));
    }

    let owned: Vec<(i64, String)> =
        sqlx::query_as("SELECT id, container_name FROM servers WHERE owner_id = $1")
            .bind(user.id)
            .fetch_all(&state.db)
            .await
            .map_err(|_| internal("Could not list your servers."))?;
    for (id, container) in owned {
        if let Err(error) = state.runtime.remove_service(&container).await {
            eprintln!("Failed to remove container for server {id}: {error}");
        }
    }

    let failed = || internal("Could not delete your account.");
    let mut tx = state.db.begin().await.map_err(|_| failed())?;
    // The owned servers are gone; other rows still reference this account in
    // non-cascading columns. Hand them to another account when one exists.
    let replacement: Option<i64> = sqlx::query_scalar(
        "SELECT id FROM users WHERE id <> $1 ORDER BY (role_id = $2) DESC, id LIMIT 1",
    )
    .bind(user.id)
    .bind(roles::ADMIN_ROLE_ID)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|_| failed())?;
    if let Some(replacement) = replacement {
        for statement in [
            "UPDATE servers SET created_by = $1 WHERE created_by = $2",
            "UPDATE server_subusers SET added_by = $1 WHERE added_by = $2",
            "UPDATE collections SET created_by = $1 WHERE created_by = $2",
        ] {
            sqlx::query(statement)
                .bind(replacement)
                .bind(user.id)
                .execute(&mut *tx)
                .await
                .map_err(|_| failed())?;
        }
    } else {
        for statement in [
            "DELETE FROM server_subusers WHERE added_by = $1",
            "DELETE FROM collections WHERE created_by = $1",
        ] {
            sqlx::query(statement)
                .bind(user.id)
                .execute(&mut *tx)
                .await
                .map_err(|_| failed())?;
        }
    }
    sqlx::query("DELETE FROM server_activity WHERE actor_id = $1")
        .bind(user.id)
        .execute(&mut *tx)
        .await
        .map_err(|_| failed())?;
    sqlx::query("DELETE FROM users WHERE id = $1")
        .bind(user.id)
        .execute(&mut *tx)
        .await
        .map_err(|_| failed())?;
    tx.commit().await.map_err(|_| failed())?;

    if !user.avatar_key.is_empty()
        && let Err(error) = state.storage.delete(&user.avatar_key).await
    {
        eprintln!("Could not delete avatar {}: {error}", user.avatar_key);
    }

    let removal = |name: &'static str| {
        Cookie::build((name, ""))
            .path("/")
            .http_only(true)
            .same_site(SameSite::Lax)
            .max_age(CookieDuration::ZERO)
            .build()
    };
    let jar = jar
        .remove(removal(SESSION_COOKIE))
        .remove(removal(LEGACY_SESSION_COOKIE));
    Ok((jar, StatusCode::NO_CONTENT))
}

pub async fn logout(State(state): State<AppState>, jar: CookieJar) -> (CookieJar, StatusCode) {
    if let Some(token) = session_token(&jar) {
        let _ = sqlx::query("DELETE FROM sessions WHERE token_hash = $1")
            .bind(hash_token(&token))
            .execute(&state.db)
            .await;
    }

    let removal = |name: &'static str| {
        Cookie::build((name, ""))
            .path("/")
            .http_only(true)
            .same_site(SameSite::Lax)
            .max_age(CookieDuration::ZERO)
            .build()
    };
    let jar = jar
        .remove(removal(SESSION_COOKIE))
        .remove(removal(LEGACY_SESSION_COOKIE));
    (jar, StatusCode::NO_CONTENT)
}

/// All registered users, used e.g. to pick a server owner. Accounts allowed to
/// view users see every account (with email and role); everyone else only
/// sees people they already share a service with, so signups cannot
/// enumerate the directory.
pub async fn list_users(
    State(state): State<AppState>,
    jar: CookieJar,
) -> Result<Json<serde_json::Value>, ApiError> {
    let user = current_user(&state.db, &jar).await?;

    if user.can(Permission::UsersView) {
        let users: Vec<User> =
            sqlx::query_as::<_, UserRow>(select_user!("ORDER BY LOWER(u.username), u.id"))
                .fetch_all(&state.db)
                .await
                .map_err(|_| internal("Could not list users."))?
                .into_iter()
                .map(User::from)
                .collect();
        return Ok(Json(json!({ "users": users })));
    }

    // Only surface people the caller already shares a service with, plus
    // themselves, so signups cannot enumerate the full user directory.
    let users = sqlx::query_as::<_, UserSummary>(
        "SELECT u.id, u.username FROM users u
          WHERE u.id = $1
             OR u.id IN (SELECT owner_id FROM servers
                          WHERE owner_id = $2 OR created_by = $3)
             OR u.id IN (SELECT created_by FROM servers
                          WHERE owner_id = $4 OR created_by = $5)
             OR u.id IN (SELECT su.user_id FROM server_subusers su
                          WHERE su.server_id IN (SELECT id FROM servers
                              WHERE owner_id = $6 OR created_by = $7))
          ORDER BY LOWER(u.username), u.id",
    )
    .bind(user.id)
    .bind(user.id)
    .bind(user.id)
    .bind(user.id)
    .bind(user.id)
    .bind(user.id)
    .bind(user.id)
    .fetch_all(&state.db)
    .await
    .map_err(|_| internal("Could not list users."))?;

    Ok(Json(json!({ "users": users })))
}
