//! Podman-only Minecraft panel API with SQLite persistence.
//!
//! Services ("eggs") are TOML files in `services/` at startup, then stored in SQLite.
//! Servers are Podman containers tracked in SQLite. Nodes are registered in SQLite.

#![allow(dead_code)]

mod allocation;
mod db;
mod identity;
mod storage;

use argon2::PasswordVerifier;
use db::auth::{PublicUser, SESSION_SECONDS, iso_plus_seconds, public_user_from_row};
use db::{Database, NodeStore, ServiceStore, initialize_database, node};
use identity::Identity;
use webauthn_rs::prelude::*;

use axum::{
    Extension, Json, Router,
    extract::{Path, Query, Request, State},
    http::{HeaderMap, HeaderValue, Method, StatusCode, header},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, post, put},
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::Row;
use std::{
    collections::BTreeMap,
    env, fs,
    io::Write as _,
    path::PathBuf,
    process::{Command, Stdio},
    sync::Arc,
    time::{SystemTime, UNIX_EPOCH},
};
use tower_http::cors::CorsLayer;

const CONTAINER_PREFIX: &str = "lodestone-";
const DEFAULT_IMAGE: &str = "docker.io/itzg/minecraft-server:latest";
const DEFAULT_CONTAINER_PORT: u16 = 25_565;
const MAX_LIMIT_MIB: u32 = 1_048_576;
const SESSION_COOKIE: &str = "lodestone_session";
const SESSION_MAX_AGE: u64 = 7 * 24 * 60 * 60;

#[derive(Clone)]
struct AppState {
    db: Database,
    identity: Arc<Identity>,
    services_dir: PathBuf,
    local_port: u16,
    webauthn: Arc<Webauthn>,
    /// S3-compatible Garage client for avatar uploads. Optional in dev.
    garage: Arc<storage::GarageClient>,
    /// In-memory single-use challenge storage for registration/authentication ceremonies.
    /// Keyed by session token (the user's panel session cookie value).
    passkey_challenges:
        Arc<std::sync::Mutex<std::collections::HashMap<String, PasskeyCeremonyState>>>,
}

/// Holds the server-side state for an in-progress passkey ceremony (registration or authentication).
#[derive(Clone)]
enum PasskeyCeremonyState {
    Registration(PasskeyRegistration),
    Authentication(PasskeyAuthentication),
    DiscoverableAuthentication(DiscoverableAuthentication),
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Service {
    key: String,
    name: String,
    author: String,
    description: String,
    image: String,
    software: String,
    startup_command: String,
    container_port: u16,
    memory_mb: u32,
    cpu_cores: u32,
    /// Named Docker images offered when creating a server.
    docker_images: Vec<DockerImage>,
    /// Named startup commands (stored but not applied to containers).
    startup_commands: Vec<NamedCommand>,
    source: String,
}

#[derive(Debug, Clone, Deserialize, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct DockerImage {
    name: String,
    image: String,
}

#[derive(Debug, Clone, Deserialize, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct NamedCommand {
    name: String,
    command: String,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct NamedImage {
    name: String,
    image: String,
}

// --- Node types (shared with db/node.rs) ------------------------------------

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ConnectionState {
    Online,
    Offline,
    AuthenticationFailed,
    Unreachable,
    Error,
}

