//! Admin-managed collections of service definitions ("eggs").
//!
//! A collection groups multiple service definitions so administrators can
//! present curated template sets. Service definitions themselves are TOML
//! files under `services/` (see `services.rs`); collections only track which
//! definitions belong to which group.

use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
};
use serde::{Deserialize, Serialize};

use crate::{
    AppState,
    auth::{ApiError, bad_request, current_user, forbidden, internal, not_found},
};

#[derive(Debug, Deserialize)]
pub struct CreateCollectionInput {
    pub name: String,
    #[serde(default)]
    pub description: String,
}

#[derive(Debug, Deserialize)]
pub struct UpdateCollectionInput {
    pub name: String,
    pub description: String,
}

#[derive(Debug, Deserialize)]
pub struct AddCollectionServiceInput {
    pub service_id: String,
}

#[derive(Serialize)]
pub struct Collection {
    pub id: i64,
    pub name: String,
    pub description: String,
    pub created_by: i64,
    pub created_at: i64,
    #[serde(rename = "serviceCount")]
    pub service_count: i64,
}

#[derive(Serialize)]
pub struct CollectionDetail {
    #[serde(flatten)]
    pub collection: Collection,
    pub services: Vec<String>,
}

#[derive(Serialize)]
pub struct CollectionsResponse {
    pub collections: Vec<Collection>,
}

/// `GET /v0/admin/collections` — every collection, newest first.
pub async fn list_collections(
    State(state): State<AppState>,
    jar: axum_extra::extract::cookie::CookieJar,
) -> Result<Json<CollectionsResponse>, ApiError> {
    let _caller = current_user(&state.db, &jar).await?;
    if _caller.role != "admin" {
        return Err(forbidden("Only administrators can manage collections."));
    }

    let rows: Vec<(i64, String, String, i64, i64, i64)> = sqlx::query_as(
        "SELECT c.id, c.name, c.description, c.created_by, c.created_at,
                COUNT(cm.service_id)
           FROM collections c
           LEFT JOIN collection_members cm ON cm.collection_id = c.id
          GROUP BY c.id
          ORDER BY c.id DESC",
    )
    .fetch_all(&state.db)
    .await
    .map_err(|_| internal("Could not list collections."))?;

    Ok(Json(CollectionsResponse {
        collections: rows
            .into_iter()
            .map(
                |(id, name, description, created_by, created_at, service_count)| Collection {
                    id,
                    name,
                    description,
                    created_by,
                    created_at,
                    service_count,
                },
            )
            .collect(),
    }))
}

/// `POST /v0/admin/collections` — create a collection.
pub async fn create_collection(
    State(state): State<AppState>,
    jar: axum_extra::extract::cookie::CookieJar,
    Json(input): Json<CreateCollectionInput>,
) -> Result<(StatusCode, Json<Collection>), ApiError> {
    let caller = current_user(&state.db, &jar).await?;
    if caller.role != "admin" {
        return Err(forbidden("Only administrators can create collections."));
    }

    let name = input.name.trim().to_string();
    if name.is_empty() {
        return Err(bad_request("Give the collection a name."));
    }
    if name.chars().count() > 100 {
        return Err(bad_request("The collection name is too long."));
    }
    let description = input.description.trim().to_string();
    if description.chars().count() > 500 {
        return Err(bad_request("The description is too long."));
    }

    let result = sqlx::query(
        "INSERT INTO collections (name, description, created_by)
         VALUES (?, ?, ?)",
    )
    .bind(&name)
    .bind(&description)
    .bind(caller.id)
    .execute(&state.db)
    .await
    .map_err(|_| internal("Could not create the collection."))?;

    Ok((
        StatusCode::CREATED,
        Json(Collection {
            id: result.last_insert_rowid(),
            name,
            description,
            created_by: caller.id,
            created_at: now_seconds(),
            service_count: 0,
        }),
    ))
}

