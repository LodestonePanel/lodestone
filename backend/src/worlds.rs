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
const WORLD_TYPES: [&str; 4] = ["default", "flat", "large_biomes", "amplified"];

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
#[derive(Debug)]
struct DiscoveredWorld {
    name: String,
    slug: String,
    dimension: String,
    /// Directory of this dimension inside the volume.
    directory: String,
    /// NBT file that stores the world seed for this dimension.
    seed_file: String,
}

/// Panel name for a namespaced dimension id such as `minecraft:the_nether`.
fn dimension_name(namespace: &str, path: &str) -> String {
    match (namespace, path) {
        ("minecraft", "overworld") => "overworld".to_string(),
        ("minecraft", "the_nether") => "nether".to_string(),
        ("minecraft", "the_end") => "end".to_string(),
        _ => format!("{namespace}:{path}"),
    }
}

fn world_slug(base: &str, dimension: &str) -> String {
    if dimension == "overworld" {
        slugify(base)
    } else {
        format!("{}-{}", slugify(base), slugify(dimension))
    }
}

/// Turn the output of `find` into the worlds and dimensions on the server.
///
/// Three layouts are understood:
/// - Minecraft 26+: `/data/world/dimensions/<namespace>/<path>/`, with the
///   seed in each dimension's `data/minecraft/world_gen_settings.dat`.
/// - Older vanilla: `/data/world/` plus `DIM-1` (Nether) and `DIM1` (End).
/// - Older Bukkit/Paper: separate `world_nether` and `world_the_end` folders,
///   each with its own `level.dat`.
fn discover_from_paths(paths: &[&str]) -> Vec<DiscoveredWorld> {
    let mut roots: Vec<&str> = paths
        .iter()
        .filter_map(|path| path.strip_suffix("/level.dat"))
        .filter_map(|directory| {
            let (parent, folder) = directory.rsplit_once('/')?;
            (parent == "/data" && !folder.is_empty()).then_some(folder)
        })
        .collect();
    roots.sort_unstable();
    roots.dedup();

    let mut worlds = Vec::new();
    for folder in roots {
        let root = format!("/data/{folder}");
        let level_dat = format!("{root}/level.dat");

        let legacy = if let Some(base) = folder.strip_suffix("_the_end") {
            Some((base, "end"))
        } else {
            folder.strip_suffix("_nether").map(|base| (base, "nether"))
        };
        if let Some((base, dimension)) = legacy {
            if !base.is_empty() {
                worlds.push(DiscoveredWorld {
                    name: base.to_string(),
                    slug: world_slug(base, dimension),
                    dimension: dimension.to_string(),
                    directory: root,
                    seed_file: level_dat,
                });
            }
            continue;
        }

        let prefix = format!("{root}/dimensions/");
        let mut dimensions: Vec<(String, String)> = paths
            .iter()
            .filter_map(|path| {
                let rest = path.strip_prefix(&prefix)?;
                let (namespace, name) = rest.split_once('/')?;
                if namespace.is_empty() || name.is_empty() || name.contains('/') {
                    return None;
                }
                Some((dimension_name(namespace, name), path.to_string()))
            })
            .collect();

        if dimensions.is_empty() {
            // Pre-26 layout: the overworld is the folder itself.
            dimensions.push(("overworld".to_string(), root.clone()));
            for (marker, dimension) in [("DIM-1", "nether"), ("DIM1", "end")] {
                let directory = format!("{root}/{marker}");
                if paths.contains(&directory.as_str()) {
                    dimensions.push((dimension.to_string(), directory));
                }
            }
            for (dimension, directory) in dimensions {
                worlds.push(DiscoveredWorld {
                    name: folder.to_string(),
                    slug: world_slug(folder, &dimension),
                    dimension,
                    directory,
                    seed_file: level_dat.clone(),
                });
            }
            continue;
        }

        let order = |dimension: &str| match dimension {
            "overworld" => 0,
            "nether" => 1,
            "end" => 2,
            _ => 3,
        };
        dimensions.sort_by(|a, b| order(&a.0).cmp(&order(&b.0)).then(a.0.cmp(&b.0)));
        for (dimension, directory) in dimensions {
            worlds.push(DiscoveredWorld {
                name: folder.to_string(),
                slug: world_slug(folder, &dimension),
                dimension,
                seed_file: format!("{directory}/data/minecraft/world_gen_settings.dat"),
                directory,
            });
        }
    }
    worlds
}

