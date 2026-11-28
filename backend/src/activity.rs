//! Best-effort audit log for actions on a server, shown in the UI's Activity tab.

use axum::{Json, extract::Path, extract::State};
use axum_extra::extract::cookie::CookieJar;
use serde::Serialize;
use sqlx::{FromRow, SqlitePool};

use crate::{
    AppState,
    auth::{ApiError, current_user, internal},
    servers::server_access,
};

/// Add one event. Logging must never break the action being logged.
pub(crate) async fn record(
    db: &SqlitePool,
    server_id: i64,
    actor_id: i64,
    kind: &str,
    detail: Option<&str>,
) {
    let _ = sqlx::query(
        "INSERT INTO server_activity (server_id, actor_id, kind, detail)
         VALUES (?, ?, ?, ?)",
    )
    .bind(server_id)
    .bind(actor_id)
    .bind(kind)
    .bind(detail)
    .execute(db)
    .await;
}

#[derive(FromRow)]
struct ActivityRow {
    id: i64,
    kind: String,
    detail: Option<String>,
    created_at: i64,
    actor_id: i64,
    actor_username: String,
    actor_display_name: String,
}

#[derive(Serialize)]
struct Actor {
    id: i64,
    username: String,
    display_name: String,
}

#[derive(Serialize)]
struct Event {
    id: i64,
    kind: String,
    detail: Option<String>,
    created_at: i64,
    actor: Actor,
}

#[derive(Serialize)]
pub struct ActivityResponse {
    events: Vec<Event>,
}

/// Recent events for a server the caller can access, newest first.
pub async fn list(
    State(state): State<AppState>,
    jar: CookieJar,
    Path(id): Path<i64>,
) -> Result<Json<ActivityResponse>, ApiError> {
    let user = current_user(&state.db, &jar).await?;
    server_access(&state, id, &user).await?;

    let rows = sqlx::query_as::<_, ActivityRow>(
        "SELECT a.id, a.kind, a.detail, a.created_at,
                u.id AS actor_id, u.username AS actor_username,
                u.display_name AS actor_display_name
           FROM server_activity a
           JOIN users u ON u.id = a.actor_id
          WHERE a.server_id = ?
          ORDER BY a.created_at DESC, a.id DESC
          LIMIT 100",
    )
    .bind(id)
    .fetch_all(&state.db)
    .await
    .map_err(|_| internal("Could not load activity."))?;

    Ok(Json(ActivityResponse {
        events: rows
            .into_iter()
            .map(|row| Event {
                id: row.id,
                kind: row.kind,
                detail: row.detail,
                created_at: row.created_at,
                actor: Actor {
                    id: row.actor_id,
                    username: row.actor_username,
                    display_name: row.actor_display_name,
                },
            })
            .collect(),
    }))
}
