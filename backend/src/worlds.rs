//! Worlds registered on a Minecraft server.

use std::collections::HashMap;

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

/// A world directory found in the server's `/data` volume.
struct DiscoveredWorld {
    name: String,
    slug: String,
    dimension: &'static str,
}

/// Map a `level.dat` path to a world. Vanilla dimensions are directories like
/// `world_nether` and `world_the_end`; each is shown with its own dimension.
fn world_from_level_dat(path: &str) -> Option<DiscoveredWorld> {
    let directory = path.strip_suffix("/level.dat")?;
    let (parent, folder) = directory.rsplit_once('/')?;
    if parent != "/data" || folder.is_empty() {
        return None;
    }
    let (base, dimension) = if let Some(base) = folder.strip_suffix("_the_end") {
        (base, "end")
    } else if let Some(base) = folder.strip_suffix("_nether") {
        (base, "nether")
    } else {
        (folder, "overworld")
    };
    if base.is_empty() {
        return None;
    }
    let slug = if dimension == "overworld" {
        slugify(base)
    } else {
        format!("{}-{dimension}", slugify(base))
    };
    Some(DiscoveredWorld {
        name: base.to_string(),
        slug,
        dimension,
    })
}

/// Read `level-type` from server.properties so discovered worlds get the
/// right type badge. Falls back to `default` when the file is missing.
async fn level_type(state: &AppState, container: &str) -> &'static str {
    let output = state
        .runtime
        .file_command(container, false)
        .args(["cat", "--", "/data/server.properties"])
        .output()
        .await;
    let Ok(output) = output else { return "default" };
    if !output.status.success() {
        return "default";
    }
    let properties = String::from_utf8_lossy(&output.stdout).to_lowercase();
    for line in properties.lines() {
        if let Some((key, value)) = line.split_once('=') {
            if key.trim() != "level-type" {
                continue;
            }
            let value = value.trim();
            if value.contains("flat") {
                return "flat";
            }
            if value.contains("amplified") {
                return "amplified";
            }
            if value.contains("plot") {
                return "plotsquared";
            }
            if value.contains("singleplayer") {
                return "singleplayer";
            }
        }
    }
    "default"
}

/// Register worlds that Minecraft created on first start so the panel shows
/// them without requiring the user to create them manually first.
async fn discover_worlds(state: &AppState, id: i64, container: &str) -> HashMap<String, String> {
    let output = state
        .runtime
        .file_command(container, false)
        .args([
            "find",
            "/data",
            "-maxdepth",
            "2",
            "-name",
            "level.dat",
            "-print",
        ])
        .output()
        .await;
    let Ok(output) = output else {
        return HashMap::new();
    };
    if !output.status.success() {
        return HashMap::new();
    }

    let mut directories = HashMap::new();
    let world_type = level_type(state, container).await;
    for line in String::from_utf8_lossy(&output.stdout).lines() {
        let trimmed = line.trim();
        let Some(world) = world_from_level_dat(trimmed) else {
            continue;
        };
        directories.insert(
            world.slug.clone(),
            trimmed.trim_end_matches("/level.dat").to_string(),
        );
        let created_at = now();
        let result = sqlx::query(
            "INSERT OR IGNORE INTO worlds
                (server_id, name, slug, seed, dimension, world_type, created_at)
             VALUES (?, ?, ?, '', ?, ?, ?)",
        )
        .bind(id)
        .bind(&world.name)
        .bind(&world.slug)
        .bind(world.dimension)
        .bind(world_type)
        .bind(created_at)
        .execute(&state.db)
        .await;
        if let Err(error) = result {
            eprintln!(
                "Could not register discovered world {}: {error}",
                world.slug
            );
        }
    }
    directories
}

#[derive(Debug, FromRow)]
struct WorldRow {
    id: i64,
    name: String,
    slug: String,
    seed: String,
    dimension: String,
    world_type: String,
    created_at: i64,
}

#[derive(Debug, Serialize)]
pub struct World {
    id: i64,
    name: String,
    slug: String,
    seed: String,
    dimension: String,
    world_type: String,
    created_at: i64,
    /// Directory inside the service volume where this world lives.
    directory: String,
}

impl WorldRow {
    fn into_world(self, directory: Option<String>) -> World {
        let directory =
            directory.unwrap_or_else(|| format!("/data/worlds/{}/{}", self.slug, self.dimension));
        World {
            id: self.id,
            name: self.name,
            slug: self.slug,
            seed: self.seed,
            dimension: self.dimension,
            world_type: self.world_type,
            created_at: self.created_at,
            directory,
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

    let runtime: Option<(String, String)> =
        sqlx::query_as("SELECT kind, container_name FROM servers WHERE id = ?")
            .bind(id)
            .fetch_optional(&state.db)
            .await
            .map_err(|_| internal("Could not look up the service."))?;
    let directories = match runtime.filter(|(kind, _)| kind == "minecraft") {
        Some((_, container)) => discover_worlds(&state, id, &container).await,
        None => HashMap::new(),
    };

    let rows = sqlx::query_as::<_, WorldRow>(
        "SELECT id, name, slug, seed, dimension, world_type, created_at
           FROM worlds WHERE server_id = ? ORDER BY id DESC",
    )
    .bind(id)
    .fetch_all(&state.db)
    .await
    .map_err(|_| internal("Could not list worlds."))?;

    Ok(Json(WorldsResponse {
        worlds: rows
            .into_iter()
            .map(|row| {
                let directory = directories.get(&row.slug).cloned();
                row.into_world(directory)
            })
            .collect(),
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
            slug,
            seed,
            dimension,
            world_type,
            created_at,
            directory,
        }),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn discovers_vanilla_world_directories() {
        let overworld = world_from_level_dat("/data/world/level.dat").unwrap();
        assert_eq!(overworld.name, "world");
        assert_eq!(overworld.slug, "world");
        assert_eq!(overworld.dimension, "overworld");

        let nether = world_from_level_dat("/data/world_nether/level.dat").unwrap();
        assert_eq!(nether.name, "world");
        assert_eq!(nether.slug, "world-nether");
        assert_eq!(nether.dimension, "nether");

        let end = world_from_level_dat("/data/world_the_end/level.dat").unwrap();
        assert_eq!(end.slug, "world-end");
        assert_eq!(end.dimension, "end");
    }

    #[test]
    fn ignores_unrelated_level_files() {
        assert!(world_from_level_dat("/data/worlds/custom/level.dat").is_none());
        assert!(world_from_level_dat("/data/level.dat").is_none());
    }
}
