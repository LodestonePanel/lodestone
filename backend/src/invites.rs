//! One-time invite links for administrator-provisioned accounts.
//!
//! The raw token only ever appears in the link; the database stores its
//! SHA-256 hash. Viewing an invite is anonymous, accepting it starts a session.

use axum::{
    Json,
    extract::{Path, State},
    http::Uri,
};
use axum_extra::extract::cookie::CookieJar;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use crate::{
    AppState,
    auth::{ApiError, AuthResponse, User, internal, not_found, start_session},
};

/// Invitees get a normal, renewable 30-day session when they accept.
const SESSION_TTL: Duration = Duration::from_secs(30 * 24 * 60 * 60);

#[derive(Serialize)]
struct InviteUserView {
    username: String,
    #[serde(rename = "displayName")]
    display_name: String,
    #[serde(rename = "needsAvatar")]
    needs_avatar: bool,
    role: String,
}

#[derive(Serialize)]
pub struct InviteViewResponse {
    user: InviteUserView,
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

/// Mirrors `auth::secure_cookie` so invite sessions get the same cookie flags
/// as ordinary logins.
fn secure_cookie(uri: &Uri) -> bool {
    match std::env::var("COOKIE_SECURE") {
        Ok(value) => matches!(
            value.trim().to_ascii_lowercase().as_str(),
            "1" | "true" | "yes"
        ),
        Err(_) => uri.scheme() == Some(&axum::http::uri::Scheme::HTTPS),
    }
}

/// `GET /v0/invites/{token}` — show who is being invited. Does not sign in.
pub async fn view(
    State(state): State<AppState>,
    Path(token): Path<String>,
) -> Result<Json<InviteViewResponse>, ApiError> {
    let row: Option<(String, String, String, String)> = sqlx::query_as(
        "SELECT u.username, u.display_name, u.avatar_key, u.role
           FROM invites i
           JOIN users u ON u.id = i.user_id
          WHERE i.token_hash = $1 AND i.used_at IS NULL AND i.expires_at > $2",
    )
    .bind(hash_token(&token))
    .bind(now())
    .fetch_optional(&state.db)
    .await
    .map_err(|_| internal("Could not look up that invite."))?;

    let Some((username, display_name, avatar_key, role)) = row else {
        return Err(not_found("This invite is invalid or has expired."));
    };

    Ok(Json(InviteViewResponse {
        user: InviteUserView {
            username,
            display_name,
            needs_avatar: avatar_key.trim().is_empty(),
            role,
        },
    }))
}

/// `POST /v0/invites/{token}/accept` — claim the invite and start a session.
/// No body is required; the invitee chooses their own password later.
pub async fn accept(
    State(state): State<AppState>,
    uri: Uri,
    jar: CookieJar,
    Path(token): Path<String>,
) -> Result<(CookieJar, Json<AuthResponse>), ApiError> {
    let token_hash = hash_token(&token);
    let timestamp = now();

    let row: Option<(i64,)> = sqlx::query_as(
        "SELECT user_id FROM invites
          WHERE token_hash = $1 AND used_at IS NULL AND expires_at > $2",
    )
    .bind(&token_hash)
    .bind(timestamp)
    .fetch_optional(&state.db)
    .await
    .map_err(|_| internal("Could not look up that invite."))?;
    let Some((user_id,)) = row else {
        return Err(not_found("This invite is invalid or has expired."));
    };

    // Conditional update makes claiming the invite atomic: concurrent
    // requests race on this statement and exactly one of them succeeds.
    let result = sqlx::query(
        "UPDATE invites SET used_at = $1
          WHERE token_hash = $2 AND used_at IS NULL AND expires_at > $3",
    )
    .bind(timestamp)
    .bind(&token_hash)
    .bind(timestamp)
    .execute(&state.db)
    .await
    .map_err(|_| internal("Could not claim that invite."))?;
    if result.rows_affected() != 1 {
        return Err(not_found("This invite has already been used."));
    }

    let user = sqlx::query_as::<_, User>(
        "SELECT id, email, username, display_name, avatar_key, role FROM users WHERE id = $1",
    )
    .bind(user_id)
    .fetch_optional(&state.db)
    .await
    .map_err(|_| internal("Could not look up the invited account."))?
    .ok_or_else(|| not_found("The invited account no longer exists."))?;

    let jar = start_session(&state.db, jar, user.id, SESSION_TTL, secure_cookie(&uri)).await?;
    Ok((jar, Json(AuthResponse { user })))
}