/// Minimal reader for uncompressed NBT that extracts the world seed.
///
/// The seed is a `long` named `seed` (in `data` of `world_gen_settings.dat`
/// since 26, or `Data.WorldGenSettings` in older `level.dat` files) or
/// `RandomSeed` in `Data` for very old worlds.
mod nbt {
    struct Reader<'a> {
        bytes: &'a [u8],
        position: usize,
    }

    impl<'a> Reader<'a> {
        fn take(&mut self, length: usize) -> Option<&'a [u8]> {
            let end = self.position.checked_add(length)?;
            let slice = self.bytes.get(self.position..end)?;
            self.position = end;
            Some(slice)
        }

        fn u8(&mut self) -> Option<u8> {
            Some(self.take(1)?[0])
        }

        fn u16(&mut self) -> Option<u16> {
            Some(u16::from_be_bytes(self.take(2)?.try_into().ok()?))
        }

        fn i32(&mut self) -> Option<i32> {
            Some(i32::from_be_bytes(self.take(4)?.try_into().ok()?))
        }

        fn i64(&mut self) -> Option<i64> {
            Some(i64::from_be_bytes(self.take(8)?.try_into().ok()?))
        }

        fn string(&mut self) -> Option<String> {
            let length = self.u16()? as usize;
            Some(String::from_utf8_lossy(self.take(length)?).into_owned())
        }

        fn count(&mut self) -> Option<usize> {
            usize::try_from(self.i32()?.max(0)).ok()
        }

        /// Read a payload of `tag`, looking for the seed inside compounds.
        /// `parent` is the name of the compound that holds this value.
        fn payload(
            &mut self,
            tag: u8,
            name: &str,
            parent: &str,
            depth: u32,
        ) -> Option<Option<i64>> {
            if depth > 64 {
                return None;
            }
            match tag {
                1 => self.take(1).map(|_| None),
                2 => self.take(2).map(|_| None),
                3 | 5 => self.take(4).map(|_| None),
                4 => {
                    let value = self.i64()?;
                    let seed = (name == "seed" && matches!(parent, "data" | "WorldGenSettings"))
                        || (name == "RandomSeed" && parent == "Data");
                    Some(seed.then_some(value))
                }
                6 => self.take(8).map(|_| None),
                7 => {
                    let length = self.count()?;
                    self.take(length).map(|_| None)
                }
                8 => self.string().map(|_| None),
                9 => {
                    let element = self.u8()?;
                    let length = self.count()?;
                    for _ in 0..length {
                        if let Some(seed) = self.payload(element, "", name, depth + 1)? {
                            return Some(Some(seed));
                        }
                    }
                    Some(None)
                }
                10 => loop {
                    let child = self.u8()?;
                    if child == 0 {
                        return Some(None);
                    }
                    let child_name = self.string()?;
                    if let Some(seed) = self.payload(child, &child_name, name, depth + 1)? {
                        return Some(Some(seed));
                    }
                },
                11 => {
                    let length = self.count()?;
                    self.take(length.checked_mul(4)?).map(|_| None)
                }
                12 => {
                    let length = self.count()?;
                    self.take(length.checked_mul(8)?).map(|_| None)
                }
                _ => None,
            }
        }
    }

    /// Find the world seed in an uncompressed NBT document.
    pub fn seed(bytes: &[u8]) -> Option<i64> {
        let mut reader = Reader { bytes, position: 0 };
        let tag = reader.u8()?;
        if tag != 10 {
            return None;
        }
        let name = reader.string()?;
        reader.payload(tag, &name, "", 0)?
    }
}

/// Read the seed of a world from its (gzip-compressed) NBT file.
async fn read_seed(state: &AppState, container: &str, file: &str) -> Option<String> {
    let output = state
        .runtime
        .file_command(container, false)
        // Cap the decompressed size so a crafted file (gzip bomb) cannot
        // exhaust memory; real seed files are a few kilobytes.
        .args([
            "sh",
            "-c",
            "gzip -dc -- \"$1\" | head -c 1048576",
            "sh",
            file,
        ])
        .output()
        .await
        .ok()?;
    if !output.status.success() {
        return None;
    }
    nbt::seed(&output.stdout).map(|seed| seed.to_string())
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
            if value.contains("large_biomes") || value.contains("largebiomes") {
                return "large_biomes";
            }
        }
    }
    "default"
}

