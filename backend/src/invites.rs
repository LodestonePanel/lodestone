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
use serde::{Deserialize, Serialize};
use std::time::Duration;

use crate::{
    AppState,
    auth::{
        ApiError, AuthResponse, hash_password, internal, load_user, not_found, start_session,
        validate_password,
    },
    util::{hash_token, now, secure_cookie},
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

#[derive(Deserialize)]
pub struct AcceptInviteInput {
    pub password: String,
}

/// `GET /v0/invites/{token}` — show who is being invited. Does not sign in.
pub async fn view(
    State(state): State<AppState>,
    Path(token): Path<String>,
) -> Result<Json<InviteViewResponse>, ApiError> {
    let row: Option<(String, String, String, String)> = sqlx::query_as(
        "SELECT u.username, u.display_name, u.avatar_key, COALESCE(r.name, '')
           FROM invites i
           JOIN users u ON u.id = i.user_id
           LEFT JOIN roles r ON r.id = u.role_id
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

/// `POST /v0/invites/{token}/accept` — choose a password, claim the invite and
/// start a session.
///
/// The password is required here because an administrator-provisioned account
/// starts with a random one nobody knows; without this step the invitee could
/// use the link once but never sign in again after that session ends.
pub async fn accept(
    State(state): State<AppState>,
    uri: Uri,
    jar: CookieJar,
    Path(token): Path<String>,
    Json(input): Json<AcceptInviteInput>,
) -> Result<(CookieJar, Json<AuthResponse>), ApiError> {
    validate_password(&input.password)?;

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

    let password_hash = hash_password(&input.password).await?;

    // Claiming the invite and setting the password commit together, so a
    // failed write never burns the link.
    let mut tx = state
        .db
        .begin()
        .await
        .map_err(|_| internal("Could not claim that invite."))?;
    // Conditional update makes claiming the invite atomic: concurrent
    // requests race on this statement and exactly one of them succeeds.
    let result = sqlx::query(
        "UPDATE invites SET used_at = $1
          WHERE token_hash = $2 AND used_at IS NULL AND expires_at > $3",
    )
    .bind(timestamp)
    .bind(&token_hash)
    .bind(timestamp)
    .execute(&mut *tx)
    .await
    .map_err(|_| internal("Could not claim that invite."))?;
    if result.rows_affected() != 1 {
        return Err(not_found("This invite has already been used."));
    }

    sqlx::query("UPDATE users SET password_hash = $1 WHERE id = $2")
        .bind(&password_hash)
        .bind(user_id)
        .execute(&mut *tx)
        .await
        .map_err(|_| internal("Could not save your password."))?;
    tx.commit()
        .await
        .map_err(|_| internal("Could not claim that invite."))?;

    let user = load_user(&state.db, user_id)
        .await
        .map_err(|_| internal("Could not look up the invited account."))?
        .ok_or_else(|| not_found("The invited account no longer exists."))?;

    let jar = start_session(&state.db, jar, user.id, SESSION_TTL, secure_cookie(&uri)).await?;
    Ok((jar, Json(AuthResponse { user })))
}
