//! Worlds registered on a Minecraft server.

use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
};
use axum_extra::extract::cookie::CookieJar;
use serde::{Deserialize, Serialize};
use sqlx::FromRow;
use std::time::{SystemTime, UNIX_EPOCH};

use crate::{
    AppState,
    auth::{ApiError, bad_request, current_user, forbidden, internal},
    permissions::Permission,
    servers::{ready_container_access, require_permission, server_access},
};

const MAX_NAME_LENGTH: usize = 64;
const MAX_SEED_LENGTH: usize = 128;
const DIMENSIONS: [&str; 3] = ["overworld", "nether", "end"];
const WORLD_TYPES: [&str; 5] = [
    "default",
    "flat",
    "amplified",
    "plotsquared",
    "singleplayer",
];

fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs() as i64
}

#[derive(Debug, Deserialize)]
pub struct CreateWorldInput {
    name: String,
    #[serde(default)]
    seed: String,
    #[serde(default = "default_dimension")]
    dimension: String,
    #[serde(default = "default_world_type")]
    world_type: String,
}

fn default_dimension() -> String {
    "overworld".to_string()
}

fn default_world_type() -> String {
    "default".to_string()
}

fn validate(input: &CreateWorldInput) -> Result<(String, String, String, String), ApiError> {
    let name = input.name.trim().to_string();
    if name.is_empty() || name.chars().count() > MAX_NAME_LENGTH {
        return Err(bad_request(format!(
            "World name must be 1-{MAX_NAME_LENGTH} characters."
        )));
    }
    if name.chars().any(char::is_control) {
        return Err(bad_request("World name cannot contain control characters."));
    }
    let seed = input.seed.trim().to_string();
    if seed.chars().count() > MAX_SEED_LENGTH {
        return Err(bad_request("The seed is too long."));
    }
    let dimension = input.dimension.trim().to_lowercase();
    if !DIMENSIONS.contains(&dimension.as_str()) {
        return Err(bad_request("Choose a valid dimension."));
    }
    let world_type = input.world_type.trim().to_lowercase();
    if !WORLD_TYPES.contains(&world_type.as_str()) {
        return Err(bad_request("Choose a valid world type."));
    }
    Ok((name, seed, dimension, world_type))
}

fn slugify(name: &str) -> String {
    let slug: String = name
        .to_lowercase()
        .chars()
        .map(|ch| if ch.is_ascii_alphanumeric() { ch } else { '-' })
        .collect();
    let slug = slug.trim_matches('-').chars().take(48).collect::<String>();
    if slug.is_empty() {
        format!("world-{:08x}", rand::random::<u32>())
    } else {
        slug
    }
}

#[derive(Debug, FromRow)]
struct WorldRow {
    id: i64,
    name: String,
    seed: String,
    dimension: String,
    world_type: String,
    created_at: i64,
}

#[derive(Debug, Serialize)]
pub struct World {
    id: i64,
    name: String,
    seed: String,
    dimension: String,
    world_type: String,
    created_at: i64,
}

impl From<WorldRow> for World {
    fn from(row: WorldRow) -> Self {
        Self {
            id: row.id,
            name: row.name,
            seed: row.seed,
            dimension: row.dimension,
            world_type: row.world_type,
            created_at: row.created_at,
        }
    }
}

#[derive(Serialize)]
pub struct WorldsResponse {
    worlds: Vec<World>,
}

pub async fn list(
    State(state): State<AppState>,
    jar: CookieJar,
    Path(id): Path<i64>,
) -> Result<Json<WorldsResponse>, ApiError> {
    let user = current_user(&state.db, &jar).await?;
    let access = server_access(&state, id, &user).await?;
    require_permission(&access, Permission::FileRead)?;

    let rows = sqlx::query_as::<_, WorldRow>(
        "SELECT id, name, seed, dimension, world_type, created_at
           FROM worlds WHERE server_id = ? ORDER BY id DESC",
    )
    .bind(id)
    .fetch_all(&state.db)
    .await
    .map_err(|_| internal("Could not list worlds."))?;

    Ok(Json(WorldsResponse {
        worlds: rows.into_iter().map(World::from).collect(),
    }))
}

pub async fn create(
    State(state): State<AppState>,
    jar: CookieJar,
    Path(id): Path<i64>,
    Json(input): Json<CreateWorldInput>,
) -> Result<(StatusCode, Json<World>), ApiError> {
    let user = current_user(&state.db, &jar).await?;
    let (container, access) = ready_container_access(&state, id, &user).await?;
    require_permission(&access, Permission::FileWrite)?;

    let (name, seed, dimension, world_type) = validate(&input)?;
    let slug = slugify(&name);
    let created_at = now();

    let result = sqlx::query(
        "INSERT INTO worlds (server_id, name, slug, seed, dimension, world_type, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(id)
    .bind(&name)
    .bind(&slug)
    .bind(&seed)
    .bind(&dimension)
    .bind(&world_type)
    .bind(created_at)
    .execute(&state.db)
    .await;

    let inserted = match result {
        Ok(result) => result.last_insert_rowid(),
        Err(sqlx::Error::Database(error)) if error.is_unique_violation() => {
            return Err(forbidden("A world with that name already exists."));
        }
        Err(_) => return Err(internal("Could not register the world.")),
    };

    let directory = format!("/data/worlds/{slug}/{dimension}");
    let output = state
        .runtime
        .file_command(&container, false)
        .args(["mkdir", "-p", "--", &directory])
        .output()
        .await
        .map_err(|_| internal("Could not reach the container runtime."))?;
    if !output.status.success() {
        let _ = sqlx::query("DELETE FROM worlds WHERE id = ?")
            .bind(inserted)
            .execute(&state.db)
            .await;
        return Err(internal("Could not create the world directory."));
    }

    crate::activity::record(&state.db, id, user.id, "world_created", Some(&name)).await;

    Ok((
        StatusCode::CREATED,
        Json(World {
            id: inserted,
            name,
            seed,
            dimension,
            world_type,
            created_at,
        }),
    ))
}
