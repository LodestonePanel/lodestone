//! Player directory for Minecraft services.
//!
//! The authoritative data lives in the server's JSON files (`usercache.json`,
//! `ops.json`, `banned-players.json`, `whitelist.json`). Online players come
//! from the console's `list` command. Management actions are ordinary RCON
//! commands, gated by the same `console_command` permission.

use axum::{
    Json,
    extract::{
        Path, State,
        ws::{Message, WebSocket, WebSocketUpgrade},
    },
    http::{HeaderMap, StatusCode},
    response::Response,
};
use axum_extra::extract::cookie::CookieJar;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{collections::BTreeMap, time::Duration};
use tokio::{
    io::{AsyncBufReadExt, BufReader},
    time::{Instant, sleep, sleep_until},
};

use crate::{
    AppState,
    auth::{ApiError, bad_request, current_user, forbidden, internal},
    permissions::Permission,
    servers::{origin_allowed, ready_container_access, require_permission, server_access},
};

/// Wait this long after a relevant log line so a burst (e.g. a mass kick) only
/// triggers one reload.
const LIVE_DEBOUNCE: Duration = Duration::from_millis(400);
/// Never reload more often than this per connection, so log spam (e.g. chat
/// messages that look like joins) cannot flood the host with `docker exec`s.
const LIVE_MIN_INTERVAL: Duration = Duration::from_secs(2);
/// Resend the list (and re-check access) this often even without log activity.
const LIVE_REFRESH: Duration = Duration::from_secs(30);
/// Upper bound for the player JSON files read into memory.
const MAX_JSON_BYTES: &str = "8388608";
/// Wait before following the log again after the server stopped.
const LIVE_RETRY: Duration = Duration::from_secs(5);

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Player {
    name: String,
    uuid: String,
    last_seen: Option<i64>,
    op: bool,
    banned: bool,
    whitelisted: bool,
    online: bool,
}

#[derive(Serialize, PartialEq)]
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
        .args(["head", "-c", MAX_JSON_BYTES, "--", path])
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

/// Live player list over a WebSocket. Sends the full list right away and again
/// whenever the server log mentions a join, leave, kick, ban, OP or whitelist
/// change, so the page stays in sync with the game and with other admins.
pub async fn live(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<i64>,
    ws: WebSocketUpgrade,
) -> Result<Response, ApiError> {
    if !origin_allowed(&headers) {
        return Err(forbidden("Cross-origin access is not allowed."));
    }
    let user = current_user(&state.db, &jar).await?;
    let access = server_access(&state, id, &user).await?;
    require_permission(&access, Permission::FileRead)?;
    let container = access.row.container_name().to_string();
    Ok(ws.on_upgrade(move |socket| run_live(state, jar, id, container, socket)))
}

/// Whether the session behind a live connection may still read the server,
/// so a logout or revoked access also ends an open feed.
async fn still_allowed(state: &AppState, jar: &CookieJar, id: i64) -> bool {
    let Ok(user) = current_user(&state.db, jar).await else {
        return false;
    };
    server_access(state, id, &user)
        .await
        .is_ok_and(|access| access.has(Permission::FileRead))
}

/// Whether a log line can change the player list. Chat is ignored so players
/// cannot trigger reloads by typing "joined the game".
fn affects_players(line: &str) -> bool {
    let message = line.split_once("]: ").map_or(line, |(_, message)| message);
    if message.starts_with('<') || message.starts_with("[Not Secure]") || message.starts_with("* ")
    {
        return false;
    }
    const MARKERS: [&str; 12] = [
        "joined the game",
        "left the game",
        "lost connection",
        "a server operator",
        "Banned ",
        "Unbanned ",
        "Kicked ",
        "to the whitelist",
        "from the whitelist",
        "Done (",
        "Stopping the server",
        "logged in with entity id",
    ];
    MARKERS.iter().any(|marker| line.contains(marker))
}

/// Send the current list unless it equals the last one sent. Returns `false`
/// when the client is gone.
async fn push(
    state: &AppState,
    container: &str,
    socket: &mut WebSocket,
    last: &mut Option<PlayersResponse>,
) -> bool {
    let Ok(players) = list_players(state, container).await else {
        return true;
    };
    if last.as_ref() == Some(&players) {
        return true;
    }
    let Ok(text) = serde_json::to_string(&players) else {
        return true;
    };
    *last = Some(players);
    socket.send(Message::Text(text.into())).await.is_ok()
}

/// Wait for `duration`, returning `false` if the client disconnects first.
async fn idle(socket: &mut WebSocket, duration: Duration) -> bool {
    let deadline = sleep(duration);
    tokio::pin!(deadline);
    loop {
        tokio::select! {
            () = &mut deadline => return true,
            message = socket.recv() => match message {
                Some(Ok(Message::Close(_)) | Err(_)) | None => return false,
                Some(Ok(_)) => {}
            },
        }
    }
}

