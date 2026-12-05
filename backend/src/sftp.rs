//! SFTP access to a server's files.
//!
//! Each server can get its own SFTP-only SSH container (see
//! `Runtime::create_sftp`): it mounts nothing but the server's data volume,
//! chrooted, with files owned by the same user as the file manager. It has its
//! own host port (from the node's SFTP port base; `SFTP_PORT_BASE`, default
//! 2022, on the panel's own machine) and follows the server's public/private
//! exposure. The container runs on the server's node.
//!
//! The login is a panel account: its username is the SFTP username and its
//! panel password is the SFTP password. Passwords are only ever stored as a
//! hash, so the panel checks the account password when SFTP is turned on and
//! passes it straight to the container. The password is never stored in the
//! panel database or sent to the browser.

use axum::{
    Json,
    extract::{Path, State},
};
use axum_extra::extract::cookie::CookieJar;
use serde::{Deserialize, Serialize};

use crate::{
    AppState,
    auth::{ApiError, bad_request, conflict, current_user, forbidden, internal, verify_password},
    containers::Runtime,
    permissions::Permission,
    servers::{ServerAccess, ready_container_access},
    services::Exposure,
};

/// Account name used by SFTP containers created before account logins.
const LEGACY_SFTP_USER: &str = "lodestone";
const DEFAULT_SFTP_PORT_BASE: u16 = 2022;

