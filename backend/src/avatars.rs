//! Profile pictures stored in the configured S3-compatible bucket.
//!
//! Uploads are proxied through the API so the browser never needs direct S3
//! credentials; the object keys live on the user/server rows.

use axum::{
    Json,
    extract::{Path, State},
    http::{StatusCode, header},
    response::{IntoResponse, Response},
};
use axum_extra::extract::{Multipart, cookie::CookieJar};
use serde_json::json;

use crate::{
    AppState,
    auth::{ApiError, AuthResponse, bad_request, current_user, internal, not_found},
    servers::server_access,
};

const MAX_AVATAR_BYTES: usize = 2 * 1024 * 1024;

#[derive(Debug)]
struct Image {
    bytes: Vec<u8>,
    extension: &'static str,
    content_type: &'static str,
}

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
        // Stream in bounded chunks instead of buffering an unbounded body.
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
            bytes: bytes.to_vec(),
            extension,
            content_type,
        });
    }
    Err(bad_request("Choose an image to upload."))
}

fn object_key(scope: &str, id: i64, extension: &str) -> String {
    format!(
        "avatars/{scope}/{id}/{}-{:016x}.{extension}",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis(),
        rand::random::<u64>()
    )
}

/// Upload or replace the signed-in user's profile picture.
pub async fn upload_me(
    State(state): State<AppState>,
    jar: CookieJar,
    multipart: Multipart,
) -> Result<Json<AuthResponse>, ApiError> {
    let user = current_user(&state.db, &jar).await?;
    state.login_limit.check(&format!("avatar:{}", user.id))?;
    let image = read_image(multipart).await?;
    let key = object_key("users", user.id, image.extension);
    state
        .storage
        .put(&key, image.bytes, image.content_type)
        .await
        .map_err(|error| internal(format!("Could not upload the picture: {error}")))?;

    let previous: Option<String> = sqlx::query_scalar("SELECT avatar_key FROM users WHERE id = $1")
        .bind(user.id)
        .fetch_optional(&state.db)
        .await
        .map_err(|_| internal("Could not look up your profile."))?;
    sqlx::query("UPDATE users SET avatar_key = $1 WHERE id = $2")
        .bind(&key)
        .bind(user.id)
        .execute(&state.db)
        .await
        .map_err(|_| internal("Could not save your profile picture."))?;
    if let Some(previous) = previous.filter(|value| !value.is_empty() && value != &key) {
        match state.storage.delete(&previous).await {
            Ok(()) => {}
            Err(error) => eprintln!("Could not delete previous avatar {previous}: {error}"),
        }
    }

    Ok(Json(AuthResponse {
        user: current_user(&state.db, &jar).await?,
    }))
}

/// Remove the signed-in user's profile picture.
pub async fn remove_me(
    State(state): State<AppState>,
    jar: CookieJar,
) -> Result<StatusCode, ApiError> {
    let user = current_user(&state.db, &jar).await?;
    clear_key(&state, true, user.id).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Upload or replace a server's profile picture. Owner/creator only.
pub async fn upload_server(
    State(state): State<AppState>,
    jar: CookieJar,
    Path(id): Path<i64>,
    multipart: Multipart,
) -> Result<Json<serde_json::Value>, ApiError> {
    let user = current_user(&state.db, &jar).await?;
    let access = server_access(&state, id, &user).await?;
    if !access.can_manage() {
        return Err(crate::auth::forbidden(
            "Only the owner can change this service's picture.",
        ));
    }
    state.login_limit.check(&format!("avatar:{}", user.id))?;
    let image = read_image(multipart).await?;
    let key = object_key("servers", id, image.extension);
    state
        .storage
        .put(&key, image.bytes, image.content_type)
        .await
        .map_err(|error| internal(format!("Could not upload the picture: {error}")))?;

    let previous: Option<String> =
        sqlx::query_scalar("SELECT avatar_key FROM servers WHERE id = $1")
            .bind(id)
            .fetch_optional(&state.db)
            .await
            .map_err(|_| internal("Could not look up the service."))?;
    sqlx::query("UPDATE servers SET avatar_key = $1 WHERE id = $2")
        .bind(&key)
        .bind(id)
        .execute(&state.db)
        .await
        .map_err(|_| internal("Could not save the service picture."))?;
    if let Some(previous) = previous.filter(|value| !value.is_empty() && value != &key) {
        match state.storage.delete(&previous).await {
            Ok(()) => {}
            Err(error) => eprintln!("Could not delete previous avatar {previous}: {error}"),
        }
    }

    Ok(Json(json!({ "avatar_key": key })))
}

/// Remove a server's profile picture. Owner/creator only.
pub async fn remove_server(
    State(state): State<AppState>,
    jar: CookieJar,
    Path(id): Path<i64>,
) -> Result<StatusCode, ApiError> {
    let user = current_user(&state.db, &jar).await?;
    let access = server_access(&state, id, &user).await?;
    if !access.can_manage() {
        return Err(crate::auth::forbidden(
            "Only the owner can change this service's picture.",
        ));
    }
    clear_key(&state, false, id).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// `true` for a user picture, `false` for a service picture.
async fn current_key(state: &AppState, is_user: bool, id: i64) -> Result<Option<String>, ApiError> {
    let key = if is_user {
        sqlx::query_scalar("SELECT avatar_key FROM users WHERE id = $1")
    } else {
        sqlx::query_scalar("SELECT avatar_key FROM servers WHERE id = $1")
    }
    .bind(id)
    .fetch_optional(&state.db)
    .await
    .map_err(|_| internal("Could not look up the current picture."))?;
    Ok(key)
}

async fn clear_key(state: &AppState, is_user: bool, id: i64) -> Result<(), ApiError> {
    let key = current_key(state, is_user, id).await?;
    let result = if is_user {
        sqlx::query("UPDATE users SET avatar_key = '' WHERE id = $1")
    } else {
        sqlx::query("UPDATE servers SET avatar_key = '' WHERE id = $1")
    }
    .bind(id)
    .execute(&state.db)
    .await;
    if result.is_err() {
        return Err(internal("Could not remove the picture."));
    }
    if let Some(key) = key.filter(|value| !value.is_empty()) {
        match state.storage.delete(&key).await {
            Ok(()) => {}
            Err(error) => eprintln!("Could not delete avatar {key}: {error}"),
        }
    }
    Ok(())
}

async fn serve(state: &AppState, is_user: bool, id: i64) -> Result<Response, ApiError> {
    let key = current_key(state, is_user, id).await?;
    let Some(key) = key.filter(|value| !value.is_empty()) else {
        return Err(not_found("No profile picture is set."));
    };
    let (bytes, content_type) = state
        .storage
        .get(&key)
        .await
        .map_err(|error| internal(format!("Could not read the picture: {error}")))?;
    Ok((
        StatusCode::OK,
        [
            (header::CONTENT_TYPE, content_type),
            (header::CACHE_CONTROL, "private, max-age=300".to_string()),
        ],
        bytes,
    )
        .into_response())
}

/// Serve a user's picture to signed-in members of the panel.
pub async fn get_user(
    State(state): State<AppState>,
    jar: CookieJar,
    Path(id): Path<i64>,
) -> Result<Response, ApiError> {
    current_user(&state.db, &jar).await?;
    serve(&state, true, id).await
}

/// Serve a service picture to users with access to that service.
pub async fn get_server(
    State(state): State<AppState>,
    jar: CookieJar,
    Path(id): Path<i64>,
) -> Result<Response, ApiError> {
    let user = current_user(&state.db, &jar).await?;
    server_access(&state, id, &user).await?;
    serve(&state, false, id).await
}