async fn run_live(
    state: AppState,
    jar: CookieJar,
    id: i64,
    container: String,
    mut socket: WebSocket,
) {
    let mut last = None;
    let mut last_push = Instant::now();
    loop {
        if !still_allowed(&state, &jar, id).await {
            let _ = socket.send(Message::Close(None)).await;
            return;
        }
        if !push(&state, &container, &mut socket, &mut last).await {
            return;
        }

        // Follow only new log lines; the snapshot above covers the past.
        let Ok(mut child) = state.runtime.follow_logs(&container, 0) else {
            if !idle(&mut socket, LIVE_RETRY).await {
                return;
            }
            continue;
        };
        let (Some(stdout), Some(stderr)) = (child.stdout.take(), child.stderr.take()) else {
            return;
        };
        let mut stdout = BufReader::new(stdout).lines();
        let mut stderr = BufReader::new(stderr).lines();
        let (mut stdout_open, mut stderr_open) = (true, true);
        let mut reload_at: Option<Instant> = None;
        let mut refresh_at = Instant::now() + LIVE_REFRESH;

        while stdout_open || stderr_open {
            let line = tokio::select! {
                line = stdout.next_line(), if stdout_open => match line {
                    Ok(Some(line)) => Some(line),
                    _ => { stdout_open = false; None }
                },
                line = stderr.next_line(), if stderr_open => match line {
                    Ok(Some(line)) => Some(line),
                    _ => { stderr_open = false; None }
                },
                () = sleep_until(reload_at.unwrap_or(refresh_at)) => {
                    if reload_at.take().is_none() && !still_allowed(&state, &jar, id).await {
                        let _ = socket.send(Message::Close(None)).await;
                        return;
                    }
                    refresh_at = Instant::now() + LIVE_REFRESH;
                    last_push = Instant::now();
                    if !push(&state, &container, &mut socket, &mut last).await {
                        return;
                    }
                    None
                },
                message = socket.recv() => match message {
                    Some(Ok(Message::Close(_)) | Err(_)) | None => return,
                    Some(Ok(_)) => None,
                },
            };
            if let Some(line) = line
                && reload_at.is_none()
                && affects_players(&line)
            {
                reload_at =
                    Some((Instant::now() + LIVE_DEBOUNCE).max(last_push + LIVE_MIN_INTERVAL));
            }
        }

        // The log ended: the server stopped or restarts. Show it as empty
        // and follow the log again once it is back.
        if !push(&state, &container, &mut socket, &mut last).await
            || !idle(&mut socket, LIVE_RETRY).await
        {
            return;
        }
    }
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

    let output = state
        .runtime
        .rcon(&container, &format!("{command} {name}"))
        .await
        .map_err(|_| internal("The server did not accept that command."))?;
    if let Some(message) = command_error(&output, name) {
        return Err(bad_request(message));
    }
    crate::activity::record(&state.db, id, user.id, action, Some(name)).await;
    Ok(())
}

/// Turn Minecraft's "soft" failures (the command ran, but did nothing) into a
/// readable error, so adding an unknown or misspelled name does not look like
/// it worked.
fn command_error(output: &str, name: &str) -> Option<String> {
    let output = output.trim();
    if output.contains("does not exist") || output.contains("Couldn't find") {
        return Some(format!("There is no Minecraft account called {name}."));
    }
    if output.contains("No player was found") {
        return Some(format!("{name} has to be online for that."));
    }
    const SOFT_FAILURES: [&str; 5] = [
        "Nothing changed",
        "already whitelisted",
        "not whitelisted",
        "Unknown or incomplete command",
        "Incorrect argument",
    ];
    SOFT_FAILURES
        .iter()
        .any(|marker| output.contains(marker))
        .then(|| output.to_string())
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
player_action!(whitelist, "whitelist add", "player_whitelist");
player_action!(unwhitelist, "whitelist remove", "player_unwhitelist");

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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_online_names() {
        assert_eq!(
            online_names("There are 2 of a max of 20 players online: Steve, Alex"),
            vec!["Steve", "Alex"]
        );
        assert!(online_names("There are 0 of a max of 20 players online:").is_empty());
    }

    #[test]
    fn reports_soft_command_failures() {
        assert_eq!(
            command_error("That player does not exist", "Nobody").as_deref(),
            Some("There is no Minecraft account called Nobody.")
        );
        assert_eq!(
            command_error("No player was found", "Steve").as_deref(),
            Some("Steve has to be online for that.")
        );
        assert!(command_error("Nothing changed. The player is already banned", "Steve").is_some());
        assert!(command_error("Added Steve to the whitelist", "Steve").is_none());
        assert!(command_error("Made Steve a server operator", "Steve").is_none());
    }

    #[test]
    fn detects_player_log_lines() {
        for line in [
            "[12:00:00] [Server thread/INFO]: Steve joined the game",
            "[12:00:00] [Server thread/INFO]: Steve left the game",
            "[12:00:00] [Server thread/INFO]: [Rcon: Made Steve a server operator]",
            "[12:00:00] [Server thread/INFO]: [Rcon: Made Steve no longer a server operator]",
            "[12:00:00] [Server thread/INFO]: [Rcon: Banned Steve: Banned by an operator.]",
            "[12:00:00] [Server thread/INFO]: [Rcon: Unbanned Steve]",
            "[12:00:00] [Server thread/INFO]: Added Steve to the whitelist",
        ] {
            assert!(affects_players(line), "{line}");
        }
        for chat in [
            "[12:00:00] [Server thread/INFO]: <Steve> hello",
            "[12:00:00 INFO]: <Steve> Alex joined the game",
            "[12:00:00 INFO]: [Not Secure] <Steve> Alex left the game",
            "[12:00:00 INFO]: * Steve Banned everyone",
        ] {
            assert!(!affects_players(chat), "{chat}");
        }
    }
}