/// Register worlds that Minecraft created on first start so the panel shows
/// them without requiring the user to create them manually first. Every
/// dimension (Overworld, Nether, End, and datapack dimensions) is listed, and
/// the real seed is read from the world files.
async fn discover_worlds(state: &AppState, id: i64, container: &str) -> HashMap<String, String> {
    let output = state
        .runtime
        .file_command(container, false)
        .args([
            "find",
            "/data",
            "-maxdepth",
            "4",
            "(",
            "-path",
            "/data/*/level.dat",
            "-o",
            "-type",
            "d",
            "(",
            "-path",
            "/data/*/DIM-1",
            "-o",
            "-path",
            "/data/*/DIM1",
            "-o",
            "-path",
            "/data/*/dimensions/*/*",
            ")",
            ")",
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

    let stdout = String::from_utf8_lossy(&output.stdout);
    let paths: Vec<&str> = stdout.lines().map(str::trim).collect();
    let discovered = discover_from_paths(&paths);
    if discovered.is_empty() {
        return HashMap::new();
    }

    let world_type = level_type(state, container).await;
    // All dimensions of a world share one seed; read it once per world.
    let mut seeds: HashMap<String, Option<String>> = HashMap::new();
    let mut directories = HashMap::new();
    for world in discovered {
        directories.insert(world.slug.clone(), world.directory.clone());

        let stored: Option<String> =
            sqlx::query_scalar("SELECT seed FROM worlds WHERE server_id = $1 AND slug = $2")
                .bind(id)
                .bind(&world.slug)
                .fetch_optional(&state.db)
                .await
                .ok()
                .flatten();
        let needs_seed = stored.as_deref().is_none_or(str::is_empty);
        let seed = if needs_seed {
            match seeds.get(&world.name) {
                Some(Some(seed)) => Some(seed.clone()),
                _ => {
                    let seed = read_seed(state, container, &world.seed_file).await;
                    if seed.is_some() || !seeds.contains_key(&world.name) {
                        seeds.insert(world.name.clone(), seed.clone());
                    }
                    seed
                }
            }
        } else {
            None
        };

        let created_at = now();
        let result = sqlx::query(
            "INSERT INTO worlds
                (server_id, name, slug, seed, dimension, world_type, created_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7)
             ON CONFLICT (server_id, slug) DO NOTHING",
        )
        .bind(id)
        .bind(&world.name)
        .bind(&world.slug)
        .bind(seed.as_deref().unwrap_or(""))
        .bind(&world.dimension)
        // `level-type` only shapes the Overworld; Nether and End stay normal.
        .bind(if world.dimension == "overworld" {
            world_type
        } else {
            "default"
        })
        .bind(created_at)
        .execute(&state.db)
        .await;
        if let Err(error) = result {
            eprintln!(
                "Could not register discovered world {}: {error}",
                world.slug
            );
            continue;
        }
        if let (Some(seed), Some(_)) = (seed.as_deref(), stored.as_ref()) {
            let _ = sqlx::query(
                "UPDATE worlds SET seed = $1 WHERE server_id = $2 AND slug = $3 AND seed = ''",
            )
            .bind(seed)
            .bind(id)
            .bind(&world.slug)
            .execute(&state.db)
            .await;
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
        sqlx::query_as("SELECT kind, container_name FROM servers WHERE id = $1")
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
           FROM worlds WHERE server_id = $1
          ORDER BY LOWER(name),
                   CASE dimension WHEN 'overworld' THEN 0 WHEN 'nether' THEN 1
                                  WHEN 'end' THEN 2 ELSE 3 END,
                   dimension",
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
    // Pick a concrete seed up front, like Minecraft does, so the panel always
    // shows the seed the world uses instead of "random".
    let seed = if seed.is_empty() {
        rand::random::<i64>().to_string()
    } else {
        seed
    };
    let slug = slugify(&name);
    let created_at = now();

    let result = sqlx::query_scalar::<_, i64>(
        "INSERT INTO worlds (server_id, name, slug, seed, dimension, world_type, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id",
    )
    .bind(id)
    .bind(&name)
    .bind(&slug)
    .bind(&seed)
    .bind(&dimension)
    .bind(&world_type)
    .bind(created_at)
    .fetch_one(&state.db)
    .await;

    let inserted = match result {
        Ok(id) => id,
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
        let _ = sqlx::query("DELETE FROM worlds WHERE id = $1")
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

    fn names(worlds: &[DiscoveredWorld]) -> Vec<(&str, &str, &str)> {
        worlds
            .iter()
            .map(|world| {
                (
                    world.slug.as_str(),
                    world.dimension.as_str(),
                    world.directory.as_str(),
                )
            })
            .collect()
    }

    #[test]
    fn discovers_minecraft_26_dimensions() {
        let worlds = discover_from_paths(&[
            "/data/world/level.dat",
            "/data/world/dimensions/minecraft/the_end",
            "/data/world/dimensions/minecraft/overworld",
            "/data/world/dimensions/minecraft/the_nether",
            "/data/world/dimensions/custom/mining",
        ]);
        assert_eq!(
            names(&worlds),
            vec![
                (
                    "world",
                    "overworld",
                    "/data/world/dimensions/minecraft/overworld"
                ),
                (
                    "world-nether",
                    "nether",
                    "/data/world/dimensions/minecraft/the_nether"
                ),
                (
                    "world-end",
                    "end",
                    "/data/world/dimensions/minecraft/the_end"
                ),
                (
                    "world-custom-mining",
                    "custom:mining",
                    "/data/world/dimensions/custom/mining"
                ),
            ]
        );
        assert_eq!(
            worlds[1].seed_file,
            "/data/world/dimensions/minecraft/the_nether/data/minecraft/world_gen_settings.dat"
        );
    }

    #[test]
    fn discovers_vanilla_dim_folders() {
        let worlds = discover_from_paths(&[
            "/data/world/level.dat",
            "/data/world/DIM-1",
            "/data/world/DIM1",
        ]);
        assert_eq!(
            names(&worlds),
            vec![
                ("world", "overworld", "/data/world"),
                ("world-nether", "nether", "/data/world/DIM-1"),
                ("world-end", "end", "/data/world/DIM1"),
            ]
        );
        assert!(
            worlds
                .iter()
                .all(|world| world.seed_file == "/data/world/level.dat")
        );
    }

    #[test]
    fn discovers_bukkit_world_directories() {
        let worlds = discover_from_paths(&[
            "/data/world/level.dat",
            "/data/world_nether/level.dat",
            "/data/world_nether/DIM-1",
            "/data/world_the_end/level.dat",
        ]);
        assert_eq!(
            names(&worlds),
            vec![
                ("world", "overworld", "/data/world"),
                ("world-nether", "nether", "/data/world_nether"),
                ("world-end", "end", "/data/world_the_end"),
            ]
        );
    }

    #[test]
    fn ignores_unrelated_level_files() {
        assert!(
            discover_from_paths(&["/data/worlds/custom/level.dat", "/data/level.dat"]).is_empty()
        );
    }

    fn named(tag: u8, name: &str) -> Vec<u8> {
        let mut bytes = vec![tag];
        bytes.extend((name.len() as u16).to_be_bytes());
        bytes.extend(name.as_bytes());
        bytes
    }

    #[test]
    fn reads_seed_from_world_gen_settings() {
        // { DataVersion: int, data: { dimensions: {}, generate_structures: byte, seed: long } }
        let mut bytes = named(10, "");
        bytes.extend(named(3, "DataVersion"));
        bytes.extend(5023i32.to_be_bytes());
        bytes.extend(named(10, "data"));
        bytes.extend(named(10, "dimensions"));
        bytes.extend(named(9, "list"));
        bytes.push(8);
        bytes.extend(1i32.to_be_bytes());
        bytes.extend(3u16.to_be_bytes());
        bytes.extend(b"abc");
        bytes.push(0);
        bytes.extend(named(1, "generate_structures"));
        bytes.push(1);
        bytes.extend(named(4, "seed"));
        bytes.extend(1386076246597191718i64.to_be_bytes());
        bytes.push(0);
        bytes.push(0);
        assert_eq!(nbt::seed(&bytes), Some(1386076246597191718));
    }

    #[test]
    fn reads_legacy_random_seed() {
        let mut bytes = named(10, "");
        bytes.extend(named(10, "Data"));
        bytes.extend(named(4, "RandomSeed"));
        bytes.extend((-42i64).to_be_bytes());
        bytes.push(0);
        bytes.push(0);
        assert_eq!(nbt::seed(&bytes), Some(-42));
        assert_eq!(nbt::seed(&bytes[..bytes.len() - 6]), None);
    }
}
