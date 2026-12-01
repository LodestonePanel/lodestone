//! Admin-managed collections of service definitions ("eggs").
//!
//! A collection groups multiple service definitions so administrators can
//! present curated template sets when creating servers. Service definitions
//! themselves are TOML files under `services/` (see `services.rs`); the
//! database only tracks the collections and which service keys belong to them.

use std::collections::{BTreeSet, HashMap};

use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
};
use axum_extra::extract::cookie::CookieJar;
use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;

use crate::{
    AppState, audit,
    auth::{ApiError, bad_request, conflict, internal, not_found, require_admin},
    services,
};

const MAX_NAME_LENGTH: usize = 100;
const MAX_DESCRIPTION_LENGTH: usize = 500;
const FORBIDDEN: &str = "Only administrators can manage collections.";

#[derive(Debug, Deserialize)]
pub struct CreateCollectionInput {
    name: String,
    #[serde(default)]
    description: String,
    /// Service keys to put into the new collection.
    #[serde(default)]
    services: Vec<String>,
}

/// Every field is optional; omitted fields keep their current value. A given
/// `services` list replaces the membership entirely.
#[derive(Debug, Deserialize)]
pub struct UpdateCollectionInput {
    name: Option<String>,
    description: Option<String>,
    services: Option<Vec<String>>,
}