impl ConnectionState {
    pub fn as_str(&self) -> &'static str {
        match self {
            ConnectionState::Online => "online",
            ConnectionState::Offline => "offline",
            ConnectionState::AuthenticationFailed => "authenticationFailed",
            ConnectionState::Unreachable => "unreachable",
            ConnectionState::Error => "error",
        }
    }

    pub fn from_str_opt(s: &str) -> Option<Self> {
        match s {
            "online" => Some(ConnectionState::Online),
            "offline" => Some(ConnectionState::Offline),
            "authenticationFailed" => Some(ConnectionState::AuthenticationFailed),
            "unreachable" => Some(ConnectionState::Unreachable),
            "error" => Some(ConnectionState::Error),
            _ => None,
        }
    }
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NodeInfo {
    pub name: String,
    pub version: String,
    pub platform: String,
    pub arch: String,
    pub podman_available: bool,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NodeConnection {
    pub state: ConnectionState,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub info: Option<NodeInfo>,
}

impl NodeConnection {
    fn offline() -> Self {
        Self {
            state: ConnectionState::Offline,
            message: Some("Connection has not been tested yet.".to_string()),
            info: None,
        }
    }

    fn failed(state: ConnectionState, message: impl Into<String>) -> Self {
        Self {
            state,
            message: Some(message.into()),
            info: None,
        }
    }
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NodePayload {
    pub name: String,
    pub description: String,
    pub url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub key: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PublicNode {
    pub id: String,
    pub name: String,
    pub description: String,
    pub url: String,
    pub connection: NodeConnection,
}

#[derive(Debug, Deserialize)]
struct ServiceFile {
    name: String,
    author: String,
    description: String,
    update_url: Option<String>,
    force_outgoing_ip: Option<bool>,
    file_denylist: Option<Vec<String>>,
    features: Option<Vec<String>>,
    tags: Option<Vec<String>>,
    docker_images: Vec<DockerImageFile>,
    #[serde(default)]
    startup_commands: Vec<StartupCommandFile>,
    #[serde(default)]
    process: ProcessConfig,
    #[serde(default)]
    install: InstallConfig,
    software: Option<String>,
    image: Option<String>,
    startup_command: Option<String>,
    container_port: Option<u16>,
    resources: Option<ResourcesConfig>,
    env: Option<BTreeMap<String, String>>,
}

#[derive(Debug, Deserialize)]
struct DockerImageFile {
    name: String,
    image: String,
}

#[derive(Debug, Deserialize)]
struct StartupCommandFile {
    name: String,
    command: String,
}

#[derive(Debug, Deserialize, Default)]
struct ProcessConfig {
    copy_from: String,
    stop: String,
    start_config: String,
    config_files: String,
    log_config: String,
}

#[derive(Debug, Deserialize, Default)]
struct InstallConfig {
    copy_from: String,
    container: String,
    entry: String,
    script: String,
}

#[derive(Debug, Deserialize, Default)]
struct ResourcesConfig {
    memory_mb: u32,
    cpu_cores: u32,
}

#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct ResourceLimit {
    #[serde(default)]
    mode: LimitMode,
    #[serde(default)]
    value: Option<u32>,
}

#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct SwapLimit {
    #[serde(default)]
    mode: SwapMode,
    #[serde(default)]
    value: Option<u32>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
enum LimitMode {
    #[default]
    Unlimited,
    Limited,
}

impl std::str::FromStr for LimitMode {
    type Err = String;
    fn from_str(s: &str) -> Result<Self, Self::Err> {
        match s {
            "unlimited" => Ok(LimitMode::Unlimited),
            "limited" => Ok(LimitMode::Limited),
            _ => Err(format!("unknown limit mode: {s}")),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
enum SwapMode {
    #[default]
    Unlimited,
    Limited,
    Disabled,
}

impl std::str::FromStr for SwapMode {
    type Err = String;
    fn from_str(s: &str) -> Result<Self, Self::Err> {
        match s {
            "unlimited" => Ok(SwapMode::Unlimited),
            "limited" => Ok(SwapMode::Limited),
            "disabled" => Ok(SwapMode::Disabled),
            _ => Err(format!("unknown swap mode: {s}")),
        }
    }
}

#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct ServerResources {
    #[serde(default)]
    cpu: ResourceLimit,
    #[serde(default)]
    memory: ResourceLimit,
    #[serde(default)]
    disk: ResourceLimit,
    #[serde(default)]
    swap: SwapLimit,
    #[serde(default)]
    oom_killer: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct AllocationInput {
    address: String,
    port: u16,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Server {
    id: String,
    name: String,
    #[serde(default)]
    description: String,
    service_key: String,
    software: String,
    #[serde(default)]
    image: String,
    #[serde(default)]
    image_name: String,
    #[serde(default)]
    node_id: String,
    #[serde(default)]
    node_name: String,
    #[serde(default)]
    address: String,
    port: u16,
    status: String,
    #[serde(default)]
    resources: ServerResources,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateServicePayload {
    key: String,
    source: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateServerPayload {
    name: String,
    #[serde(default)]
    description: String,
    node_id: String,
    service_key: String,
    image_name: String,
    image: String,
    allocation: AllocationInput,
    resources: ServerResources,
}

/// Full creation request sent to the node for validation. The daemon does not
/// create containers remotely.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DaemonValidationPayload {
    name: String,
    image_name: String,
    image: String,
    allocation: AllocationInput,
    resources: ServerResources,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct ServerStats {
    cpu_percent: f64,
    memory_used_mib: f64,
    memory_limit_mib: f64,
    disk_used_mib: f64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct ServerLogs {
    lines: Vec<String>,
}

#[derive(Debug)]
struct ApiError(StatusCode, String);

impl std::fmt::Display for ApiError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}: {}", self.0, self.1)
    }
}

impl std::error::Error for ApiError {}

impl From<String> for ApiError {
    fn from(message: String) -> Self {
        bad_request(message)
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        (self.0, Json(json!({ "error": self.1 }))).into_response()
    }
}

fn bad_request(message: impl Into<String>) -> ApiError {
    ApiError(StatusCode::BAD_REQUEST, message.into())
}

fn not_found(message: impl Into<String>) -> ApiError {
    ApiError(StatusCode::NOT_FOUND, message.into())
}

fn internal(message: impl Into<String>) -> ApiError {
    ApiError(StatusCode::INTERNAL_SERVER_ERROR, message.into())
}

fn unauthorized(message: impl Into<String>) -> ApiError {
    ApiError(StatusCode::UNAUTHORIZED, message.into())
}

fn forbidden(message: impl Into<String>) -> ApiError {
    ApiError(StatusCode::FORBIDDEN, message.into())
}

fn bearer_token(headers: &HeaderMap) -> &str {
    headers
        .get(header::AUTHORIZATION)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.strip_prefix("Bearer "))
        .unwrap_or_default()
}

/// Panel sessions travel in an HttpOnly cookie; bearer tokens remain accepted
/// for API clients and for the daemon identity.
fn cookie_token(headers: &HeaderMap) -> &str {
    headers
        .get(header::COOKIE)
        .and_then(|value| value.to_str().ok())
        .and_then(|cookies| {
            cookies.split(';').find_map(|entry| {
                let (name, value) = entry.trim().split_once('=')?;
                (name == SESSION_COOKIE).then_some(value)
            })
        })
        .unwrap_or_default()
}

fn secure_cookie(headers: &HeaderMap) -> bool {
    if env::var("LODESTONE_COOKIE_SECURE")
        .is_ok_and(|value| value == "1" || value.eq_ignore_ascii_case("true"))
    {
        return true;
    }
    headers
        .get("x-forwarded-proto")
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.split(',').next())
        .is_some_and(|value| value.trim().eq_ignore_ascii_case("https"))
}

fn session_cookie(token: &str, headers: &HeaderMap) -> HeaderValue {
    let secure = if secure_cookie(headers) {
        "; Secure"
    } else {
        ""
    };
    HeaderValue::from_str(&format!(
        "{SESSION_COOKIE}={token}; Path=/; HttpOnly; SameSite=Lax; Max-Age={SESSION_MAX_AGE}{secure}"
    ))
    .unwrap_or_else(|_| HeaderValue::from_static(""))
}

fn cleared_session_cookie(headers: &HeaderMap) -> HeaderValue {
    let secure = if secure_cookie(headers) {
        "; Secure"
    } else {
        ""
    };
    HeaderValue::from_str(&format!(
        "{SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0{secure}"
    ))
    .unwrap_or_else(|_| HeaderValue::from_static(""))
}

fn auth_response(status: StatusCode, user: PublicUser, cookie: HeaderValue) -> Response {
    let mut response = (status, Json(AuthResponse { user })).into_response();
    response.headers_mut().insert(header::SET_COOKIE, cookie);
    response
}

fn authorize(state: &AppState, headers: &HeaderMap) -> Result<(), ApiError> {
    if identity::constant_time_eq(bearer_token(headers), state.identity.key()) {
        Ok(())
    } else {
        Err(unauthorized("Invalid daemon credentials."))
    }
}

fn millis_id(prefix: &str) -> String {
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    format!("{prefix}-{millis}")
}

/// Server ids are plain sequential numbers: the first server is "0", the next
/// "1", and so on. Older `srv-<millis>` ids are ignored so adding a server to
/// an existing store cannot collide with them.
fn next_server_id<'a>(ids: impl Iterator<Item = &'a str>) -> String {
    ids.filter_map(|id| id.parse::<u64>().ok())
        .max()
        .map_or(0, |max| max + 1)
        .to_string()
}

// --- Panel accounts ---------------------------------------------------------

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CredentialsPayload {
    username: String,
    password: String,
}

#[derive(Debug, Deserialize)]
struct CommandPayload {
    command: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct AuthResponse {
    user: PublicUser,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct TotpRequiredResponse {
    totp_required: bool,
    username: String,
}

async fn register(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<CredentialsPayload>,
) -> Result<Response, ApiError> {
    let (user, token) = state
        .db
        .auth()
        .register(&payload.username, &payload.password)
        .await
        .map_err(bad_request)?;
    Ok(auth_response(
        StatusCode::CREATED,
        user,
        session_cookie(&token, &headers),
    ))
}

async fn login(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<CredentialsPayload>,
) -> Result<Response, ApiError> {
    let username = payload.username.trim();
    if username.is_empty() {
        return Err(bad_request("Username is required."));
    }

    // First check if user exists and password is correct (without creating session)
    let user = sqlx::query(
        r#"
        SELECT id, username, password_hash, display_name, email, avatar_key, role, created_at, totp_enabled
        FROM users WHERE LOWER(username) = LOWER(?)
        "#,
    )
    .bind(username)
    .fetch_optional(state.db.pool())
    .await
    .map_err(|e| internal(e.to_string()))?
    .ok_or_else(|| bad_request("Invalid username or password."))?;

    let password_hash: String = user.get("password_hash");
    let parsed = password_hash::phc::PasswordHash::new(&password_hash)
        .map_err(|_| bad_request("Stored password hash is invalid."))?;
    if argon2::Argon2::default()
        .verify_password(payload.password.as_bytes(), &parsed)
        .is_err()
    {
        return Err(bad_request("Invalid username or password."));
    }

    let totp_enabled: i64 = user.get("totp_enabled");
    if totp_enabled == 1 {
        // Return TOTP required response
        let response = Json(TotpRequiredResponse {
            totp_required: true,
            username: user.get("username"),
        });
        return Ok((StatusCode::OK, response).into_response());
    }

    // No TOTP required, create session
    let token = identity::random_hex(32)?;
    let expires_at = iso_plus_seconds(SESSION_SECONDS);
    sqlx::query("INSERT INTO sessions (token, username, expires_at) VALUES (?, ?, ?)")
        .bind(&token)
        .bind(username)
        .bind(&expires_at)
        .execute(state.db.pool())
        .await
        .map_err(|e| internal(e.to_string()))?;

    let public_user = public_user_from_row(&user);

    Ok(auth_response(
        StatusCode::OK,
        public_user,
        session_cookie(&token, &headers),
    ))
}

async fn logout(State(state): State<AppState>, headers: HeaderMap) -> Response {
    let token = cookie_token(&headers);
    let token = if token.is_empty() {
        bearer_token(&headers)
    } else {
        token
    };
    state.db.auth().logout(token).await;
    let mut response = StatusCode::NO_CONTENT.into_response();
    response
        .headers_mut()
        .insert(header::SET_COOKIE, cleared_session_cookie(&headers));
    response
}

async fn me(Extension(user): Extension<PublicUser>) -> Json<PublicUser> {
    Json(user)
}

// --- Passkey (WebAuthn) handlers ----------------------------------------------

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreatePasskeyStartPayload {
    name: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct CreatePasskeyStartResponse {
    challenge: CreationChallengeResponse,
}

async fn create_passkey_start(
    Extension(user): Extension<PublicUser>,
    State(state): State<AppState>,
    Json(payload): Json<CreatePasskeyStartPayload>,
) -> Result<Json<CreatePasskeyStartResponse>, ApiError> {
    let existing = state
        .db
        .passkeys()
        .get_by_username(&user.username)
        .await
        .map_err(|e| internal(e.to_string()))?;
    let exclude_credentials: Vec<CredentialID> =
        existing.iter().map(|pk| pk.cred_id().clone()).collect();

    let user_unique_id = Uuid::parse_str(&user.id).map_err(|_| bad_request("Invalid user ID"))?;

    let (ccr, skr) = state
        .webauthn
        .start_passkey_registration(
            user_unique_id,
            &user.username,
            &payload.name,
            Some(exclude_credentials),
        )
        .map_err(|e| bad_request(format!("WebAuthn registration start failed: {e}")))?;

    // Store the registration state keyed by the user's session token
    let session_token = get_session_token_from_extension(&user);
    state
        .passkey_challenges
        .lock()
        .unwrap()
        .insert(session_token, PasskeyCeremonyState::Registration(skr));

    Ok(Json(CreatePasskeyStartResponse { challenge: ccr }))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreatePasskeyFinishPayload {
    credential: RegisterPublicKeyCredential,
}

async fn create_passkey_finish(
    State(state): State<AppState>,
    Extension(user): Extension<PublicUser>,
    Json(payload): Json<CreatePasskeyFinishPayload>,
) -> Result<StatusCode, ApiError> {
    let session_token = get_session_token_from_extension(&user);
    let ceremony = {
        let mut challenges = state.passkey_challenges.lock().unwrap();
        challenges
            .remove(&session_token)
            .ok_or_else(|| bad_request("No pending passkey registration. Start a new one."))?
    };

    let PasskeyCeremonyState::Registration(skr) = ceremony else {
        return Err(bad_request("Invalid ceremony state"));
    };

    let passkey = state
        .webauthn
        .finish_passkey_registration(&payload.credential, &skr)
        .map_err(|e| bad_request(format!("WebAuthn registration failed: {e}")))?;

    state
        .db
        .passkeys()
        .add(
            &user.username,
            Uuid::parse_str(&user.id).unwrap(),
            &payload.credential.id,
            &passkey,
        )
        .await
        .map_err(|e| internal(e.to_string()))?;

    Ok(StatusCode::CREATED)
}

/// Extract session token from user extension (we don't have it, so use user ID as key)
fn get_session_token_from_extension(user: &PublicUser) -> String {
    format!("user-{}", user.id)
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct ListPasskeysResponse {
    passkeys: Vec<StoredPasskeyInfo>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct StoredPasskeyInfo {
    id: String,
    name: String,
    created_at: String,
}

async fn list_passkeys(
    Extension(user): Extension<PublicUser>,
    State(state): State<AppState>,
) -> Result<Json<ListPasskeysResponse>, ApiError> {
    let passkeys = state
        .db
        .passkeys()
        .list(&user.username)
        .await
        .map_err(|e| internal(e.to_string()))?;
    let passkeys = passkeys
        .into_iter()
        .map(|pk| StoredPasskeyInfo {
            id: pk.id,
            name: pk.name,
            created_at: pk.created_at,
        })
        .collect();
    Ok(Json(ListPasskeysResponse { passkeys }))
}

#[derive(Debug, Deserialize)]
struct DeletePasskeyPath {
    id: String,
}

async fn delete_passkey(
    Extension(user): Extension<PublicUser>,
    State(state): State<AppState>,
    Path(path): Path<DeletePasskeyPath>,
) -> Result<StatusCode, ApiError> {
    // Get the passkey to find its credential ID
    let passkeys = state
        .db
        .passkeys()
        .list(&user.username)
        .await
        .map_err(|e| internal(e.to_string()))?;
    let target = passkeys
        .iter()
        .find(|pk| pk.id == path.id)
        .ok_or_else(|| bad_request("Passkey not found"))?;

    // Parse the stored credential to get the credential ID
    let stored_passkey: Passkey =
        serde_json::from_str(&target.credential).map_err(|e| internal(e.to_string()))?;
    let credential_id = stored_passkey.cred_id().clone();

    state
        .db
        .passkeys()
        .delete(&user.username, &credential_id)
        .await
        .map_err(|e| internal(e.to_string()))?;

    Ok(StatusCode::NO_CONTENT)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LoginPasskeyStartPayload {
    username: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct LoginPasskeyStartResponse {
    challenge: RequestChallengeResponse,
    auth_id: String,
}

async fn login_passkey_start(
    State(state): State<AppState>,
    Json(payload): Json<LoginPasskeyStartPayload>,
) -> Result<Json<LoginPasskeyStartResponse>, ApiError> {
    let username = payload.username.trim();
    if username.is_empty() {
        return Err(bad_request("Username is required."));
    }

    let passkeys = state
        .db
        .passkeys()
        .get_by_username(username)
        .await
        .map_err(|e| internal(e.to_string()))?;
    if passkeys.is_empty() {
        return Err(bad_request("No passkeys registered for this user."));
    }

    let (rcr, ast) = state
        .webauthn
        .start_passkey_authentication(&passkeys)
        .map_err(|e| bad_request(format!("WebAuthn authentication start failed: {e}")))?;

    let auth_id = identity::random_hex(16)?;
    state.passkey_challenges.lock().unwrap().insert(
        format!("login-{auth_id}"),
        PasskeyCeremonyState::Authentication(ast),
    );

    Ok(Json(LoginPasskeyStartResponse {
        challenge: rcr,
        auth_id,
    }))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LoginPasskeyFinishPayload {
    credential: PublicKeyCredential,
    auth_id: String,
}

async fn login_passkey_finish(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<LoginPasskeyFinishPayload>,
) -> Result<Response, ApiError> {
    // Remove the ceremony state before any await so the MutexGuard is not held
    // across await points (which would make the future !Send).
    let ceremony = {
        let mut challenges = state.passkey_challenges.lock().unwrap();
        challenges
            .remove(&format!("login-{}", payload.auth_id))
            .ok_or_else(|| bad_request("No pending passkey authentication. Start a new one."))?
    };

    let PasskeyCeremonyState::Authentication(ast) = ceremony else {
        return Err(bad_request("Invalid ceremony state"));
    };

    let result = state
        .webauthn
        .finish_passkey_authentication(&payload.credential, &ast)
        .map_err(|e| bad_request(format!("WebAuthn authentication failed: {e}")))?;

    // Resolve the user from the user handle embedded in the credential.
    let user_handle = payload
        .credential
        .get_user_unique_id()
        .ok_or_else(|| bad_request("Missing user handle in credential"))?;
    let user_id = Uuid::from_slice(user_handle).map_err(|_| bad_request("Invalid user handle"))?;

    // Refresh the stored passkey if its counter / backup flags changed.
    if let Some(dp) = state
        .db
        .passkeys()
        .get_by_credential_id(result.cred_id())
        .await
        .map_err(|e| internal(e.to_string()))?
        && result.needs_update()
    {
        let mut updated = dp.passkey.clone();
        updated.update_credential(&result);
        state
            .db
            .passkeys()
            .update(&updated)
            .await
            .map_err(|e| internal(e.to_string()))?;
    }

    let row = sqlx::query(
        "SELECT id, username, display_name, email, avatar_key, role, created_at, totp_enabled FROM users WHERE id = ?"
    )
    .bind(user_id.to_string())
    .fetch_optional(state.db.pool())
    .await
    .map_err(|e| internal(e.to_string()))?
    .ok_or_else(|| unauthorized("User not found"))?;

    let username: String = row.get("username");
    let totp_enabled: i64 = row.get("totp_enabled");

    if totp_enabled == 1 {
        // Return TOTP required response
        let response = Json(TotpRequiredResponse {
            totp_required: true,
            username: username.clone(),
        });
        return Ok((StatusCode::OK, response).into_response());
    }

    let user = public_user_from_row(&row);

    let token = identity::random_hex(32)?;
    let expires_at = iso_plus_seconds(SESSION_SECONDS);
    sqlx::query("INSERT INTO sessions (token, username, expires_at) VALUES (?, ?, ?)")
        .bind(&token)
        .bind(&username)
        .bind(&expires_at)
        .execute(state.db.pool())
        .await
        .map_err(|e| internal(e.to_string()))?;

    Ok(auth_response(
        StatusCode::OK,
        user,
        session_cookie(&token, &headers),
    ))
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct LoginDiscoverableStartResponse {
    challenge: RequestChallengeResponse,
    auth_id: String,
}

async fn login_discoverable_start(
    State(state): State<AppState>,
) -> Result<Json<LoginDiscoverableStartResponse>, ApiError> {
    let (rcr, ast) = state
        .webauthn
        .start_discoverable_authentication()
        .map_err(|e| {
            bad_request(format!(
                "WebAuthn discoverable authentication start failed: {e}"
            ))
        })?;

    let auth_id = identity::random_hex(16)?;
    state.passkey_challenges.lock().unwrap().insert(
        format!("discoverable-{auth_id}"),
        PasskeyCeremonyState::DiscoverableAuthentication(ast),
    );

    Ok(Json(LoginDiscoverableStartResponse {
        challenge: rcr,
        auth_id,
    }))
}

async fn login_discoverable_finish(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<LoginPasskeyFinishPayload>,
) -> Result<Response, ApiError> {
    let ceremony = {
        let mut challenges = state.passkey_challenges.lock().unwrap();
        challenges
            .remove(&format!("discoverable-{}", payload.auth_id))
            .ok_or_else(|| {
                bad_request("No pending discoverable authentication. Start a new one.")
            })?
    };

    let PasskeyCeremonyState::DiscoverableAuthentication(ast) = ceremony else {
        return Err(bad_request("Invalid ceremony state"));
    };

    let (user_id, credential_id) = state
        .webauthn
        .identify_discoverable_authentication(&payload.credential)
        .map_err(|e| bad_request(format!("Failed to identify credential: {e}")))?;

    let dp = state
        .db
        .passkeys()
        .get_by_credential_id(credential_id)
        .await
        .map_err(|e| internal(e.to_string()))?
        .ok_or_else(|| unauthorized("Credential not found"))?;

    let result = state
        .webauthn
        .finish_discoverable_authentication_v2(&payload.credential, ast, dp.passkey.clone())
        .map_err(|e| bad_request(format!("WebAuthn authentication failed: {e}")))?;

    if result.needs_update() {
        let mut updated = dp.passkey.clone();
        updated.update_credential(&result);
        state
            .db
            .passkeys()
            .update(&updated)
            .await
            .map_err(|e| internal(e.to_string()))?;
    }

    let row = sqlx::query(
        "SELECT id, username, display_name, email, avatar_key, role, created_at, totp_enabled FROM users WHERE id = ?"
    )
    .bind(user_id.to_string())
    .fetch_optional(state.db.pool())
    .await
    .map_err(|e| internal(e.to_string()))?
    .ok_or_else(|| unauthorized("User not found"))?;

    let username: String = row.get("username");
    let totp_enabled: i64 = row.get("totp_enabled");

    if totp_enabled == 1 {
        // Return TOTP required response
        let response = Json(TotpRequiredResponse {
            totp_required: true,
            username: username.clone(),
        });
        return Ok((StatusCode::OK, response).into_response());
    }

    let user = public_user_from_row(&row);

    let token = identity::random_hex(32)?;
    let expires_at = iso_plus_seconds(SESSION_SECONDS);
    sqlx::query("INSERT INTO sessions (token, username, expires_at) VALUES (?, ?, ?)")
        .bind(&token)
        .bind(&username)
        .bind(&expires_at)
        .execute(state.db.pool())
        .await
        .map_err(|e| internal(e.to_string()))?;

    Ok(auth_response(
        StatusCode::OK,
        user,
        session_cookie(&token, &headers),
    ))
}

// --- TOTP (Authenticator App) handlers ------------------------------------------

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct TotpSetupResponse {
    secret: String,
    uri: String,
    qr_code_base64: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct TotpEnablePayload {
    secret: String,
    code: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct TotpVerifyPayload {
    code: String,
}

async fn totp_setup(
    Extension(user): Extension<PublicUser>,
    State(state): State<AppState>,
) -> Result<Json<TotpSetupResponse>, ApiError> {
    let setup = state
        .db
        .totp()
        .setup(&user.username)
        .await
        .map_err(|e| internal(e.to_string()))?;

    Ok(Json(TotpSetupResponse {
        secret: setup.secret,
        uri: setup.uri,
        qr_code_base64: setup.qr_code_base64,
    }))
}

async fn totp_enable(
    Extension(user): Extension<PublicUser>,
    State(state): State<AppState>,
    Json(payload): Json<TotpEnablePayload>,
) -> Result<StatusCode, ApiError> {
    // Verify the code before enabling
    let secret = totp_rs::Secret::try_from_base32(&payload.secret)
        .map_err(|e| bad_request(format!("Invalid secret: {e}")))?;
    let totp = totp_rs::Builder::new()
        .with_algorithm(totp_rs::Algorithm::SHA1)
        .with_digits(6)
        .with_step_duration(30)
        .with_skew(1)
        .with_secret(secret)
        .build()
        .map_err(|e| bad_request(format!("TOTP init failed: {e}")))?;

    if totp.check_current(&payload.code).is_none() {
        return Err(bad_request("Invalid TOTP code."));
    }

    state
        .db
        .totp()
        .enable(&user.username, &payload.secret)
        .await
        .map_err(|e| internal(e.to_string()))?;

    Ok(StatusCode::NO_CONTENT)
}

async fn totp_disable(
    Extension(user): Extension<PublicUser>,
    State(state): State<AppState>,
    Json(payload): Json<TotpVerifyPayload>,
) -> Result<StatusCode, ApiError> {
    // Verify the code before disabling
    let valid = state
        .db
        .totp()
        .verify(&user.username, &payload.code)
        .await
        .map_err(|e| internal(e.to_string()))?;

    if !valid {
        return Err(bad_request("Invalid TOTP code."));
    }

    state
        .db
        .totp()
        .disable(&user.username)
        .await
        .map_err(|e| internal(e.to_string()))?;

    Ok(StatusCode::NO_CONTENT)
}

async fn totp_status(
    Extension(user): Extension<PublicUser>,
    State(state): State<AppState>,
) -> Result<Json<db::totp::TotpStatus>, ApiError> {
    let status = state
        .db
        .totp()
        .get_status(&user.username)
        .await
        .map_err(|e| internal(e.to_string()))?;

    Ok(Json(status))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct TotpLoginVerifyPayload {
    username: String,
    code: String,
}

async fn totp_login_verify(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<TotpLoginVerifyPayload>,
) -> Result<Response, ApiError> {
    let username = payload.username.trim();
    if username.is_empty() {
        return Err(bad_request("Username is required."));
    }

    let valid = state
        .db
        .totp()
        .verify(username, &payload.code)
        .await
        .map_err(|e| internal(e.to_string()))?;

    if !valid {
        return Err(bad_request("Invalid TOTP code."));
    }

    // TOTP verified, create session
    let row = sqlx::query(
        "SELECT id, username, display_name, email, avatar_key, role, created_at FROM users WHERE LOWER(username) = LOWER(?)"
    )
    .bind(username)
    .fetch_optional(state.db.pool())
    .await
    .map_err(|e| internal(e.to_string()))?
    .ok_or_else(|| unauthorized("User not found"))?;

    let username: String = row.get("username");
    let user = public_user_from_row(&row);

    let token = identity::random_hex(32)?;
    let expires_at = iso_plus_seconds(SESSION_SECONDS);
    sqlx::query("INSERT INTO sessions (token, username, expires_at) VALUES (?, ?, ?)")
        .bind(&token)
        .bind(&username)
        .bind(&expires_at)
        .execute(state.db.pool())
        .await
        .map_err(|e| internal(e.to_string()))?;

    Ok(auth_response(
        StatusCode::OK,
        user,
        session_cookie(&token, &headers),
    ))
}

// --- Profile handlers ---------------------------------------------------------

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct UpdateProfilePayload {
    display_name: String,
    username: String,
    email: String,
}

async fn update_profile(
    Extension(user): Extension<PublicUser>,
    State(state): State<AppState>,
    Json(payload): Json<UpdateProfilePayload>,
) -> Result<Json<PublicUser>, ApiError> {
    let updated = state
        .db
        .auth()
        .update_profile(&user.id, &payload.display_name, &payload.username, &payload.email)
        .await
        .map_err(bad_request)?;
    Ok(Json(updated))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ChangePasswordPayload {
    current_password: String,
    new_password: String,
}

async fn change_password(
    Extension(user): Extension<PublicUser>,
    State(state): State<AppState>,
    Json(payload): Json<ChangePasswordPayload>,
) -> Result<StatusCode, ApiError> {
    state
        .db
        .auth()
        .update_password(&user.id, &payload.current_password, &payload.new_password)
        .await
        .map_err(bad_request)?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct UploadAvatarPayload {
    /// Square PNG bytes from the cropper, encoded as base64.
    data: String,
}

/// Re-encode an uploaded avatar as a small, square AVIF image.
fn encode_avatar(bytes: &[u8]) -> Result<Vec<u8>, ApiError> {
    use image::ImageEncoder as _;

    let image = image::load_from_memory(bytes)
        .map_err(|e| bad_request(format!("Unsupported image: {e}")))?;
    let (width, height) = (image.width(), image.height());
    let side = width.min(height);
    let cropped = image::imageops::crop_imm(&image, (width - side) / 2, (height - side) / 2, side, side).to_image();
    let resized = image::imageops::resize(&cropped, 256, 256, image::imageops::FilterType::Lanczos3);
    let image = image::DynamicImage::ImageRgba8(resized);

    let mut avif = Vec::new();
    image::codecs::avif::AvifEncoder::new_with_speed_quality(&mut avif, 4, 80)
        .write_image(image.as_bytes(), 256, 256, image::ExtendedColorType::Rgba8)
        .map_err(|e| internal(format!("Could not encode avatar: {e}")))?;
    Ok(avif)
}

async fn upload_avatar(
    Extension(user): Extension<PublicUser>,
    State(state): State<AppState>,
    Json(payload): Json<UploadAvatarPayload>,
) -> Result<Json<PublicUser>, ApiError> {
    state.garage.ensure_configured().map_err(bad_request)?;

    use base64::Engine as _;
    let data = payload.data.trim();
    let encoded = data
        .split_once(',')
        .filter(|(prefix, _)| prefix.starts_with("data:") && prefix.contains(";base64"))
        .map_or(data, |(_, value)| value);
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(encoded)
        .map_err(|e| bad_request(format!("Invalid image data: {e}")))?;
    if bytes.is_empty() || bytes.len() > 5 * 1024 * 1024 {
        return Err(bad_request("Image must be between 1 byte and 5 MiB."));
    }

    // Decode, centre-crop, downscale and re-encode as AVIF so we never store
    // arbitrary bytes as an avatar.
    let avif = encode_avatar(&bytes)?;
    let key = format!("{}.avif", user.id);

    // Clean up the previous version, including avatars stored before the AVIF switch.
    for old in [format!("{}.avif", user.id), format!("{}.png", user.id)] {
        if old != key {
            let _ = state.garage.delete_object(&old).await;
        }
    }
    state
        .garage
        .put_object(&key, "image/avif", &avif)
        .await
        .map_err(bad_request)?;

    let updated = state
        .db
        .auth()
        .set_avatar_key(&user.id, &key)
        .await
        .map_err(bad_request)?;
    Ok(Json(updated))
}

async fn delete_avatar(
    Extension(user): Extension<PublicUser>,
    State(state): State<AppState>,
) -> Result<StatusCode, ApiError> {
    state.garage.ensure_configured().map_err(bad_request)?;
    if state
        .db
        .auth()
        .avatar_key_by_id(&user.id)
        .await
        .map_err(internal)?
        .is_some()
    {
        for key in [format!("{}.avif", user.id), format!("{}.png", user.id)] {
            let _ = state.garage.delete_object(&key).await;
        }
        state
            .db
            .auth()
            .set_avatar_key(&user.id, "")
            .await
            .map_err(internal)?;
    }
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Debug, Deserialize)]
struct AvatarPath {
    id: String,
}

async fn get_avatar(
    State(state): State<AppState>,
    Path(path): Path<AvatarPath>,
) -> Result<Response, ApiError> {
    state.garage.ensure_configured().map_err(bad_request)?;
    let key = state
        .db
        .auth()
        .avatar_key_by_id(&path.id)
        .await
        .map_err(internal)?
        .ok_or_else(|| not_found("No avatar for this user."))?;

    let (bytes, content_type) = state
        .garage
        .get_object(&key)
        .await
        .map_err(not_found)?;

    Ok((
        StatusCode::OK,
        [(header::CONTENT_TYPE, HeaderValue::from_str(&content_type).unwrap_or_else(|_| HeaderValue::from_static("image/avif")))],
        bytes,
    )
        .into_response())
}

/// Every panel route except login/register/health requires a session token.
/// Daemon routes authenticate with the daemon identity instead.
/// Passkey login endpoints are public; registration/management require a session.
/// TOTP setup/management endpoints require a session.
/// TOTP verify during login is public.
async fn require_auth(
    State(state): State<AppState>,
    mut request: Request,
    next: Next,
) -> Result<Response, ApiError> {
    let path = request.uri().path().to_string();
    if matches!(
        path.as_str(),
        "/api/health"
            | "/api/auth/login"
            | "/api/auth/register"
            | "/api/auth/passkeys/login/start"
            | "/api/auth/passkeys/login/finish"
            | "/api/auth/passkeys/login/discoverable/start"
            | "/api/auth/passkeys/login/discoverable/finish"
            | "/api/auth/totp/verify"
    ) {
        return Ok(next.run(request).await);
    }
    // Avatars are public images referenced by <img> tags (no cookie needed).
    if path.starts_with("/api/avatars/") {
        return Ok(next.run(request).await);
    }
    if path.starts_with("/api/daemon/") {
        let token = bearer_token(request.headers()).to_string();
        if !identity::constant_time_eq(&token, state.identity.key()) {
            return Err(unauthorized("Invalid daemon credentials."));
        }
        return Ok(next.run(request).await);
    }

    let cookie = cookie_token(request.headers());
    let token = if cookie.is_empty() {
        bearer_token(request.headers())
    } else {
        cookie
    };
    let user = state
        .db
        .auth()
        .authenticate(token)
        .await
        .ok_or_else(|| unauthorized("Authentication required."))?;
    let method = request.method().clone();
    if admin_only(&path, &method) && user.role != "admin" {
        return Err(forbidden("Administrator access required."));
    }
    request.extensions_mut().insert(user);
    Ok(next.run(request).await)
}

fn admin_only(path: &str, method: &Method) -> bool {
    if method == Method::GET || method == Method::HEAD || method == Method::OPTIONS {
        return false;
    }
    path == "/api/services"
        || path.starts_with("/api/services/")
        || path == "/api/nodes"
        || path.starts_with("/api/nodes/")
        || (path.starts_with("/api/servers/") && path.ends_with("/delete"))
        || (path.starts_with("/api/servers/") && path.ends_with("/suspend"))
        || (path.starts_with("/api/servers/") && path.ends_with("/resume"))
}

// --- Health -----------------------------------------------------------------

async fn health() -> Json<Value> {
    Json(json!({ "ok": true }))
}

// --- Shells -----------------------------------------------------------------

async fn list_shells() -> Json<Vec<String>> {
    #[cfg(unix)]
    let shells = vec!["/bin/bash".to_string(), "/bin/sh".to_string()];
    #[cfg(windows)]
    let shells = vec!["cmd.exe".to_string(), "powershell.exe".to_string()];
    Json(shells)
}

// --- Services ---------------------------------------------------------------

async fn list_services(State(state): State<AppState>) -> Json<Vec<Service>> {
    Json(state.db.services().list().await)
}

fn service_from_file(key: String, source: String, file: ServiceFile) -> Result<Service, String> {
    let software = file.software.unwrap_or_default();
    let image = file.image.unwrap_or_else(|| DEFAULT_IMAGE.to_string());
    let startup_command = file.startup_command.unwrap_or_default();
    let container_port = file.container_port.unwrap_or(DEFAULT_CONTAINER_PORT);
    let memory_mb = file.resources.as_ref().map(|r| r.memory_mb).unwrap_or(0);
    let cpu_cores = file.resources.as_ref().map(|r| r.cpu_cores).unwrap_or(0);

    let docker_images = if file.docker_images.is_empty() {
        vec![DockerImage {
            name: "Default".to_string(),
            image: image.clone(),
        }]
    } else {
        file.docker_images
            .into_iter()
            .map(|img| DockerImage {
                name: img.name,
                image: img.image,
            })
            .collect()
    };

    let startup_commands = if file.startup_commands.is_empty() {
        vec![]
    } else {
        file.startup_commands
            .into_iter()
            .map(|cmd| NamedCommand {
                name: cmd.name,
                command: cmd.command,
            })
            .collect()
    };

    Ok(Service {
        key,
        name: file.name,
        author: file.author,
        description: file.description,
        image,
        software,
        startup_command,
        container_port,
        memory_mb,
        cpu_cores,
        docker_images,
        startup_commands,
        source,
    })
}

async fn create_service(
    State(state): State<AppState>,
    Json(payload): Json<CreateServicePayload>,
) -> Result<Json<Service>, ApiError> {
    let key = payload.key.trim();
    if key.is_empty()
        || key.len() > 64
        || !key
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-' || c == '_')
    {
        return Err(bad_request(
            "Key must be 1-64 lowercase letters, digits, '-' or '_'.",
        ));
    }
    let file: ServiceFile = toml::from_str(&payload.source)
        .map_err(|error| bad_request(format!("Invalid TOML:\n{error}")))?;
    let service = service_from_file(key.to_string(), payload.source, file)?;

    ServiceStore::create(state.db.pool(), &service)
        .await
        .map_err(|e| internal(e.to_string()))?;

    Ok(Json(service))
}

async fn update_service(
    State(state): State<AppState>,
    Path(key): Path<String>,
    Json(payload): Json<CreateServicePayload>,
) -> Result<Json<Service>, ApiError> {
    let file: ServiceFile = toml::from_str(&payload.source)
        .map_err(|error| bad_request(format!("Invalid TOML:\n{error}")))?;
    let service = service_from_file(key, payload.source, file)?;

    state
        .db
        .services()
        .update(&service.key, &service)
        .await
        .map_err(|e| internal(e.to_string()))?;

    Ok(Json(service))
}

async fn delete_service(
    State(state): State<AppState>,
    Path(key): Path<String>,
) -> Result<StatusCode, ApiError> {
    state.db.services().delete(&key).await.map_err(|e| {
        if e.contains("used by a server") {
            ApiError(StatusCode::CONFLICT, e)
        } else {
            internal(e)
        }
    })?;
    Ok(StatusCode::NO_CONTENT)
}

// --- Nodes ------------------------------------------------------------------

async fn list_nodes(State(state): State<AppState>) -> Json<Vec<PublicNode>> {
    Json(state.db.nodes().list().await)
}

async fn create_node(
    State(state): State<AppState>,
    Json(payload): Json<NodePayload>,
) -> Result<Json<PublicNode>, ApiError> {
    let id = millis_id("node");
    NodeStore::validate_url(&payload.url, state.local_port).await?;
    let node = state
        .db
        .nodes()
        .add(&id, &payload)
        .await
        .map_err(bad_request)?;
    Ok(Json(node))
}

async fn update_node(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(payload): Json<NodePayload>,
) -> Result<Json<PublicNode>, ApiError> {
    NodeStore::validate_url(&payload.url, state.local_port).await?;
    let node = state.db.nodes().update(&id, &payload).await.map_err(|e| {
        if e.contains("not found") {
            not_found(e)
        } else {
            bad_request(e)
        }
    })?;
    Ok(Json(node))
}

async fn delete_node(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<StatusCode, ApiError> {
    state.db.nodes().remove(&id).await.map_err(|e| {
        if e.contains("used by a server") {
            ApiError(StatusCode::CONFLICT, e)
        } else {
            internal(e)
        }
    })?;
    Ok(StatusCode::NO_CONTENT)
}

async fn test_node(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<NodeConnection>, ApiError> {
    let node = state
        .db
        .nodes()
        .get(&id)
        .await
        .ok_or_else(|| not_found("No such node."))?;

    // Get the stored key for authentication
    let stored_key: Option<String> = sqlx::query_scalar("SELECT key FROM nodes WHERE id = ?")
        .bind(&id)
        .fetch_optional(state.db.pool())
        .await
        .map_err(|e| internal(e.to_string()))?;

    let stored_node = node::StoredNode {
        id: node.id.clone(),
        name: node.name.clone(),
        description: node.description.clone(),
        url: node.url.clone(),
        key: stored_key.unwrap_or_default(),
    };

    let connection = node::test_connection(&stored_node).await;
    state.db.nodes().record_state(&id, connection.clone()).await;
    Ok(Json(connection))
}

// --- Server creation --------------------------------------------------------

fn validate_resources(resources: &ServerResources) -> Result<(), ApiError> {
    if let Some(v) = resources.cpu.value
        && !(1..=100).contains(&v)
    {
        return Err(bad_request("CPU percentage must be between 1 and 100."));
    }
    if resources.memory.mode == LimitMode::Limited && resources.memory.value.is_none() {
        return Err(bad_request("Memory limit must have a value."));
    }
    if resources.disk.mode == LimitMode::Limited && resources.disk.value.is_none() {
        return Err(bad_request("Disk limit must have a value."));
    }
    if resources.swap.mode == SwapMode::Limited && resources.swap.value.is_none() {
        return Err(bad_request("Swap limit must have a value."));
    }
    if resources.swap.mode == SwapMode::Disabled && resources.swap.value.is_some() {
        return Err(bad_request("Swap disabled must not have a value."));
    }
    Ok(())
}

async fn list_servers(State(state): State<AppState>) -> Json<Vec<Server>> {
    let mut servers = state.db.servers().list().await;
    // Update status from Podman
    for server in &mut servers {
        server.status = container_status(&server.id);
    }
    Json(servers)
}

async fn get_server(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<Server>, ApiError> {
    let server = state
        .db
        .servers()
        .get(&id)
        .await
        .ok_or_else(|| not_found("No such server."))?;
    Ok(Json(server))
}

async fn server_stats(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<ServerStats>, ApiError> {
    let exists = state.db.servers().get(&id).await.is_some();
    if !exists {
        return Err(not_found("No such server."));
    }
    Ok(Json(collect_server_stats(&id)))
}

async fn server_logs(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<ServerLogs>, ApiError> {
    let exists = state.db.servers().get(&id).await.is_some();
    if !exists {
        return Err(not_found("No such server."));
    }
    let lines = podman(&["logs", "--tail", "200", &container_name(&id)])
        .unwrap_or_default()
        .lines()
        .map(str::to_string)
        .collect();
    Ok(Json(ServerLogs { lines }))
}

/// Send a line to a container's console by writing to PID 1's stdin.
///
/// Servers are created with `-i`, so stdin stays open; a shell running inside
/// the container can forward our input to `/proc/1/fd/0`. This avoids a
/// long-lived attach process and keeps commands stateless.
async fn server_command(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(payload): Json<CommandPayload>,
) -> Result<StatusCode, ApiError> {
    let command = payload.command.trim().replace(['\r', '\n'], " ");
    if command.is_empty() || command.len() > 256 {
        return Err(bad_request("Commands must be 1–256 characters."));
    }

    let server = state
        .db
        .servers()
        .get(&id)
        .await
        .ok_or_else(|| not_found("No such server."))?;
    let node = state
        .db
        .nodes()
        .get(&server.node_id)
        .await
        .ok_or_else(|| bad_request("Unknown node."))?;
    if !node::is_local_node(&node.url, state.local_port) {
        return Err(bad_request(
            "Remote console support is not implemented yet.",
        ));
    }

    let status = container_status(&id);
    if status != "running" && status != "starting" && status != "restarting" {
        return Err(bad_request(
            "The server must be running to use the console.",
        ));
    }

    let container = container_name(&id);
    // `podman run -d` without `-i` gives PID 1 `/dev/null` as stdin, so writes
    // silently disappear. With `-i` it is an anonymous pipe (`pipe:[...]`).
    // `readlink` distinguishes the two; older `/proc` checks did not.
    if podman(&["exec", &container, "readlink", "/proc/1/fd/0"])
        .map(|target| target.trim() == "/dev/null")
        .unwrap_or(false)
    {
        return Err(bad_request(
            "This server was created without an interactive console. Recreate it to send commands.",
        ));
    }

    let mut child = Command::new("podman")
        .args(["exec", "-i", &container, "sh", "-c", "cat > /proc/1/fd/0"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| internal(error.to_string()))?;
    // If the container was started without `-i` its PID 1 has no readable
    // stdin, so the write (or the exec itself) fails. Report that clearly
    // instead of guessing from /proc, which lies for anonymous pipes.
    if let Some(mut stdin) = child.stdin.take() {
        let _ = writeln!(stdin, "{command}");
    }
    let output = child
        .wait_with_output()
        .map_err(|error| internal(error.to_string()))?;
    if !output.status.success() {
        return Err(bad_request(
            "This server was created without an interactive console. Recreate it to send commands.",
        ));
    }
    Ok(StatusCode::NO_CONTENT)
}

// --- Server file handlers -------------------------------------------------------

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ListFilesQuery {
    #[serde(default = "default_files_path")]
    path: String,
}

fn default_files_path() -> String {
    "/data".to_string()
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct FileEntry {
    name: String,
    path: String,
    is_directory: bool,
    size: u64,
}

async fn list_server_files(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Query(query): Query<ListFilesQuery>,
) -> Result<Json<Vec<FileEntry>>, ApiError> {
    let _ = state;
    validate_file_path(&query.path)?;
    let container = container_name(&id);

    let output = if container_status(&id) == "running" {
        podman(&[
            "exec",
            &container,
            "find",
            &query.path,
            "-maxdepth",
            "1",
            "-mindepth",
            "1",
            "-exec",
            "stat",
            "-c",
            "%F\t%s\t%n",
            "{}",
            "+",
        ])
        .map_err(|e| internal(format!("Could not list files: {e}")))?
    } else {
        let temp_dir = std::env::temp_dir().join(format!("lodestone-files-{id}"));
        let _ = std::fs::remove_dir_all(&temp_dir);
        std::fs::create_dir_all(&temp_dir).map_err(|e| e.to_string())?;
        podman(&[
            "cp",
            &format!("{container}:{path}", path = query.path),
            temp_dir.to_str().unwrap(),
        ])
        .map_err(|e| internal(format!("Could not list files: {e}")))?;
        let output = std::process::Command::new("find")
            .args([
                temp_dir.to_str().unwrap(),
                "-maxdepth",
                "1",
                "-mindepth",
                "1",
                "-exec",
                "stat",
                "-c",
                "%F\t%s\t%n",
                "{}",
                "+",
            ])
            .output()
            .map_err(|e| internal(format!("Could not list files: {e}")))?;
        String::from_utf8_lossy(&output.stdout).trim().to_string()
    };

    let mut entries = Vec::new();
    for line in output.lines() {
        let mut parts = line.splitn(3, '\t');
        let file_type = parts.next().unwrap_or("");
        let size = parts.next().unwrap_or("0").trim().parse::<u64>().unwrap_or(0);
        let path = parts.next().unwrap_or("");
        let name = path.rsplit('/').next().unwrap_or("");
        if name.is_empty() {
            continue;
        }
        let is_directory = file_type == "directory";
        entries.push(FileEntry {
            name: name.to_string(),
            path: path.to_string(),
            is_directory,
            size: if is_directory { 0 } else { size },
        });
    }
    entries.sort_by(|a, b| {
        b.is_directory
            .cmp(&a.is_directory)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    Ok(Json(entries))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SaveFilePayload {
    content: String,
}

async fn get_server_file(
    State(_state): State<AppState>,
    Path((id, path)): Path<(String, String)>,
) -> Result<Json<Value>, ApiError> {
    let container = container_name(&id);
    let path = percent_decode(&path);
    validate_file_path(&path)?;

    let output = if container_status(&id) == "running" {
        podman(&["exec", &container, "cat", &path])
            .map_err(|e| internal(format!("Could not read file: {e}")))?
    } else {
        // Container stopped: copy the file to stdout via podman cp.
        podman(&["cp", &format!("{container}:{path}"), "-"])
            .map_err(|e| internal(format!("Could not read file: {e}")))?
    };

    Ok(Json(json!({ "content": output })))
}

async fn save_server_file(
    State(_state): State<AppState>,
    Path((id, path)): Path<(String, String)>,
    Json(payload): Json<SaveFilePayload>,
) -> Result<StatusCode, ApiError> {
    let container = container_name(&id);
    let path = percent_decode(&path);
    validate_file_path(&path)?;

    let content = payload.content.into_bytes();
    if container_status(&id) == "running" {
        let mut child = Command::new("podman")
            .args(["exec", "-i", &container, "sh", "-c", &format!("cat > \"{}\"", path)])
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|e| internal(e.to_string()))?;
        if let Some(mut stdin) = child.stdin.take() {
            use std::io::Write as _;
            stdin.write_all(&content).map_err(|e| internal(e.to_string()))?;
        }
        let output = child
            .wait_with_output()
            .map_err(|e| internal(e.to_string()))?;
        if !output.status.success() {
            return Err(bad_request("Could not write file."));
        }
    } else {
        // Container stopped: stage a temp file and copy it into the container.
        let temp_path = std::env::temp_dir().join(format!("lodestone-file-{id}", id = path.replace('/', "_")));
        std::fs::write(&temp_path, &content).map_err(|e| internal(e.to_string()))?;
        podman(&["cp", temp_path.to_str().unwrap(), &format!("{container}:{path}")])
            .map_err(|e| internal(format!("Could not write file: {e}")))?;
    }
    Ok(StatusCode::NO_CONTENT)
}

fn validate_file_path(path: &str) -> Result<(), ApiError> {
    if path.contains("..") {
        return Err(bad_request("Path traversal is not allowed."));
    }
    if path.is_empty() {
        return Err(bad_request("Path is required."));
    }
    Ok(())
}

fn percent_decode(s: &str) -> String {
    percent_encoding::percent_decode_str(s)
        .decode_utf8_lossy()
        .to_string()
}


async fn create_server(
    State(state): State<AppState>,
    Json(payload): Json<CreateServerPayload>,
) -> Result<Json<Server>, ApiError> {
    let name = payload.name.trim();
    if name.is_empty() || name.len() > 100 {
        return Err(bad_request("Name must be between 1 and 100 characters."));
    }
    if payload.description.len() > 500 {
        return Err(bad_request("Description must be 500 characters or fewer."));
    }
    allocation::validate(&payload.allocation.address, payload.allocation.port)
        .map_err(bad_request)?;
    validate_resources(&payload.resources)?;
    let image_name = payload.image_name.trim();
    let image = payload.image.trim();
    if image_name.is_empty() || image.is_empty() {
        return Err(bad_request("Select a Docker image from the service."));
    }

    let service = state
        .db
        .services()
        .get(&payload.service_key)
        .await
        .ok_or_else(|| bad_request("Unknown service."))?;

    if !service
        .docker_images
        .iter()
        .any(|entry| entry.name == image_name && entry.image == image)
    {
        return Err(bad_request(
            "Selected Docker image is not defined by this service.",
        ));
    }
    let software = service.software.clone();
    let startup_command = service.startup_command.clone();
    let container_port = service.container_port;
    let service_memory_mb = service.memory_mb;

    let node = state
        .db
        .nodes()
        .get(&payload.node_id)
        .await
        .ok_or_else(|| bad_request("Unknown node."))?;

    // Ask the selected node to validate the primary allocation and settings
    let validation = json!({
        "name": name,
        "imageName": image_name,
        "image": image,
        "allocation": {
            "address": payload.allocation.address.trim(),
            "port": payload.allocation.port,
        },
        "resources": payload.resources,
    });
    let stored_node: node::StoredNode =
        sqlx::query_as("SELECT id, name, description, url, key FROM nodes WHERE id = ?")
            .bind(&node.id)
            .fetch_one(state.db.pool())
            .await
            .map_err(|e| internal(e.to_string()))?;
    node::validate_server_request(&stored_node, &validation).await?;

    if !node::is_local_node(&node.url, state.local_port) {
        return Err(bad_request(
            "Remote container management is not implemented yet. Select the local node.",
        ));
    }

    let id = state.db.servers().next_id().await;
    let container = container_name(&id);
    let address = payload.allocation.address.trim();
    let port_mapping = if address == "0.0.0.0" {
        format!("{}:{}", payload.allocation.port, container_port)
    } else {
        format!("{}:{}:{}", address, payload.allocation.port, container_port)
    };

    // Keep stdin open so console commands can be written to the server.
    let mut args: Vec<String> = vec![
        "run".into(),
        "-d".into(),
        "-i".into(),
        "--name".into(),
        container,
        "-p".into(),
        port_mapping,
    ];
    if !software.is_empty() {
        let memory = match payload.resources.memory.mode {
            LimitMode::Limited => payload.resources.memory.value.unwrap_or(service_memory_mb),
            LimitMode::Unlimited => service_memory_mb,
        };
        args.extend([
            "-e".into(),
            "EULA=TRUE".into(),
            "-e".into(),
            format!("TYPE={}", software.to_uppercase()),
        ]);
        if memory > 0 {
            args.extend(["-e".into(), format!("MEMORY={memory}M")]);
        }
    }
    args.extend(resource_args(&payload.resources));
    args.push(image.to_string());
    if !startup_command.is_empty() {
        args.extend(["sh".into(), "-c".into(), startup_command]);
    }
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    podman(&args).map_err(|e| internal(e.to_string()))?;

    let server = state
        .db
        .servers()
        .create(
            &id,
            name,
            &payload.description,
            &payload.service_key,
            &software,
            image,
            image_name,
            &node.id,
            &node.name,
            address,
            payload.allocation.port,
            &payload.resources,
        )
        .await
        .map_err(|e| internal(e.to_string()))?;

    Ok(Json(server))
}

async fn server_action(
    State(state): State<AppState>,
    Path((id, action)): Path<(String, String)>,
) -> Result<Json<Server>, ApiError> {
    let container = container_name(&id);

    match action.as_str() {
        "start" => {
            podman(&["start", &container]).map_err(|e| internal(e.to_string()))?;
        }
        "stop" => {
            podman(&["stop", &container]).map_err(|e| internal(e.to_string()))?;
        }
        "restart" => {
            podman(&["restart", &container]).map_err(|e| internal(e.to_string()))?;
        }
        "delete" => {
            podman(&["rm", "-f", &container]).map_err(|e| internal(e.to_string()))?;
            state
                .db
                .servers()
                .delete(&id)
                .await
                .map_err(|e| internal(e.to_string()))?;
            return Ok(Json(Server {
                id,
                name: String::new(),
                description: String::new(),
                service_key: String::new(),
                software: String::new(),
                image: String::new(),
                image_name: String::new(),
                node_id: String::new(),
                node_name: String::new(),
                address: String::new(),
                port: 0,
                status: "deleted".to_string(),
                resources: ServerResources::default(),
            }));
        }
        "suspend" => {
            podman(&["pause", &container]).map_err(|e| internal(e.to_string()))?;
        }
        "resume" => {
            podman(&["unpause", &container]).map_err(|e| internal(e.to_string()))?;
        }
        _ => return Err(bad_request("Unknown action.")),
    }

    // Refresh status
    let status = container_status(&id);
    state
        .db
        .servers()
        .update_status(&id, &status)
        .await
        .map_err(|e| internal(e.to_string()))?;

    let server = state
        .db
        .servers()
        .get(&id)
        .await
        .ok_or_else(|| not_found("No such server."))?;

    Ok(Json(server))
}

// --- Daemon endpoints -------------------------------------------------------

async fn daemon_status(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Value>, ApiError> {
    authorize(&state, &headers)?;
    Ok(Json(json!({
        "ok": true,
        "info": {
            "name": "Lodestone node",
            "version": env!("CARGO_PKG_VERSION"),
            "platform": std::env::consts::OS,
            "arch": std::env::consts::ARCH,
            "podmanAvailable": is_podman_available()
        }
    })))
}

async fn daemon_validate_server(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<DaemonValidationPayload>,
) -> Result<Json<Value>, ApiError> {
    authorize(&state, &headers)?;
    // Validate allocation is free on this node
    allocation::validate(&payload.allocation.address, payload.allocation.port)
        .map_err(bad_request)?;
    validate_resources(&payload.resources)?;
    Ok(Json(json!({ "ok": true })))
}

// --- Podman helpers ---------------------------------------------------------

fn is_podman_available() -> bool {
    Command::new("podman")
        .arg("version")
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false)
}

fn container_name(id: &str) -> String {
    format!("{CONTAINER_PREFIX}{id}")
}

fn container_status(id: &str) -> String {
    match podman(&[
        "inspect",
        "--format",
        "{{.State.Status}}",
        &container_name(id),
    ]) {
        Ok(status) if !status.is_empty() => status,
        _ => "unknown".to_string(),
    }
}

fn parse_percent(value: &str) -> f64 {
    value.trim().trim_end_matches('%').parse().unwrap_or(0.0)
}

fn parse_size_mib(value: &str) -> f64 {
    let value = value.trim();
    let split = value
        .find(|c: char| !c.is_ascii_digit() && c != '.')
        .unwrap_or(value.len());
    let (number, unit) = value.split_at(split);
    let amount: f64 = number.parse().unwrap_or(0.0);
    let multiplier = match unit.trim().to_ascii_lowercase().as_str() {
        "" | "b" => 1.0 / (1024.0 * 1024.0),
        "kb" | "kib" => 1.0 / 1024.0,
        "mb" | "mib" => 1.0,
        "gb" | "gib" => 1024.0,
        "tb" | "tib" => 1024.0 * 1024.0,
        _ => 1.0 / (1024.0 * 1024.0),
    };
    amount * multiplier
}

fn collect_server_stats(id: &str) -> ServerStats {
    let container = container_name(id);
    let (cpu_percent, memory_used_mib, memory_limit_mib) = podman(&[
        "stats",
        "--no-stream",
        "--format",
        "{{.CPUPerc}}|{{.MemUsage}}",
        &container,
    ])
    .ok()
    .map(|output| {
        let mut parts = output.split('|');
        let cpu = parse_percent(parts.next().unwrap_or_default());
        let mut memory = parts.next().unwrap_or_default().split('/');
        let used = parse_size_mib(memory.next().unwrap_or_default());
        let limit = parse_size_mib(memory.next().unwrap_or_default());
        (cpu, used, limit)
    })
    .unwrap_or((0.0, 0.0, 0.0));
    let disk_used_mib = podman(&["inspect", "--size", "--format", "{{.SizeRw}}", &container])
        .ok()
        .and_then(|value| value.trim().parse::<u64>().ok())
        .map_or(0.0, |bytes| bytes as f64 / (1024.0 * 1024.0));
    ServerStats {
        cpu_percent,
        memory_used_mib,
        memory_limit_mib,
        disk_used_mib,
    }
}

fn resource_args(resources: &ServerResources) -> Vec<String> {
    let mut args = Vec::new();
    if let Some(v) = resources.cpu.value {
        args.extend(["--cpus".into(), (v as f64 / 100.0).to_string()]);
    }
    if let Some(v) = resources.memory.value {
        args.extend(["--memory".into(), format!("{v}M")]);
        args.extend(["--memory-swap".into(), format!("{v}M")]);
    }
    if let Some(v) = resources.disk.value {
        args.extend(["--storage-opt".into(), format!("size={v}M")]);
    }
    match resources.swap.mode {
        SwapMode::Limited => {
            if let Some(_v) = resources.swap.value {
                // Already handled by memory-swap above
            }
        }
        SwapMode::Disabled => {
            args.extend(["--memory-swap".into(), "0".into()]);
        }
        SwapMode::Unlimited => {}
    }
    if !resources.oom_killer {
        args.push("--oom-kill-disable".into());
    }
    args
}

fn podman(args: &[&str]) -> Result<String, String> {
    let output = Command::new("podman")
        .args(args)
        .output()
        .map_err(|error| format!("could not run podman: {error}"))?;
    if output.status.success() {
        Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
    } else {
        let message = String::from_utf8_lossy(&output.stderr).trim().to_string();
        Err(if message.is_empty() {
            "podman command failed".to_string()
        } else {
            message
        })
    }
}

// --- Setup -----------------------------------------------------------------

/// Cookie-based sessions require explicit origins (wildcards are not allowed
/// when credentials are enabled).
fn cors_origins() -> Vec<HeaderValue> {
    let configured = env::var("LODESTONE_CORS_ORIGIN")
        .unwrap_or_else(|_| "http://localhost:3000,http://127.0.0.1:3000".to_string());
    let origins: Vec<HeaderValue> = configured
        .split(',')
        .map(str::trim)
        .filter(|origin| !origin.is_empty())
        .filter_map(|origin| HeaderValue::from_str(origin).ok())
        .collect();
    if origins.is_empty() {
        vec![HeaderValue::from_static("http://localhost:3000")]
    } else {
        origins
    }
}

fn state_dir(dev: bool) -> PathBuf {
    if let Ok(directory) = env::var("LODESTONE_STATE_DIR") {
        return PathBuf::from(directory);
    }
    if dev {
        return PathBuf::from("data/dev");
    }
    #[cfg(target_os = "linux")]
    {
        PathBuf::from("/var/lib/lodestone")
    }
    #[cfg(not(target_os = "linux"))]
    {
        PathBuf::from("data/state")
    }
}

#[tokio::main]
async fn main() {
    let services_dir = env::var("LODESTONE_SERVICES_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from("services"));
    fs::create_dir_all(&services_dir).expect("could not create services directory");

    let dev = env::var("LODESTONE_DEV")
        .is_ok_and(|value| value == "1" || value.eq_ignore_ascii_case("true"));
    let local_port = env::var("LODESTONE_PORT")
        .ok()
        .and_then(|value| value.parse::<u16>().ok())
        .unwrap_or(8080);
    let state_dir = state_dir(dev);

    let identity = Arc::new(
        Identity::load_or_create(&state_dir).unwrap_or_else(|error| {
            eprintln!("daemon identity error: {error}");
            std::process::exit(1);
        }),
    );

    let db = Database::connect(&state_dir.join("lodestone.db"))
        .await
        .unwrap_or_else(|error| {
            eprintln!("database connection error: {error}");
            std::process::exit(1);
        });

    // Initialize database with defaults
    initialize_database(&db, &services_dir, &identity, dev, local_port)
        .await
        .unwrap_or_else(|error| {
            eprintln!("database initialization error: {error}");
            std::process::exit(1);
        });

    // Build WebAuthn relying party. Both values must match what the browser
    // sees, otherwise registration and authentication ceremonies will fail.
    let rp_origin = env::var("LODESTONE_RP_ORIGIN")
        .unwrap_or_else(|_| format!("http://localhost:{local_port}"));
    let rp_origin_url = Url::parse(&rp_origin).expect("invalid origin URL");
    let rp_id = env::var("LODESTONE_RP_ID")
        .unwrap_or_else(|_| if dev { "localhost" } else { "lodestone.local" }.to_string());
    let webauthn = Arc::new(
        WebauthnBuilder::new(&rp_id, &rp_origin_url)
            .expect("invalid webauthn config")
            .rp_name("Lodestone Panel")
            .build()
            .expect("failed to build webauthn"),
    );

    let state = AppState {
        db,
        identity,
        services_dir,
        local_port,
        webauthn,
        garage: Arc::new(
            storage::GarageClient::from_env()
                .unwrap_or_else(storage::GarageClient::disabled),
        ),
        passkey_challenges: Arc::new(std::sync::Mutex::new(std::collections::HashMap::new())),
    };

    let app = Router::new()
        .route("/api/health", get(health))
        .route("/api/auth/register", post(register))
        .route("/api/auth/login", post(login))
        .route("/api/auth/logout", post(logout))
        .route("/api/auth/me", get(me).patch(update_profile))
        .route("/api/auth/password", post(change_password))
        .route("/api/auth/avatar", post(upload_avatar).delete(delete_avatar))
        .route("/api/avatars/{id}", get(get_avatar))
        // Passkey (WebAuthn) routes
        .route("/api/auth/passkeys", get(list_passkeys))
        .route("/api/auth/passkeys", post(create_passkey_start))
        .route("/api/auth/passkeys/finish", post(create_passkey_finish))
        .route("/api/auth/passkeys/login/start", post(login_passkey_start))
        .route(
            "/api/auth/passkeys/login/finish",
            post(login_passkey_finish),
        )
        .route(
            "/api/auth/passkeys/login/discoverable/start",
            post(login_discoverable_start),
        )
        .route(
            "/api/auth/passkeys/login/discoverable/finish",
            post(login_discoverable_finish),
        )
        .route(
            "/api/auth/passkeys/{id}",
            axum::routing::delete(delete_passkey),
        )
        // TOTP (Authenticator App) routes
        .route("/api/auth/totp/setup", get(totp_setup))
        .route("/api/auth/totp/enable", post(totp_enable))
        .route("/api/auth/totp/disable", post(totp_disable))
        .route("/api/auth/totp/status", get(totp_status))
        .route("/api/auth/totp/verify", post(totp_login_verify))
        .route("/api/shells", get(list_shells))
        .route("/api/daemon/status", get(daemon_status))
        .route(
            "/api/daemon/servers/validate",
            axum::routing::post(daemon_validate_server),
        )
        .route("/api/services", get(list_services).post(create_service))
        .route(
            "/api/services/{key}",
            put(update_service).delete(delete_service),
        )
        .route("/api/nodes", get(list_nodes).post(create_node))
        .route("/api/nodes/{id}", put(update_node).delete(delete_node))
        .route("/api/nodes/{id}/test", axum::routing::post(test_node))
        .route("/api/servers", get(list_servers).post(create_server))
        .route("/api/servers/{id}", get(get_server))
        .route("/api/servers/{id}/files", get(list_server_files))
        .route(
            "/api/servers/{id}/file/{*path}",
            get(get_server_file).post(save_server_file),
        )
        .route("/api/servers/{id}/stats", get(server_stats))
        .route("/api/servers/{id}/logs", get(server_logs))
        .route("/api/servers/{id}/command", post(server_command))
        .route(
            "/api/servers/{id}/{action}",
            axum::routing::post(server_action),
        )
        .layer(middleware::from_fn_with_state(state.clone(), require_auth))
        .layer(
            CorsLayer::new()
                .allow_origin(cors_origins())
                .allow_methods([
                    Method::GET,
                    Method::POST,
                    Method::PUT,
                    Method::DELETE,
                    Method::OPTIONS,
                    Method::HEAD,
                ])
                // Credentialed requests cannot use a wildcard header list.
                .allow_headers([header::CONTENT_TYPE, header::AUTHORIZATION, header::ACCEPT])
                .allow_credentials(true),
        )
        .with_state(state);

    let listener = tokio::net::TcpListener::bind(("0.0.0.0", local_port))
        .await
        .expect("could not bind API port");
    println!("Lodestone API listening on http://localhost:{local_port}");
    axum::serve(listener, app).await.expect("server failed");
}

// --- Tests -----------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;
    use db::{AuthStore, ServerStore};
    use sqlx::SqlitePool;

    async fn test_pool() -> SqlitePool {
        let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
        db::Database::migrate(&pool).await.unwrap();
        pool
    }

    #[tokio::test]
    async fn service_crud() {
        let pool = test_pool().await;
        let store = ServiceStore::new(pool.clone());

        let service = Service {
            key: "test".into(),
            name: "Test".into(),
            author: "Me".into(),
            description: "Test service".into(),
            image: "docker.io/test:latest".into(),
            software: "paper".into(),
            startup_command: "java -jar server.jar".into(),
            container_port: 25565,
            memory_mb: 2048,
            cpu_cores: 2,
            docker_images: vec![DockerImage {
                name: "Default".into(),
                image: "docker.io/test:latest".into(),
            }],
            startup_commands: vec![],
            source: "test".into(),
        };

        ServiceStore::create(&pool, &service).await.unwrap();
        let got = store.get("test").await.unwrap();
        assert_eq!(got.key, "test");

        let mut updated = service.clone();
        updated.description = "Updated".into();
        store.update("test", &updated).await.unwrap();
        let got = store.get("test").await.unwrap();
        assert_eq!(got.description, "Updated");

        store.delete("test").await.unwrap();
        assert!(store.get("test").await.is_none());
    }

    #[tokio::test]
    async fn server_ids_are_sequential() {
        let pool = test_pool().await;
        let store = ServerStore::new(pool.clone());

        assert_eq!(store.next_id().await, "0");
        // Inserting a server advances the counter (service FK must exist)
        sqlx::query("INSERT INTO services (key, name, author, description, image, software, startup_command, container_port, memory_mb, cpu_cores, source) VALUES ('paper', 'Paper', 'Me', '', 'img', 'paper', '', 25565, 0, 0, '')")
            .execute(&pool)
            .await
            .unwrap();
        store
            .create(
                "0",
                "A",
                "",
                "paper",
                "paper",
                "img",
                "Default",
                "node-local",
                "Local",
                "127.0.0.1",
                25565,
                &ServerResources::default(),
            )
            .await
            .unwrap();
        assert_eq!(store.next_id().await, "1");
    }

    #[tokio::test]
    async fn auth_first_user_is_admin() {
        let pool = test_pool().await;
        let store = AuthStore::new(pool);

        let (first, _) = store.register("Admin", "password123").await.unwrap();
        assert_eq!(first.role, "admin");

        let (second, _) = store.register("Player", "password123").await.unwrap();
        assert_eq!(second.role, "user");
    }

    #[test]
    fn server_ids_are_sequential_and_ignore_legacy_ids() {
        let empty: Vec<&str> = Vec::new();
        assert_eq!(next_server_id(empty.iter().copied()), "0");
        let ids = ["0", "1", "srv-1717680123456"];
        assert_eq!(next_server_id(ids.iter().copied()), "2");
        let ids = ["srv-1717680123456"];
        assert_eq!(next_server_id(ids.iter().copied()), "0");
    }

    #[test]
    fn podman_size_strings_are_parsed_as_mib() {
        assert_eq!(parse_percent("12.5%"), 12.5);
        assert_eq!(parse_size_mib("512MiB"), 512.0);
        assert_eq!(parse_size_mib("16.09GB"), 16.09 * 1024.0);
        assert_eq!(parse_size_mib("9.765MB"), 9.765);
    }
}
