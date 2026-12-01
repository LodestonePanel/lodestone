//! Administrator-only account provisioning.
//!
//! An admin can create an account before the invitee ever signs up. The new
//! user gets a random password (which they will replace later) and a single
//! invite link that signs them straight into their account.

use argon2::{Argon2, password_hash::PasswordHasher};
use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
};
use axum_extra::extract::{Multipart, cookie::CookieJar};
use serde::{Deserialize, Serialize};
use serde_json::json;
use sha2::{Digest, Sha256};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use crate::{
    AppState, audit,
    auth::{
        ApiError, User, bad_request, conflict, internal, load_user, not_found, require_permission,
        validate_email,
    },
    roles::{self, Permission, ensure_covers},
};

/// Invite links stay valid for a week.
const INVITE_TTL: Duration = Duration::from_secs(7 * 24 * 60 * 60);
const MAX_AVATAR_BYTES: usize = 2 * 1024 * 1024;

#[derive(Debug, Deserialize)]
pub struct CreateUserInput {
    pub username: String,
    #[serde(rename = "displayName")]
    pub display_name: String,
    #[serde(default)]
    pub email: Option<String>,
    /// Role id; `role` (a name such as `user`) is accepted for older clients.
    #[serde(rename = "roleId", default)]
    pub role_id: Option<i64>,
    #[serde(default)]
    pub role: Option<String>,
    #[serde(rename = "avatarKey", default)]
    pub avatar_key: Option<String>,
}

#[derive(Serialize)]
pub struct CreateUserResponse {
    pub user: User,
    #[serde(rename = "inviteUrl")]
    pub invite_url: String,
    #[serde(rename = "expiresAt")]
    pub expires_at: i64,
}

fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs() as i64
}