#[derive(Debug, Deserialize)]
pub struct AddServiceInput {
    #[serde(rename = "serviceKey")]
    service_key: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Collection {
    id: i64,
    name: String,
    description: String,
    created_by: i64,
    created_at: i64,
    /// Member service keys, sorted. A key may refer to a file that has since
    /// been removed or broken on disk; clients compare against the service list.
    services: Vec<String>,
}

#[derive(Serialize)]
pub struct CollectionsResponse {
    collections: Vec<Collection>,
}

type CollectionRow = (i64, String, String, i64, i64);

fn collection_from(row: CollectionRow, services: Vec<String>) -> Collection {
    let (id, name, description, created_by, created_at) = row;
    Collection {
        id,
        name,
        description,
        created_by,
        created_at,
        services,
    }
}

fn clean_name(name: &str) -> Result<String, ApiError> {
    let name = name.trim().to_string();
    if name.is_empty() {
        return Err(bad_request("Give the collection a name."));
    }
    if name.chars().count() > MAX_NAME_LENGTH {
        return Err(bad_request(format!(
            "Collection names can be at most {MAX_NAME_LENGTH} characters."
        )));
    }
    if name.chars().any(char::is_control) {
        return Err(bad_request(
            "Collection names cannot contain control characters.",
        ));
    }
    Ok(name)
}

fn clean_description(description: &str) -> Result<String, ApiError> {
    let description = description.trim().to_string();
    if description.chars().count() > MAX_DESCRIPTION_LENGTH {
        return Err(bad_request(format!(
            "Descriptions can be at most {MAX_DESCRIPTION_LENGTH} characters."
        )));
    }
    Ok(description)
}

/// Deduplicate the requested keys and make sure each names a valid service.
async fn clean_services(keys: &[String]) -> Result<Vec<String>, ApiError> {
    let wanted: BTreeSet<String> = keys.iter().map(|key| key.trim().to_string()).collect();
    if wanted.is_empty() {
        return Ok(Vec::new());
    }
    let (available, invalid) = services::load_all().await?;
    for key in &wanted {
        services::validate_key(key)?;
        if invalid.iter().any(|service| &service.key == key) {
            return Err(bad_request(format!(
                "The service \"{key}\" is invalid. Fix its definition first."
            )));
        }
        if !available.iter().any(|service| &service.key == key) {
            return Err(not_found(format!("The service \"{key}\" does not exist.")));
        }
    }
    Ok(wanted.into_iter().collect())
}

/// Names are compared case-insensitively so the create form never shows two
/// groups that look the same.
async fn ensure_unique_name(db: &SqlitePool, name: &str, except: i64) -> Result<(), ApiError> {
    let taken: Option<i64> =
        sqlx::query_scalar("SELECT id FROM collections WHERE LOWER(name) = LOWER(?) AND id <> ?")
            .bind(name)
            .bind(except)
            .fetch_optional(db)
            .await
            .map_err(|_| internal("Could not check the collection name."))?;
    if taken.is_some() {
        return Err(conflict("A collection with that name already exists."));
    }
    Ok(())
}

async fn load_collection(db: &SqlitePool, id: i64) -> Result<Collection, ApiError> {
    let row: CollectionRow = sqlx::query_as(
        "SELECT id, name, description, created_by, created_at FROM collections WHERE id = ?",
    )
    .bind(id)
    .fetch_optional(db)
    .await
    .map_err(|_| internal("Could not look up that collection."))?
    .ok_or_else(|| not_found("That collection does not exist."))?;

    let services: Vec<String> = sqlx::query_scalar(
        "SELECT service_id FROM collection_members WHERE collection_id = ? ORDER BY service_id",
    )
    .bind(id)
    .fetch_all(db)
    .await
    .map_err(|_| internal("Could not list the collection's services."))?;

    Ok(collection_from(row, services))
}

/// `GET /v0/admin/collections` — every collection with its member keys.
pub async fn list(
    State(state): State<AppState>,
    jar: CookieJar,
) -> Result<Json<CollectionsResponse>, ApiError> {
    require_admin(&state.db, &jar, FORBIDDEN).await?;

    let rows: Vec<CollectionRow> = sqlx::query_as(
        "SELECT id, name, description, created_by, created_at
           FROM collections
          ORDER BY LOWER(name), id",
    )
    .fetch_all(&state.db)
    .await
    .map_err(|_| internal("Could not list collections."))?;

    let members: Vec<(i64, String)> = sqlx::query_as(
        "SELECT collection_id, service_id FROM collection_members ORDER BY service_id",
    )
    .fetch_all(&state.db)
    .await
    .map_err(|_| internal("Could not list collection services."))?;
    let mut by_collection: HashMap<i64, Vec<String>> = HashMap::new();
    for (collection_id, service_id) in members {
        by_collection
            .entry(collection_id)
            .or_default()
            .push(service_id);
    }

    Ok(Json(CollectionsResponse {
        collections: rows
            .into_iter()
            .map(|row| {
                let services = by_collection.remove(&row.0).unwrap_or_default();
                collection_from(row, services)
            })
            .collect(),
    }))
}

/// `POST /v0/admin/collections` — create a collection, optionally with services.
pub async fn create(
    State(state): State<AppState>,
    jar: CookieJar,
    Json(input): Json<CreateCollectionInput>,
) -> Result<(StatusCode, Json<Collection>), ApiError> {
    let admin = require_admin(&state.db, &jar, FORBIDDEN).await?;
    let name = clean_name(&input.name)?;
    let description = clean_description(&input.description)?;
    let members = clean_services(&input.services).await?;
    ensure_unique_name(&state.db, &name, 0).await?;

    let failed = || internal("Could not create the collection.");
    let mut tx = state.db.begin().await.map_err(|_| failed())?;
    let id: i64 = sqlx::query_scalar(
        "INSERT INTO collections (name, description, created_by, created_at)
         VALUES (?, ?, ?, ?)
         RETURNING id",
    )
    .bind(&name)
    .bind(&description)
    .bind(admin.id)
    .bind(audit::unix_now())
    .fetch_one(&mut *tx)
    .await
    .map_err(|_| failed())?;
    for key in &members {
        sqlx::query(
            "INSERT INTO collection_members (collection_id, service_id, created_at)
             VALUES (?, ?, ?)",
        )
        .bind(id)
        .bind(key)
        .bind(audit::unix_now())
        .execute(&mut *tx)
        .await
        .map_err(|_| failed())?;
    }
    tx.commit().await.map_err(|_| failed())?;

    audit::record(
        &state.db,
        &admin,
        "collection_created",
        &format!("collection:{id}"),
        Some(&name),
    )
    .await;
    Ok((
        StatusCode::CREATED,
        Json(load_collection(&state.db, id).await?),
    ))
}

/// `GET /v0/admin/collections/{id}` — one collection with its member keys.
pub async fn get(
    State(state): State<AppState>,
    jar: CookieJar,
    Path(id): Path<i64>,
) -> Result<Json<Collection>, ApiError> {
    require_admin(&state.db, &jar, FORBIDDEN).await?;
    Ok(Json(load_collection(&state.db, id).await?))
}

/// `PATCH /v0/admin/collections/{id}` — rename, re-describe, or replace the
/// member services of a collection.
pub async fn update(
    State(state): State<AppState>,
    jar: CookieJar,
    Path(id): Path<i64>,
    Json(input): Json<UpdateCollectionInput>,
) -> Result<Json<Collection>, ApiError> {
    let admin = require_admin(&state.db, &jar, FORBIDDEN).await?;
    let current = load_collection(&state.db, id).await?;

    let name = match &input.name {
        Some(name) => clean_name(name)?,
        None => current.name.clone(),
    };
    let description = match &input.description {
        Some(description) => clean_description(description)?,
        None => current.description.clone(),
    };
    let members = match &input.services {
        Some(keys) => Some(clean_services(keys).await?),
        None => None,
    };
    if name.to_lowercase() != current.name.to_lowercase() {
        ensure_unique_name(&state.db, &name, id).await?;
    }

    let failed = || internal("Could not save the collection.");
    let mut tx = state.db.begin().await.map_err(|_| failed())?;
    sqlx::query("UPDATE collections SET name = ?, description = ? WHERE id = ?")
        .bind(&name)
        .bind(&description)
        .bind(id)
        .execute(&mut *tx)
        .await
        .map_err(|_| failed())?;
    if let Some(members) = &members {
        sqlx::query("DELETE FROM collection_members WHERE collection_id = ?")
            .bind(id)
            .execute(&mut *tx)
            .await
            .map_err(|_| failed())?;
        for key in members {
            sqlx::query(
                "INSERT INTO collection_members (collection_id, service_id, created_at)
                 VALUES (?, ?, ?)",
            )
            .bind(id)
            .bind(key)
            .bind(audit::unix_now())
            .execute(&mut *tx)
            .await
            .map_err(|_| failed())?;
        }
    }
    tx.commit().await.map_err(|_| failed())?;

    let detail = match &members {
        Some(members) => format!("{name} ({} services)", members.len()),
        None => name.clone(),
    };
    audit::record(
        &state.db,
        &admin,
        "collection_updated",
        &format!("collection:{id}"),
        Some(&detail),
    )
    .await;
    Ok(Json(load_collection(&state.db, id).await?))
}

/// `DELETE /v0/admin/collections/{id}` — delete a collection. Its membership
/// rows cascade; service definitions on disk are untouched.
pub async fn delete(
    State(state): State<AppState>,
    jar: CookieJar,
    Path(id): Path<i64>,
) -> Result<StatusCode, ApiError> {
    let admin = require_admin(&state.db, &jar, FORBIDDEN).await?;
    let current = load_collection(&state.db, id).await?;

    let failed = || internal("Could not delete the collection.");
    let mut tx = state.db.begin().await.map_err(|_| failed())?;
    // Explicit so the result does not depend on foreign-key enforcement.
    sqlx::query("DELETE FROM collection_members WHERE collection_id = ?")
        .bind(id)
        .execute(&mut *tx)
        .await
        .map_err(|_| failed())?;
    sqlx::query("DELETE FROM collections WHERE id = ?")
        .bind(id)
        .execute(&mut *tx)
        .await
        .map_err(|_| failed())?;
    tx.commit().await.map_err(|_| failed())?;

    audit::record(
        &state.db,
        &admin,
        "collection_deleted",
        &format!("collection:{id}"),
        Some(&current.name),
    )
    .await;
    Ok(StatusCode::NO_CONTENT)
}

/// `POST /v0/admin/collections/{id}/services` — add one service to a collection.
pub async fn add_service(
    State(state): State<AppState>,
    jar: CookieJar,
    Path(id): Path<i64>,
    Json(input): Json<AddServiceInput>,
) -> Result<Json<Collection>, ApiError> {
    let admin = require_admin(&state.db, &jar, FORBIDDEN).await?;
    load_collection(&state.db, id).await?;
    let key = input.service_key.trim().to_string();
    if key.is_empty() {
        return Err(bad_request("Choose a service to add."));
    }
    clean_services(std::slice::from_ref(&key)).await?;

    sqlx::query(
        "INSERT INTO collection_members (collection_id, service_id, created_at)
         VALUES (?, ?, ?)
         ON CONFLICT (collection_id, service_id) DO NOTHING",
    )
    .bind(id)
    .bind(&key)
    .bind(audit::unix_now())
    .execute(&state.db)
    .await
    .map_err(|_| internal("Could not add the service to the collection."))?;

    audit::record(
        &state.db,
        &admin,
        "collection_service_added",
        &format!("collection:{id}"),
        Some(&key),
    )
    .await;
    Ok(Json(load_collection(&state.db, id).await?))
}

/// `DELETE /v0/admin/collections/{id}/services/{key}` — remove one service
/// from a collection. Works for keys whose file no longer exists, too.
pub async fn remove_service(
    State(state): State<AppState>,
    jar: CookieJar,
    Path((id, key)): Path<(i64, String)>,
) -> Result<Json<Collection>, ApiError> {
    let admin = require_admin(&state.db, &jar, FORBIDDEN).await?;
    let removed =
        sqlx::query("DELETE FROM collection_members WHERE collection_id = ? AND service_id = ?")
            .bind(id)
            .bind(&key)
            .execute(&state.db)
            .await
            .map_err(|_| internal("Could not remove the service from the collection."))?;
    if removed.rows_affected() == 0 {
        return Err(not_found("That service is not in the collection."));
    }

    audit::record(
        &state.db,
        &admin,
        "collection_service_removed",
        &format!("collection:{id}"),
        Some(&key),
    )
    .await;
    Ok(Json(load_collection(&state.db, id).await?))
}
