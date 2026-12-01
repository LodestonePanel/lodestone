//! Sub-users: grant other accounts specific permissions on a server. The owner
//! is listed separately and always has full access.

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
    auth::{ApiError, bad_request, conflict, current_user, internal, not_found},
    permissions::{self, Permission},
    servers::{require_manage, server_access},
};

#[derive(Debug, Serialize)]
pub struct SubUser {
    id: i64,
    username: String,
    owner: bool,
    permissions: Vec<Permission>,
}

#[derive(Serialize)]
pub struct SubUsersResponse {
    subusers: Vec<SubUser>,
}

#[derive(FromRow)]
struct SubUserRow {
    id: i64,
    username: String,
    permissions: String,
}

#[derive(Debug, Deserialize)]
pub struct AddSubUserInput {
    username: String,
    permissions: Vec<String>,
}

#[derive(Debug, Deserialize)]
pub struct PermissionsInput {
    permissions: Vec<String>,
}

fn parse_permissions(values: &[String]) -> Result<Vec<Permission>, ApiError> {
    let permissions = permissions::parse_list(values)
        .map_err(|_| bad_request("One or more permissions are unknown."))?;
    if permissions.is_empty() {
        return Err(bad_request("Choose at least one permission."));
    }
    Ok(permissions)
}

fn describe(permissions: &[Permission]) -> String {
    permissions
        .iter()
        .map(|permission| permission.as_str())
        .collect::<Vec<_>>()
        .join(", ")
}

/// Everyone who can access a server: the owner first, then sub-users.
pub async fn list(
    State(state): State<AppState>,
    jar: CookieJar,
    Path(id): Path<i64>,
) -> Result<Json<SubUsersResponse>, ApiError> {
    let user = current_user(&state.db, &jar).await?;
    let access = server_access(&state, id, &user).await?;

    let owner = access.row.owner();
    let mut subusers = vec![SubUser {
        id: owner.id,
        username: owner.username,
        owner: true,
        permissions: permissions::ALL.to_vec(),
    }];

    let rows = sqlx::query_as::<_, SubUserRow>(
        "SELECT u.id, u.username, su.permissions
           FROM server_subusers su
           JOIN users u ON u.id = su.user_id
          WHERE su.server_id = $1
          ORDER BY LOWER(u.username), u.id",
    )
    .bind(id)
    .fetch_all(&state.db)
    .await
    .map_err(|_| internal("Could not list sub-users."))?;

    subusers.extend(rows.into_iter().map(|row| SubUser {
        id: row.id,
        username: row.username,
        owner: false,
        permissions: permissions::decode(&row.permissions),
    }));

    Ok(Json(SubUsersResponse { subusers }))
}

/// Add a sub-user by username with explicit permissions. Owner-only.
pub async fn add(
    State(state): State<AppState>,
    jar: CookieJar,
    Path(id): Path<i64>,
    Json(input): Json<AddSubUserInput>,
) -> Result<(StatusCode, Json<SubUser>), ApiError> {
    let user = current_user(&state.db, &jar).await?;
    let access = server_access(&state, id, &user).await?;
    require_manage(&access)?;

    let granted = parse_permissions(&input.permissions)?;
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
        sqlx::query_as("SELECT id, username FROM users WHERE LOWER(username) = LOWER($1)")
            .bind(username)
            .fetch_optional(&state.db)
            .await
            .map_err(|_| internal("Could not look up that user."))?;
    let Some((target_id, target_username)) = target else {
        return Err(bad_request("No user has that username."));
    };

    match sqlx::query(
        "INSERT INTO server_subusers (server_id, user_id, permissions, added_by)
         VALUES ($1, $2, $3, $4)",
    )
    .bind(id)
    .bind(target_id)
    .bind(permissions::encode(&granted))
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

    let detail = format!("{} ({})", target_username, describe(&granted));
    crate::activity::record(&state.db, id, user.id, "subuser_added", Some(&detail)).await;

    Ok((
        StatusCode::CREATED,
        Json(SubUser {
            id: target_id,
            username: target_username,
            owner: false,
            permissions: granted,
        }),
    ))
}

/// Change a sub-user's permissions. Owner-only.
pub async fn update(
    State(state): State<AppState>,
    jar: CookieJar,
    Path((id, user_id)): Path<(i64, i64)>,
    Json(input): Json<PermissionsInput>,
) -> Result<Json<SubUser>, ApiError> {
    let user = current_user(&state.db, &jar).await?;
    let access = server_access(&state, id, &user).await?;
    require_manage(&access)?;

    let granted = parse_permissions(&input.permissions)?;
    if user_id == access.row.owner().id {
        return Err(conflict("The owner always has full access."));
    }

    let result = sqlx::query(
        "UPDATE server_subusers SET permissions = $1 WHERE server_id = $2 AND user_id = $3",
    )
    .bind(permissions::encode(&granted))
    .bind(id)
    .bind(user_id)
    .execute(&state.db)
    .await
    .map_err(|_| internal("Could not update permissions."))?;
    if result.rows_affected() == 0 {
        return Err(not_found("That sub-user does not exist."));
    }

    let username: String = sqlx::query_scalar("SELECT username FROM users WHERE id = $1")
        .bind(user_id)
        .fetch_one(&state.db)
        .await
        .map_err(|_| internal("Could not look up that user."))?;

    let detail = format!("{} ({})", username, describe(&granted));
    crate::activity::record(&state.db, id, user.id, "subuser_updated", Some(&detail)).await;

    Ok(Json(SubUser {
        id: user_id,
        username,
        owner: false,
        permissions: granted,
    }))
}

/// Revoke a sub-user's access. Owner-only.
pub async fn remove(
    State(state): State<AppState>,
    jar: CookieJar,
    Path((id, user_id)): Path<(i64, i64)>,
) -> Result<StatusCode, ApiError> {
    let user = current_user(&state.db, &jar).await?;
    let access = server_access(&state, id, &user).await?;
    require_manage(&access)?;

    if user_id == access.row.owner().id {
        return Err(conflict("The owner cannot be removed."));
    }

    let username: Option<String> = sqlx::query_scalar("SELECT username FROM users WHERE id = $1")
        .bind(user_id)
        .fetch_optional(&state.db)
        .await
        .map_err(|_| internal("Could not look up that user."))?;

    let result = sqlx::query("DELETE FROM server_subusers WHERE server_id = $1 AND user_id = $2")
        .bind(id)
        .bind(user_id)
        .execute(&state.db)
        .await
        .map_err(|_| internal("Could not remove the sub-user."))?;
    if result.rows_affected() == 0 {
        return Err(not_found("That sub-user does not exist."));
    }

    let detail = username.unwrap_or_else(|| format!("user {user_id}"));
    crate::activity::record(&state.db, id, user.id, "subuser_removed", Some(&detail)).await;

    Ok(StatusCode::NO_CONTENT)
}
