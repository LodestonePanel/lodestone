//! Sub-users: grant other accounts access to a server with an Admin or Viewer
//! role. The owner is listed separately and always has the Owner role.

use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
};
use axum_extra::extract::cookie::CookieJar;
use serde::{Deserialize, Serialize};
use sqlx::FromRow;

use crate::{
    AppState,
    auth::{ApiError, bad_request, conflict, current_user, internal},
    roles::Role,
    servers::{require_manage, server_access},
};

#[derive(Debug, Serialize)]
#[serde(rename_all = "lowercase")]
enum DisplayRole {
    Owner,
    Admin,
    Viewer,
}

#[derive(Debug, Serialize, FromRow)]
pub struct SubUser {
    id: i64,
    username: String,
    role: DisplayRole,
}

#[derive(Serialize)]
pub struct SubUsersResponse {
    subusers: Vec<SubUser>,
}

#[derive(FromRow)]
struct SubUserRow {
    id: i64,
    username: String,
    role: String,
}

#[derive(Debug, Deserialize)]
pub struct AddSubUserInput {
    username: String,
    role: String,
}

impl DisplayRole {
    fn from_stored(role: &str) -> Self {
        match role.parse::<Role>() {
            Ok(Role::Admin) => Self::Admin,
            Ok(Role::Viewer) => Self::Viewer,
            // The database constraint only allows admin and viewer.
            Err(()) => Self::Viewer,
        }
    }
}

/// Everyone who can access a server: the owner first, then sub-users.
pub async fn list(
    State(state): State<AppState>,
    jar: CookieJar,
    Path(id): Path<i64>,
) -> Result<Json<SubUsersResponse>, ApiError> {
    let user = current_user(&state.db, &jar).await?;
    let access = server_access(&state, id, &user).await?;

    let mut subusers = vec![SubUser {
        id: access.row.owner().id,
        username: access.row.owner().username,
        role: DisplayRole::Owner,
    }];

    let rows = sqlx::query_as::<_, SubUserRow>(
        "SELECT u.id, u.username, su.role
           FROM server_subusers su
           JOIN users u ON u.id = su.user_id
          WHERE su.server_id = ?
          ORDER BY u.username COLLATE NOCASE",
    )
    .bind(id)
    .fetch_all(&state.db)
    .await
    .map_err(|_| internal("Could not list sub-users."))?;

    subusers.extend(rows.into_iter().map(|row| SubUser {
        id: row.id,
        username: row.username,
        role: DisplayRole::from_stored(&row.role),
    }));

    Ok(Json(SubUsersResponse { subusers }))
}

/// Add a sub-user by username. Only the owner (or creator) may do this.
pub async fn add(
    State(state): State<AppState>,
    jar: CookieJar,
    Path(id): Path<i64>,
    Json(input): Json<AddSubUserInput>,
) -> Result<(StatusCode, Json<SubUser>), ApiError> {
    let user = current_user(&state.db, &jar).await?;
    let access = server_access(&state, id, &user).await?;
    require_manage(&access)?;

    let role = input
        .role
        .parse::<Role>()
        .map_err(|_| bad_request("Choose Admin or Viewer."))?;
    let username = input.username.trim();
    if username.is_empty() || username.chars().count() > 32 {
        return Err(bad_request("Enter a username of at most 32 characters."));
    }
    if username.eq_ignore_ascii_case(&access.row.owner().username) {
        return Err(conflict("The owner already has access."));
    }
    if username.eq_ignore_ascii_case(&user.username) {
        return Err(conflict("You already have access to this server."));
    }

    let target: Option<(i64, String)> =
        sqlx::query_as("SELECT id, username FROM users WHERE username = ? COLLATE NOCASE")
            .bind(username)
            .fetch_optional(&state.db)
            .await
            .map_err(|_| internal("Could not look up that user."))?;
    let Some((target_id, target_username)) = target else {
        return Err(bad_request("No user has that username."));
    };

    match sqlx::query(
        "INSERT INTO server_subusers (server_id, user_id, role, added_by) VALUES (?, ?, ?, ?)",
    )
    .bind(id)
    .bind(target_id)
    .bind(role.as_str())
    .bind(user.id)
    .execute(&state.db)
    .await
    {
        Ok(_) => {}
        Err(sqlx::Error::Database(error)) if error.is_unique_violation() => {
            return Err(conflict("That user is already a sub-user."));
        }
        Err(_) => return Err(internal("Could not add the sub-user.")),
    }

    let detail = format!("{} ({})", target_username, role);
    crate::activity::record(&state.db, id, user.id, "subuser_added", Some(&detail)).await;

    let role = match role {
        Role::Admin => DisplayRole::Admin,
        Role::Viewer => DisplayRole::Viewer,
    };
    Ok((
        StatusCode::CREATED,
        Json(SubUser {
            id: target_id,
            username: target_username,
            role,
        }),
    ))
}