/// Tokens and temporary passwords are stored hashed; this mirrors
/// `auth::hash_token` without widening its visibility.
fn hash_token(token: &str) -> String {
    Sha256::digest(token.as_bytes())
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

/// 32 random bytes encoded as 64 lowercase hex characters.
fn random_hex() -> String {
    format!(
        "{:032x}{:032x}",
        rand::random::<u128>(),
        rand::random::<u128>()
    )
}

fn validate_username(username: &str) -> Result<(), ApiError> {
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

fn validate_display_name(name: &str) -> Result<(), ApiError> {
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

fn hash_password(password: &str) -> Result<String, ApiError> {
    Argon2::default()
        .hash_password(password.as_bytes())
        .map(|hash| hash.to_string())
        .map_err(|_| internal("Could not set a temporary password."))
}

/// Either a role id or, for older clients, a role name such as `admin`.
#[derive(Debug, Deserialize)]
pub struct UpdateRoleInput {
    #[serde(rename = "roleId", default)]
    pub role_id: Option<i64>,
    #[serde(default)]
    pub role: Option<String>,
}

async fn find_user(state: &AppState, id: i64) -> Result<User, ApiError> {
    load_user(&state.db, id)
        .await
        .map_err(|_| internal("Could not look up that user."))?
        .ok_or_else(|| not_found("That user does not exist."))
}

/// `PATCH /v0/admin/users/{id}/role` — move an account to another role.
///
/// Invariants: nobody can change their own role, nobody can assign or take
/// away a role with permissions they do not hold, and the last member of the
/// built-in admin role keeps it. Losing any permission revokes all of the
/// account's sessions. Every change is written to the admin audit log.
pub async fn update_user_role(
    State(state): State<AppState>,
    jar: CookieJar,
    Path(id): Path<i64>,
    Json(input): Json<UpdateRoleInput>,
) -> Result<Json<User>, ApiError> {
    let caller = require_permission(
        &state.db,
        &jar,
        Permission::UsersAssignRoles,
        "You are not allowed to change roles.",
    )
    .await?;
    if caller.id == id {
        return Err(bad_request("You cannot change your own role."));
    }
    let role = roles::resolve_role(&state.db, input.role_id, input.role.as_deref()).await?;
    let granted = role.effective();
    ensure_covers(
        &caller,
        &granted,
        "You can only assign roles whose permissions you hold yourself.",
    )?;

    let target = find_user(&state, id).await?;
    if target.role_id == role.id {
        return Ok(Json(target));
    }
    ensure_covers(
        &caller,
        &target.permissions,
        "You cannot change the role of an account with permissions you do not hold.",
    )?;

    let loses_permissions = !roles::covers(&granted, &target.permissions);
    let failed = || internal("Could not change the role.");
    let mut tx = state.db.begin().await.map_err(|_| failed())?;
    roles::lock_admins(&mut tx).await.map_err(|_| failed())?;
    // The admin count is checked in the same statement as the update; with
    // the administrators locked above, two concurrent demotions cannot remove
    // the last administrator.
    let updated = sqlx::query(
        "UPDATE users SET role_id = $1
          WHERE id = $2
            AND ($3 = $4 OR role_id <> $5
                 OR (SELECT COUNT(*) FROM users WHERE role_id = $6) > 1)",
    )
    .bind(role.id)
    .bind(id)
    .bind(role.id)
    .bind(roles::ADMIN_ROLE_ID)
    .bind(roles::ADMIN_ROLE_ID)
    .bind(roles::ADMIN_ROLE_ID)
    .execute(&mut *tx)
    .await
    .map_err(|_| failed())?;
    if updated.rows_affected() == 0 {
        return Err(bad_request("Cannot demote the last administrator."));
    }
    // Losing a permission ends every session the account holds, so no open
    // tab keeps showing controls it may no longer use.
    if loses_permissions {
        sqlx::query("DELETE FROM sessions WHERE user_id = $1")
            .bind(id)
            .execute(&mut *tx)
            .await
            .map_err(|_| failed())?;
    }
    tx.commit().await.map_err(|_| failed())?;

    audit::record(
        &state.db,
        &caller,
        "user_role_changed",
        &format!("user:{id}"),
        Some(&format!(
            "{}: {} -> {}",
            target.username, target.role, role.name
        )),
    )
    .await;

    Ok(Json(find_user(&state, id).await?))
}

/// `DELETE /v0/admin/users/{id}` — remove an account.
///
/// Invariants: nobody can delete their own account or an account with
/// permissions they do not hold, and the last administrator can never be
/// deleted. An account that owns servers cannot be
/// deleted until those servers are reassigned (via `PATCH /v0/servers/{id}`),
/// so a mistaken deletion can never destroy a world. Records that merely name
/// the account as creator (servers it created for others, sub-users it added,
/// collections) are handed over to the deleting administrator.
pub async fn delete_user(
    State(state): State<AppState>,
    jar: CookieJar,
    Path(id): Path<i64>,
) -> Result<StatusCode, ApiError> {
    let caller = require_permission(
        &state.db,
        &jar,
        Permission::UsersDelete,
        "You are not allowed to delete users.",
    )
    .await?;
    if caller.id == id {
        return Err(bad_request("You cannot delete your own account."));
    }
    let target = find_user(&state, id).await?;
    ensure_covers(
        &caller,
        &target.permissions,
        "You cannot delete an account with permissions you do not hold.",
    )?;

    let owned_servers: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM servers WHERE owner_id = $1")
        .bind(id)
        .fetch_one(&state.db)
        .await
        .map_err(|_| internal("Could not check that user's servers."))?;
    if owned_servers > 0 {
        return Err(bad_request(
            "Reassign or delete this user's servers before deleting their account.",
        ));
    }

    let failed = || internal("Could not delete the user.");
    let mut tx = state.db.begin().await.map_err(|_| failed())?;
    // `servers.created_by` cascades on delete, which would destroy servers
    // this account created for other people; keep them with the caller.
    for statement in [
        "UPDATE servers SET created_by = $1 WHERE created_by = $2",
        "UPDATE server_subusers SET added_by = $1 WHERE added_by = $2",
        "UPDATE collections SET created_by = $1 WHERE created_by = $2",
    ] {
        sqlx::query(statement)
            .bind(caller.id)
            .bind(id)
            .execute(&mut *tx)
            .await
            .map_err(|_| failed())?;
    }
    // Per-server activity rows reference the actor without a cascade. The
    // deletion itself is recorded in the admin audit log below.
    sqlx::query("DELETE FROM server_activity WHERE actor_id = $1")
        .bind(id)
        .execute(&mut *tx)
        .await
        .map_err(|_| failed())?;
    roles::lock_admins(&mut tx).await.map_err(|_| failed())?;
    let deleted = sqlx::query(
        "DELETE FROM users
          WHERE id = $1
            AND (role_id <> $2 OR (SELECT COUNT(*) FROM users WHERE role_id = $3) > 1)",
    )
    .bind(id)
    .bind(roles::ADMIN_ROLE_ID)
    .bind(roles::ADMIN_ROLE_ID)
    .execute(&mut *tx)
    .await
    .map_err(|_| failed())?;
    if deleted.rows_affected() == 0 {
        return Err(bad_request("Cannot delete the last administrator."));
    }
    tx.commit().await.map_err(|_| failed())?;

    audit::record(
        &state.db,
        &caller,
        "user_deleted",
        &format!("user:{id}"),
        Some(&format!("{} ({})", target.username, target.role)),
    )
    .await;

    Ok(StatusCode::NO_CONTENT)
}

/// `POST /v0/admin/users` — create a user and hand back a one-time invite URL.
pub async fn create_user(
    State(state): State<AppState>,
    jar: CookieJar,
    Json(input): Json<CreateUserInput>,
) -> Result<(StatusCode, Json<CreateUserResponse>), ApiError> {
    let caller = require_permission(
        &state.db,
        &jar,
        Permission::UsersInvite,
        "You are not allowed to create users.",
    )
    .await?;

    let username = input.username.trim().to_string();
    validate_username(&username)?;
    let display_name = input.display_name.trim().to_string();
    validate_display_name(&display_name)?;
    let display_name = if display_name.is_empty() {
        username.clone()
    } else {
        display_name
    };

    let role = if input.role_id.is_none() && input.role.is_none() {
        roles::resolve_role(&state.db, Some(roles::USER_ROLE_ID), None).await?
    } else {
        roles::resolve_role(&state.db, input.role_id, input.role.as_deref()).await?
    };
    ensure_covers(
        &caller,
        &role.effective(),
        "You can only assign roles whose permissions you hold yourself.",
    )?;

    let email = match input.email {
        Some(value) => {
            let value = value.trim().to_lowercase();
            if value.is_empty() {
                format!("{username}@invited.local")
            } else {
                validate_email(&value)?;
                value
            }
        }
        None => format!("{username}@invited.local"),
    };
    let avatar_key = input.avatar_key.unwrap_or_default();

    let password_hash = hash_password(&random_hex())?;
    let token = random_hex();
    let token_hash = hash_token(&token);
    let expires_at = now() + INVITE_TTL.as_secs() as i64;

    // Create the user and its invite together so an account can never exist
    // without a way for its owner to claim it.
    let mut tx = state
        .db
        .begin()
        .await
        .map_err(|_| internal("Could not create the user."))?;

    let username_taken =
        sqlx::query_scalar::<_, i64>("SELECT id FROM users WHERE LOWER(username) = LOWER($1)")
            .bind(&username)
            .fetch_optional(&mut *tx)
            .await
            .map_err(|_| internal("Could not check that username."))?
            .is_some();
    if username_taken {
        return Err(conflict("That username is already taken."));
    }

    let email_taken = sqlx::query_scalar::<_, i64>("SELECT id FROM users WHERE email = $1")
        .bind(&email)
        .fetch_optional(&mut *tx)
        .await
        .map_err(|_| internal("Could not check that email address."))?
        .is_some();
    if email_taken {
        return Err(conflict("That email address is already in use."));
    }

    let user_id = match sqlx::query_scalar::<_, i64>(
        "INSERT INTO users
            (email, username, display_name, password_hash, role_id, avatar_key)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id",
    )
    .bind(&email)
    .bind(&username)
    .bind(&display_name)
    .bind(&password_hash)
    .bind(role.id)
    .bind(&avatar_key)
    .fetch_one(&mut *tx)
    .await
    {
        Ok(id) => id,
        Err(sqlx::Error::Database(error)) if error.is_unique_violation() => {
            return Err(conflict(
                "That email address or username is already in use.",
            ));
        }
        Err(_) => return Err(internal("Could not create the user.")),
    };

    sqlx::query("INSERT INTO invites (token_hash, user_id, expires_at) VALUES ($1, $2, $3)")
        .bind(&token_hash)
        .bind(user_id)
        .bind(expires_at)
        .execute(&mut *tx)
        .await
        .map_err(|_| internal("Could not create the invite."))?;

    tx.commit()
        .await
        .map_err(|_| internal("Could not create the user."))?;

    audit::record(
        &state.db,
        &caller,
        "user_invited",
        &format!("user:{user_id}"),
        Some(&format!("{username} ({})", role.name)),
    )
    .await;

    let user = find_user(&state, user_id).await?;
    Ok((
        StatusCode::CREATED,
        Json(CreateUserResponse {
            user,
            invite_url: format!("/invite/{token}"),
            expires_at,
        }),
    ))
}

#[derive(Debug)]
struct Image {
    bytes: Vec<u8>,
    extension: &'static str,
    content_type: &'static str,
}

/// Same accepted formats as the regular avatar endpoints.
fn image_type(bytes: &[u8]) -> Option<(&'static str, &'static str)> {
    if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        Some(("png", "image/png"))
    } else if bytes.starts_with(b"\xff\xd8\xff") {
        Some(("jpg", "image/jpeg"))
    } else if bytes.len() >= 12 && bytes.starts_with(b"RIFF") && &bytes[8..12] == b"WEBP" {
        Some(("webp", "image/webp"))
    } else if bytes.starts_with(b"GIF8") {
        Some(("gif", "image/gif"))
    } else if bytes.len() >= 12
        && &bytes[4..8] == b"ftyp"
        && matches!(&bytes[8..12], b"avif" | b"avis")
    {
        Some(("avif", "image/avif"))
    } else {
        None
    }
}

async fn read_image(mut multipart: Multipart) -> Result<Image, ApiError> {
    while let Some(mut field) = multipart
        .next_field()
        .await
        .map_err(|_| bad_request("Could not read the uploaded image."))?
    {
        if field.name() != Some("file") {
            continue;
        }
        let mut bytes = Vec::new();
        while let Some(chunk) = field
            .chunk()
            .await
            .map_err(|_| bad_request("Could not read the uploaded image."))?
        {
            bytes.extend_from_slice(&chunk);
            if bytes.len() > MAX_AVATAR_BYTES {
                return Err(bad_request("Choose an image smaller than 2 MiB."));
            }
        }
        if bytes.is_empty() {
            return Err(bad_request("Choose an image to upload."));
        }
        let Some((extension, content_type)) = image_type(&bytes) else {
            return Err(bad_request("Use an AVIF, WebP, PNG, JPEG, or GIF image."));
        };
        return Ok(Image {
            bytes,
            extension,
            content_type,
        });
    }
    Err(bad_request("Choose an image to upload."))
}

fn object_key(id: i64, extension: &str) -> String {
    format!(
        "avatars/users/{id}/{}-{:016x}.{extension}",
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis(),
        rand::random::<u64>()
    )
}

/// `POST /v0/admin/users/{id}/avatar` — set a provisioned user's picture.
pub async fn upload_user_avatar(
    State(state): State<AppState>,
    jar: CookieJar,
    Path(id): Path<i64>,
    multipart: Multipart,
) -> Result<Json<serde_json::Value>, ApiError> {
    require_permission(
        &state.db,
        &jar,
        Permission::UsersInvite,
        "You are not allowed to set another user's picture.",
    )
    .await?;

    let previous: Option<String> = sqlx::query_scalar("SELECT avatar_key FROM users WHERE id = $1")
        .bind(id)
        .fetch_optional(&state.db)
        .await
        .map_err(|_| internal("Could not look up that user."))?
        .ok_or_else(|| not_found("That user does not exist."))?;

    let image = read_image(multipart).await?;
    let key = object_key(id, image.extension);
    state
        .storage
        .put(&key, image.bytes, image.content_type)
        .await
        .map_err(|error| internal(format!("Could not upload the picture: {error}")))?;

    sqlx::query("UPDATE users SET avatar_key = $1 WHERE id = $2")
        .bind(&key)
        .bind(id)
        .execute(&state.db)
        .await
        .map_err(|_| internal("Could not save the user's picture."))?;
    if let Some(previous) = previous.filter(|value| !value.is_empty() && value != &key) {
        match state.storage.delete(&previous).await {
            Ok(()) => {}
            Err(error) => eprintln!("Could not delete previous avatar {previous}: {error}"),
        }
    }

    Ok(Json(json!({ "avatarKey": key })))
}
