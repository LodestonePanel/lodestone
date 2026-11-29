//! Player directory for Minecraft services.
//!
//! The authoritative data lives in the server's JSON files (`usercache.json`,
//! `ops.json`, `banned-players.json`, `whitelist.json`). Online players come
//! from the console's `list` command. Management actions are ordinary RCON
//! commands, gated by the same `console_command` permission.

use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
};
use axum_extra::extract::cookie::CookieJar;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;

use crate::{
    AppState,
    auth::{ApiError, bad_request, current_user, internal},
    permissions::Permission,
    servers::{ready_container_access, require_permission, server_access},
};

#[derive(Debug, Clone, Serialize)]
pub struct Player {
    name: String,
    uuid: String,
    last_seen: Option<i64>,
    op: bool,
    banned: bool,
    whitelisted: bool,
    online: bool,
}

#[derive(Serialize)]
pub struct PlayersResponse {
    /// Players currently connected to the server.
    online: Vec<Player>,
    /// Everyone else the panel knows about, most recently seen first.
    known: Vec<Player>,
}

#[derive(Deserialize)]
pub struct GamemodeInput {
    gamemode: String,
}

const GAMEMODES: [&str; 4] = ["survival", "creative", "adventure", "spectator"];

fn validate_name(name: &str) -> Result<(), ApiError> {
    if !(3..=16).contains(&name.chars().count())
        || !name
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || ch == '_')
    {
        return Err(bad_request("Enter a valid player name."));
    }
    Ok(())
}

async fn read_json(state: &AppState, container: &str, path: &str) -> Option<Value> {
    let output = state
        .runtime
        .file_command(container, false)
        .args(["cat", "--", path])
        .output()
        .await
        .ok()?;
    if !output.status.success() {
        return None;
    }
    serde_json::from_slice(&output.stdout).ok()
}

fn field(entry: &Value, key: &str) -> String {
    entry
        .get(key)
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_string()
}

fn entries(value: &Value) -> Vec<&Value> {
    value
        .as_array()
        .map(|array| array.iter().collect())
        .unwrap_or_default()
}

fn merge(state: &mut BTreeMap<String, Player>, value: &Value, apply: impl Fn(&mut Player, &Value)) {
    for entry in entries(value) {
        let name = field(entry, "name");
        if name.is_empty() {
            continue;
        }
        let key = name.to_ascii_lowercase();
        let player = state.entry(key).or_insert_with(|| Player {
            name: name.clone(),
            uuid: field(entry, "uuid"),
            last_seen: None,
            op: false,
            banned: false,
            whitelisted: false,
            online: false,
        });
        if player.uuid.is_empty() {
            player.uuid = field(entry, "uuid");
        }
        apply(player, entry);
    }
}

fn online_names(output: &str) -> Vec<String> {
    let Some((_, rest)) = output.split_once("players online:") else {
        return Vec::new();
    };
    rest.split(',')
        .map(str::trim)
        .filter(|name| !name.is_empty())
        .map(str::to_string)
        .collect()
}

async fn list_players(state: &AppState, container: &str) -> Result<PlayersResponse, ApiError> {
    let mut players: BTreeMap<String, Player> = BTreeMap::new();

    if let Some(cache) = read_json(state, container, "/data/usercache.json").await {
        merge(&mut players, &cache, |player, entry| {
            player.last_seen = entry
                .get("lastAccess")
                .and_then(Value::as_i64)
                .map(|value| {
                    // usercache stores milliseconds; older builds used seconds.
                    if value > 1_000_000_000_000 {
                        value / 1000
                    } else {
                        value
                    }
                });
        });
    }
    if let Some(ops) = read_json(state, container, "/data/ops.json").await {
        merge(&mut players, &ops, |player, _| player.op = true);
    }
    if let Some(banned) = read_json(state, container, "/data/banned-players.json").await {
        merge(&mut players, &banned, |player, _| player.banned = true);
    }
    if let Some(whitelist) = read_json(state, container, "/data/whitelist.json").await {
        merge(&mut players, &whitelist, |player, _| {
            player.whitelisted = true
        });
    }

    let mut online = Vec::new();
    if let Ok(output) = state.runtime.rcon(container, "list").await {
        for name in online_names(&output) {
            let key = name.to_ascii_lowercase();
            let player = players.entry(key).or_insert_with(|| Player {
                name: name.clone(),
                uuid: String::new(),
                last_seen: None,
                op: false,
                banned: false,
                whitelisted: false,
                online: false,
            });
            player.online = true;
            online.push(player.clone());
        }
    }

    let mut known: Vec<Player> = players
        .into_values()
        .filter(|player| !player.online)
        .collect();
    known.sort_by_key(|player| std::cmp::Reverse(player.last_seen.unwrap_or(0)));
    Ok(PlayersResponse { online, known })
}

pub async fn list(
    State(state): State<AppState>,
    jar: CookieJar,
    Path(id): Path<i64>,
) -> Result<Json<PlayersResponse>, ApiError> {
    let user = current_user(&state.db, &jar).await?;
    let access = server_access(&state, id, &user).await?;
    require_permission(&access, Permission::FileRead)?;
    let container = &access.row.container_name();
    Ok(Json(list_players(&state, container).await?))
}

async fn run_command(
    state: &AppState,
    jar: &CookieJar,
    id: i64,
    name: &str,
    command: &str,
    action: &str,
) -> Result<(), ApiError> {
    let user = current_user(&state.db, jar).await?;
    let (container, access) = ready_container_access(state, id, &user).await?;
    require_permission(&access, Permission::ConsoleCommand)?;
    validate_name(name)?;

    state
        .runtime
        .rcon(&container, &format!("{command} {name}"))
        .await
        .map_err(|_| internal("The server did not accept that command."))?;
    crate::activity::record(&state.db, id, user.id, action, Some(name)).await;
    Ok(())
}

macro_rules! player_action {
    ($fn_name:ident, $command:literal, $action:literal) => {
        pub async fn $fn_name(
            State(state): State<AppState>,
            jar: CookieJar,
            Path((id, name)): Path<(i64, String)>,
        ) -> Result<StatusCode, ApiError> {
            run_command(&state, &jar, id, &name, $command, $action).await?;
            Ok(StatusCode::NO_CONTENT)
        }
    };
}

player_action!(op, "op", "player_op");
player_action!(deop, "deop", "player_deop");
player_action!(ban, "ban", "player_ban");
player_action!(unban, "pardon", "player_unban");
player_action!(kick, "kick", "player_kick");

pub async fn gamemode(
    State(state): State<AppState>,
    jar: CookieJar,
    Path((id, name)): Path<(i64, String)>,
    Json(input): Json<GamemodeInput>,
) -> Result<StatusCode, ApiError> {
    let mode = input.gamemode.trim().to_ascii_lowercase();
    if !GAMEMODES.contains(&mode.as_str()) {
        return Err(bad_request("Choose a valid gamemode."));
    }
    run_command(
        &state,
        &jar,
        id,
        &name,
        &format!("gamemode {mode}"),
        "player_gamemode",
    )
    .await?;
    Ok(StatusCode::NO_CONTENT)
}