/// `GET /v0/admin/collections/{id}` — a collection with its member services.
pub async fn get_collection(
    State(state): State<AppState>,
    jar: axum_extra::extract::cookie::CookieJar,
    Path(id): Path<i64>,
) -> Result<Json<CollectionDetail>, ApiError> {
    let _caller = current_user(&state.db, &jar).await?;
    if _caller.role != "admin" {
        return Err(forbidden("Only administrators can view collections."));
    }

    let row: (i64, String, String, i64, i64) = sqlx::query_as(
        "SELECT id, name, description, created_by, created_at FROM collections WHERE id = ?",
    )
    .bind(id)
    .fetch_optional(&state.db)
    .await
    .map_err(|_| internal("Could not look up that collection."))?
    .ok_or_else(|| not_found("That collection does not exist."))?;

    let services: Vec<String> = sqlx::query_scalar(
        "SELECT service_id FROM collection_members WHERE collection_id = ? ORDER BY service_id",
    )
    .bind(id)
    .fetch_all(&state.db)
    .await
    .map_err(|_| internal("Could not list the collection's services."))?;

    Ok(Json(CollectionDetail {
        collection: Collection {
            id: row.0,
            name: row.1,
            description: row.2,
            created_by: row.3,
            created_at: row.4,
            service_count: services.len() as i64,
        },
        services,
    }))
}

/// `PATCH /v0/admin/collections/{id}` — rename or re-describe a collection.
pub async fn update_collection(
    State(state): State<AppState>,
    jar: axum_extra::extract::cookie::CookieJar,
    Path(id): Path<i64>,
    Json(input): Json<UpdateCollectionInput>,
) -> Result<Json<Collection>, ApiError> {
    let caller = current_user(&state.db, &jar).await?;
    if caller.role != "admin" {
        return Err(forbidden("Only administrators can edit collections."));
    }

    let exists: Option<i64> = sqlx::query_scalar("SELECT id FROM collections WHERE id = ?")
        .bind(id)
        .fetch_optional(&state.db)
        .await
        .map_err(|_| internal("Could not look up that collection."))?
        .ok_or_else(|| not_found("That collection does not exist."))?;
    let _ = exists;

    let name = input.name.trim().to_string();
    if name.is_empty() {
        return Err(bad_request("Give the collection a name."));
    }
    if name.chars().count() > 100 {
        return Err(bad_request("The collection name is too long."));
    }
    let description = input.description.trim().to_string();
    if description.chars().count() > 500 {
        return Err(bad_request("The description is too long."));
    }

    sqlx::query("UPDATE collections SET name = ?, description = ? WHERE id = ?")
        .bind(&name)
        .bind(&description)
        .bind(id)
        .execute(&state.db)
        .await
        .map_err(|_| internal("Could not save the collection."))?;

    let row: (i64, i64) =
        sqlx::query_as("SELECT created_by, created_at FROM collections WHERE id = ?")
            .bind(id)
            .fetch_optional(&state.db)
            .await
            .map_err(|_| internal("Could not reload the collection."))?
            .ok_or_else(|| not_found("That collection does not exist."))?;

    let service_count: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM collection_members WHERE collection_id = ?")
            .bind(id)
            .fetch_one(&state.db)
            .await
            .map_err(|_| internal("Could not count the collection's services."))?;

    Ok(Json(Collection {
        id,
        name,
        description,
        created_by: row.0,
        created_at: row.1,
        service_count,
    }))
}

/// `DELETE /v0/admin/collections/{id}` — delete a collection (members are
/// cascaded, service definitions on disk are untouched).
pub async fn delete_collection(
    State(state): State<AppState>,
    jar: axum_extra::extract::cookie::CookieJar,
    Path(id): Path<i64>,
) -> Result<StatusCode, ApiError> {
    let caller = current_user(&state.db, &jar).await?;
    if caller.role != "admin" {
        return Err(forbidden("Only administrators can delete collections."));
    }

    let removed = sqlx::query("DELETE FROM collections WHERE id = ?")
        .bind(id)
        .execute(&state.db)
        .await
        .map_err(|_| internal("Could not delete the collection."))?;
    if removed.rows_affected() == 0 {
        return Err(not_found("That collection does not exist."));
    }

    Ok(StatusCode::NO_CONTENT)
}