pub(crate) fn sftp_port_base() -> u16 {
    std::env::var("SFTP_PORT_BASE")
        .ok()
        .and_then(|value| value.trim().parse().ok())
        .filter(|port: &u16| *port >= 1024)
        .unwrap_or(DEFAULT_SFTP_PORT_BASE)
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SftpResponse {
    enabled: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    port: Option<u16>,
    /// The panel account whose username and password sign in over SFTP.
    username: String,
    /// False for containers created before SFTP used account logins.
    uses_account_password: bool,
    exposure: Exposure,
    /// Live state of the SFTP container (`running`, …) when enabled.
    #[serde(skip_serializing_if = "Option::is_none")]
    state: Option<String>,
    /// The folder SFTP clients open; the server's files are inside it.
    folder: &'static str,
    /// Host to connect to: the node's public host; empty means the panel's
    /// own host name.
    host: String,
}

#[derive(Debug, Deserialize)]
pub struct SftpInput {
    enabled: bool,
    /// The caller's panel password, needed to turn SFTP on.
    #[serde(default)]
    password: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct SftpPasswordInput {
    password: String,
}

struct StoredSftp {
    port: u16,
    exposure: Exposure,
    /// Account username, or the legacy container's fixed username.
    username: String,
    /// The panel account the container was built with.
    account_id: Option<i64>,
}

async fn stored(state: &AppState, id: i64) -> Result<StoredSftp, ApiError> {
    let (port, exposure, username, account_id): (i64, String, String, Option<i64>) =
        sqlx::query_as(
            "SELECT s.sftp_port, s.exposure,
                    COALESCE(NULLIF(s.sftp_username, ''), $1),
                    s.sftp_user_id
               FROM servers s
              WHERE s.id = $2",
        )
        .bind(LEGACY_SFTP_USER)
        .bind(id)
        .fetch_one(&state.db)
        .await
        .map_err(|_| internal("Could not load the SFTP settings."))?;
    Ok(StoredSftp {
        port: u16::try_from(port).unwrap_or(0),
        exposure: Exposure::parse(&exposure),
        username,
        account_id,
    })
}

async fn response(
    state: &AppState,
    id: i64,
    container: &str,
) -> Result<Json<SftpResponse>, ApiError> {
    let stored = stored(state, id).await?;
    let host: String = sqlx::query_scalar(
        "SELECT n.public_host FROM servers s JOIN nodes n ON n.id = s.node_id WHERE s.id = $1",
    )
    .bind(id)
    .fetch_one(&state.db)
    .await
    .map_err(|_| internal("Could not load the SFTP settings."))?;
    let enabled = stored.port > 0;
    let live = if enabled {
        state
            .runtime
            .state(&Runtime::sftp_container(container))
            .await
    } else {
        None
    };
    Ok(Json(SftpResponse {
        enabled,
        port: enabled.then_some(stored.port),
        uses_account_password: enabled && stored.account_id.is_some(),
        username: stored.username,
        exposure: stored.exposure,
        state: live,
        folder: "/data",
        host,
    }))
}

/// Anyone who may change files may see the SFTP login; only the owner (or
/// creator) may turn it on or off or change the password.
async fn access(
    state: &AppState,
    id: i64,
    jar: &CookieJar,
    manage: bool,
) -> Result<(String, ServerAccess), ApiError> {
    let user = current_user(&state.db, jar).await?;
    let (container, access) = ready_container_access(state, id, &user).await?;
    if !access.has(Permission::FileWrite) {
        return Err(forbidden("You do not have permission to edit files."));
    }
    if manage && !access.can_manage() {
        return Err(forbidden("Only the owner can change SFTP access."));
    }
    Ok((container, access))
}

/// The lowest free SFTP port on the server's node: not a server's port, not
/// another server's SFTP port, and free on that node's host.
async fn next_sftp_port(state: &AppState, node_id: i64) -> Result<u16, ApiError> {
    let node = state
        .runtime
        .node(node_id)
        .ok_or_else(|| internal("The server's node no longer exists."))?;
    let used = crate::nodes::used_ports(state, node_id)
        .await
        .map_err(|_| internal("Could not allocate an SFTP port."))?;
    let node = &node;
    crate::nodes::allocate_port(node.sftp_port_base, &used, |batch| async move {
        node.free_ports(&batch).await
    })
    .await
    .map_err(|error| {
        conflict(format!(
            "Could not check ports on \"{}\": {error}",
            node.name
        ))
    })?
    .ok_or_else(|| internal("No free port is available for SFTP."))
}

/// (Re)create the SFTP container with `password` on `port`.
async fn start(
    state: &AppState,
    id: i64,
    container: &str,
    port: u16,
    exposure: Exposure,
    username: &str,
    password: &str,
) -> Result<(), ApiError> {
    state
        .runtime
        .create_sftp(container, id, port, exposure, username, password)
        .await
        .map_err(|error| {
            eprintln!("Could not start SFTP for server {id}: {error}");
            internal("Could not start the SFTP container.")
        })
}

/// Check `password` against the panel account, so the SFTP login really is
/// that account's password without the plaintext ever being stored in the
/// browser.
async fn check_account_password(
    state: &AppState,
    user_id: i64,
    password: &str,
) -> Result<(), ApiError> {
    if password.is_empty() {
        return Err(bad_request("Enter your Lodestone account password."));
    }
    // SFTP users are written as `name:password:uid:gid`, and the container's
    // user tooling splits that on colons.
    if password.contains(':') || password.chars().any(char::is_control) {
        return Err(bad_request(
            "SFTP cannot use a password containing a colon or control characters. Change your account password, then try again.",
        ));
    }
    let hash: String = sqlx::query_scalar("SELECT password_hash FROM users WHERE id = $1")
        .bind(user_id)
        .fetch_one(&state.db)
        .await
        .map_err(|_| internal("Could not check your password."))?;
    if !verify_password(password, &hash).await? {
        return Err(forbidden("That is not your Lodestone account password."));
    }
    Ok(())
}

/// `GET /v0/servers/{id}/sftp`
pub async fn get(
    State(state): State<AppState>,
    jar: CookieJar,
    Path(id): Path<i64>,
) -> Result<Json<SftpResponse>, ApiError> {
    let (container, _) = access(&state, id, &jar, false).await?;
    response(&state, id, &container).await
}

/// `PUT /v0/servers/{id}/sftp` `{ "enabled": bool, "password"?: string }`.
/// Turning it on needs the caller's panel password.
pub async fn set(
    State(state): State<AppState>,
    jar: CookieJar,
    Path(id): Path<i64>,
    Json(input): Json<SftpInput>,
) -> Result<Json<SftpResponse>, ApiError> {
    let (container, server) = access(&state, id, &jar, true).await?;
    let user = current_user(&state.db, &jar).await?;
    let current = stored(&state, id).await?;

    if input.enabled && current.port == 0 {
        let password = input
            .password
            .filter(|value| !value.is_empty())
            .ok_or_else(|| bad_request("Enter your Lodestone account password to turn on SFTP."))?;
        check_account_password(&state, user.id, &password).await?;
        let port = next_sftp_port(&state, server.row.node_id()).await?;
        // Reserve the port first; the UNIQUE-free check above can race, so a
        // failed start releases it again.
        sqlx::query(
            "UPDATE servers
                SET sftp_port = $1, sftp_password = '', sftp_username = $2, sftp_user_id = $3
              WHERE id = $4",
        )
        .bind(i64::from(port))
        .bind(&user.username)
        .bind(user.id)
        .bind(id)
        .execute(&state.db)
        .await
        .map_err(|_| internal("Could not save the SFTP settings."))?;
        if let Err(error) = start(
            &state,
            id,
            &container,
            port,
            current.exposure,
            &user.username,
            &password,
        )
        .await
        {
            let _ = sqlx::query(
                "UPDATE servers
                    SET sftp_port = 0, sftp_password = '', sftp_username = '', sftp_user_id = NULL
                  WHERE id = $1",
            )
            .bind(id)
            .execute(&state.db)
            .await;
            return Err(error);
        }
        crate::activity::record(
            &state.db,
            id,
            user.id,
            "sftp_enabled",
            Some(&port.to_string()),
        )
        .await;
    } else if !input.enabled && current.port > 0 {
        state
            .runtime
            .remove_sftp(&container)
            .await
            .map_err(|error| {
                eprintln!("Could not stop SFTP for server {id}: {error}");
                internal("Could not stop the SFTP container.")
            })?;
        // Forget the account login while SFTP is off.
        sqlx::query(
            "UPDATE servers
                SET sftp_port = 0, sftp_password = '', sftp_username = '', sftp_user_id = NULL
              WHERE id = $1",
        )
        .bind(id)
        .execute(&state.db)
        .await
        .map_err(|_| internal("Could not save the SFTP settings."))?;
        crate::activity::record(&state.db, id, user.id, "sftp_disabled", None).await;
    }
    response(&state, id, &container).await
}

/// `POST /v0/servers/{id}/sftp/password` `{ "password": string }` — rebuild
/// the login around the caller's current panel password. Open sessions end.
pub async fn rotate_password(
    State(state): State<AppState>,
    jar: CookieJar,
    Path(id): Path<i64>,
    Json(input): Json<SftpPasswordInput>,
) -> Result<Json<SftpResponse>, ApiError> {
    let (container, _) = access(&state, id, &jar, true).await?;
    let user = current_user(&state.db, &jar).await?;
    let current = stored(&state, id).await?;
    if current.port == 0 {
        return Err(conflict("Turn SFTP on first."));
    }
    check_account_password(&state, user.id, &input.password).await?;
    start(
        &state,
        id,
        &container,
        current.port,
        current.exposure,
        &user.username,
        &input.password,
    )
    .await?;
    sqlx::query(
        "UPDATE servers
            SET sftp_password = '', sftp_username = $1, sftp_user_id = $2
          WHERE id = $3",
    )
    .bind(&user.username)
    .bind(user.id)
    .bind(id)
    .execute(&state.db)
    .await
    .map_err(|_| internal("Could not save the SFTP settings."))?;
    crate::activity::record(&state.db, id, user.id, "sftp_password_changed", None).await;
    response(&state, id, &container).await
}