/// `GET /v0/admin/collections/{id}/services` — member service keys.
pub async fn list_collection_services(
    State(_state): State<AppState>,
    jar: axum_extra::extract::cookie::CookieJar,
    Path(id): Path<i64>,
) -> Result<Json<Vec<String>>, ApiError> {
    let _caller = current_user(&_state.db, &jar).await?;
    if _caller.role != "admin" {
        return Err(forbidden(
            "Only administrators can view collection services.",
        ));
    }

    // Verify the collection exists.
    let exists: Option<i64> = sqlx::query_scalar("SELECT id FROM collections WHERE id = ?")
        .bind(id)
        .fetch_optional(&_state.db)
        .await
        .map_err(|_| internal("Could not look up that collection."))?
        .ok_or_else(|| not_found("That collection does not exist."))?;
    let _ = exists;

    let services: Vec<String> = sqlx::query_scalar(
        "SELECT service_id FROM collection_members WHERE collection_id = ? ORDER BY service_id",
    )
    .bind(id)
    .fetch_all(&_state.db)
    .await
    .map_err(|_| internal("Could not list the collection's services."))?;

    Ok(Json(services))
}

/// `POST /v0/admin/collections/{id}/services` — add a service definition to a
/// collection.
pub async fn add_collection_service(
    State(state): State<AppState>,
    jar: axum_extra::extract::cookie::CookieJar,
    Path(id): Path<i64>,
    Json(input): Json<AddCollectionServiceInput>,
) -> Result<StatusCode, ApiError> {
    let caller = current_user(&state.db, &jar).await?;
    if caller.role != "admin" {
        return Err(forbidden("Only administrators can edit collections."));
    }

    let exists: Option<i64> = sqlx::query_scalar("SELECT id FROM collections WHERE id = ?")
        .bind(id)
        .fetch_optional(&state.db)
        .await
        .map_err(|_| internal("Could not look up that collection."))?
        .ok_or_else(|| not_found("That collection does not exist."))?;
    let _ = exists;

    let service_id = input.service_id.trim().to_string();
    if service_id.is_empty() {
        return Err(bad_request("Choose a service to add."));
    }

    // Only real, parseable service definitions can join a collection.
    let definitions = crate::services::list_service_definitions()
        .map_err(|_| internal("Could not read the available service definitions."))?;
    if !definitions.iter().any(|d| d.key == service_id) {
        return Err(not_found("That service definition does not exist."));
    }

    let _ = sqlx::query(
        "INSERT OR IGNORE INTO collection_members (collection_id, service_id)
         VALUES (?, ?)",
    )
    .bind(id)
    .bind(&service_id)
    .execute(&state.db)
    .await
    .map_err(|_| internal("Could not add the service to the collection."))?;

    Ok(StatusCode::NO_CONTENT)
}

/// `DELETE /v0/admin/collections/{id}/services/{service_id}` — remove a
/// service definition from a collection.
pub async fn remove_collection_service(
    State(state): State<AppState>,
    jar: axum_extra::extract::cookie::CookieJar,
    Path((id, service_id)): Path<(i64, String)>,
) -> Result<StatusCode, ApiError> {
    let caller = current_user(&state.db, &jar).await?;
    if caller.role != "admin" {
        return Err(forbidden("Only administrators can edit collections."));
    }

    let removed =
        sqlx::query("DELETE FROM collection_members WHERE collection_id = ? AND service_id = ?")
            .bind(id)
            .bind(&service_id)
            .execute(&state.db)
            .await
            .map_err(|_| internal("Could not remove the service from the collection."))?;
    if removed.rows_affected() == 0 {
        return Err(not_found("That service is not in the collection."));
    }

    Ok(StatusCode::NO_CONTENT)
}

/// `GET /v0/services` — every service definition ("egg") available on disk.
pub async fn list_services(
    State(_state): State<AppState>,
    jar: axum_extra::extract::cookie::CookieJar,
) -> Result<Json<Vec<crate::services::ServiceDefinition>>, ApiError> {
    let _caller = current_user(&_state.db, &jar).await?;
    if _caller.role != "admin" {
        return Err(forbidden(
            "Only administrators can list service definitions.",
        ));
    }

    let definitions = crate::services::list_service_definitions()
        .map_err(|_| internal("Could not read the service definitions."))?;
    Ok(Json(definitions))
}

// `now_unchecked` is not part of the public auth API; expose a small helper
// here instead to avoid changing auth.rs.
fn now_seconds() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs() as i64
}
