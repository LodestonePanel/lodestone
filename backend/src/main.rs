//! Podman-only Minecraft panel API with local daemon identity and node support.
//!
//! Services ("eggs") are TOML files in `services/`. Servers are Podman
//! containers tracked in a JSON file. Nodes are registered in a private file in
//! the state directory; the panel only ever receives public node data.

mod allocation;
mod auth;
mod identity;
mod nodes;

use axum::{
    Extension, Json, Router,
    extract::{Path, Request, State},
    http::{HeaderMap, Method, StatusCode},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, post, put},
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    collections::BTreeMap,
    env, fs,
    net::Ipv4Addr,
    path::{Path as FsPath, PathBuf},
    process::Command,
    sync::Arc,
    time::{SystemTime, UNIX_EPOCH},
};
use tower_http::cors::{Any, CorsLayer};

use auth::{AuthStore, PublicUser};
use identity::Identity;
use nodes::{NodeConnection, NodeInfo, NodePayload, NodeStore, PublicNode};

const CONTAINER_PREFIX: &str = "lodestone-";
const DEFAULT_IMAGE: &str = "docker.io/itzg/minecraft-server:latest";
const DEFAULT_CONTAINER_PORT: u16 = 25_565;
const MAX_LIMIT_MIB: u32 = 1_048_576;

#[derive(Clone)]
struct AppState {
    services: Arc<std::sync::Mutex<BTreeMap<String, Service>>>,
    servers: Arc<std::sync::Mutex<Vec<Server>>>,
    nodes: NodeStore,
    identity: Arc<Identity>,
    auth: Arc<AuthStore>,
    services_dir: PathBuf,
    servers_file: PathBuf,
    local_port: u16,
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
    source: String,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct DockerImage {
    name: String,
    image: String,
}

#[derive(Debug, Deserialize)]
struct ServiceFile {
    name: String,
    #[serde(default)]
    author: String,
    #[serde(default)]
    description: String,
    #[serde(default)]
    image: String,
    #[serde(default)]
    software: String,
    #[serde(default)]
    startup_command: String,
    #[serde(default)]
    container_port: u16,
    #[serde(default)]
    resources: ServiceResources,
    #[serde(default)]
    docker_images: Vec<DockerImage>,
}

#[derive(Debug, Deserialize, Default)]
struct ServiceResources {
    #[serde(default)]
    memory_mb: u32,
    #[serde(default)]
    cpu_cores: u32,
}

#[derive(Debug, Clone, Copy, Default, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
enum LimitMode {
    #[default]
    Unlimited,
    Limited,
}

#[derive(Debug, Clone, Copy, Default, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
enum SwapMode {
    #[default]
    Unlimited,
    Limited,
    Disabled,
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

#[derive(Debug, Clone, Deserialize, Serialize)]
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

#[derive(Debug, Deserialize)]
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

#[derive(Debug)]
struct ApiError(StatusCode, String);

impl std::fmt::Display for ApiError {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str(&self.1)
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

// --- Authentication --------------------------------------------------------

fn bearer_token(headers: &HeaderMap) -> &str {
    headers
        .get(axum::http::header::AUTHORIZATION)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.strip_prefix("Bearer "))
        .unwrap_or_default()
}

fn authorize(state: &AppState, headers: &HeaderMap) -> Result<(), ApiError> {
    if identity::constant_time_eq(bearer_token(headers), state.identity.key()) {
        Ok(())
    } else {
        Err(unauthorized("Invalid daemon credentials."))
    }
}

// --- Panel accounts ---------------------------------------------------------

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CredentialsPayload {
    username: String,
    password: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct AuthResponse {
    token: String,
    user: PublicUser,
}

async fn register(
    State(state): State<AppState>,
    Json(payload): Json<CredentialsPayload>,
) -> Result<Json<AuthResponse>, ApiError> {
    let (user, token) = state
        .auth
        .register(&payload.username, &payload.password)
        .map_err(bad_request)?;
    Ok(Json(AuthResponse { token, user }))
}

async fn login(
    State(state): State<AppState>,
    Json(payload): Json<CredentialsPayload>,
) -> Result<Json<AuthResponse>, ApiError> {
    let (user, token) = state
        .auth
        .login(&payload.username, &payload.password)
        .map_err(bad_request)?;
    Ok(Json(AuthResponse { token, user }))
}

async fn logout(State(state): State<AppState>, headers: HeaderMap) -> StatusCode {
    state.auth.logout(bearer_token(&headers));
    StatusCode::NO_CONTENT
}

async fn me(Extension(user): Extension<PublicUser>) -> Json<PublicUser> {
    Json(user)
}

/// Every panel route except login/register/health requires a session token.
/// Daemon routes authenticate with the daemon identity instead.
async fn require_auth(
    State(state): State<AppState>,
    mut request: Request,
    next: Next,
) -> Result<Response, ApiError> {
    let path = request.uri().path().to_string();
    if matches!(
        path.as_str(),
        "/api/health" | "/api/auth/login" | "/api/auth/register"
    ) {
        return Ok(next.run(request).await);
    }
    if path.starts_with("/api/daemon/") {
        let token = bearer_token(request.headers()).to_string();
        if !identity::constant_time_eq(&token, state.identity.key()) {
            return Err(unauthorized("Invalid daemon credentials."));
        }
        return Ok(next.run(request).await);
    }

    let token = bearer_token(request.headers()).to_string();
    let user = state
        .auth
        .authenticate(&token)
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
}

// --- Services --------------------------------------------------------------

fn ensure_default_services(dir: &FsPath) {
    let defaults = [
        ("paper", include_str!("../services/paper.toml")),
        ("vanilla", include_str!("../services/vanilla.toml")),
        ("velocity", include_str!("../services/velocity.toml")),
    ];
    for (key, source) in defaults {
        let path = dir.join(format!("{key}.toml"));
        if !path.exists()
            && let Err(error) = fs::write(path, source)
        {
            eprintln!("could not write default service {key}: {error}");
        }
    }
}

fn load_services(dir: &FsPath) -> BTreeMap<String, Service> {
    let mut services = BTreeMap::new();
    let entries = match fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(error) => {
            eprintln!("could not read services directory: {error}");
            return services;
        }
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|value| value.to_str()) != Some("toml") {
            continue;
        }
        let Some(key) = path.file_stem().and_then(|value| value.to_str()) else {
            continue;
        };
        let source = match fs::read_to_string(&path) {
            Ok(source) => source,
            Err(error) => {
                eprintln!("skipping {}: {error}", path.display());
                continue;
            }
        };
        match toml::from_str::<ServiceFile>(&source) {
            Ok(file) => match service_from_file(key, &source, file) {
                Ok(service) => {
                    services.insert(key.to_string(), service);
                }
                Err(error) => eprintln!("skipping {}: {}", path.display(), error.1),
            },
            Err(error) => eprintln!("skipping {}: {error}", path.display()),
        }
    }
    services
}

fn valid_key(key: &str) -> bool {
    !key.is_empty()
        && key.len() <= 64
        && key.bytes().all(|byte| {
            byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-' || byte == b'_'
        })
}

fn service_from_file(key: &str, source: &str, file: ServiceFile) -> Result<Service, ApiError> {
    let name = file.name.trim();
    if name.is_empty() {
        return Err(bad_request("A service needs a name."));
    }
    let software = file.software.trim().to_lowercase();
    let image = if file.image.trim().is_empty() {
        if software.is_empty() {
            return Err(bad_request("Set software or a Docker image."));
        }
        DEFAULT_IMAGE.to_string()
    } else {
        file.image.trim().to_string()
    };
    let mut docker_images: Vec<DockerImage> = file
        .docker_images
        .into_iter()
        .map(|mut entry| {
            entry.name = entry.name.trim().to_string();
            entry.image = entry.image.trim().to_string();
            entry
        })
        .filter(|entry| !entry.name.is_empty() && !entry.image.is_empty())
        .collect();
    if docker_images.is_empty() {
        docker_images.push(DockerImage {
            name: "Default".to_string(),
            image: image.clone(),
        });
    }
    Ok(Service {
        key: key.to_string(),
        name: name.to_string(),
        author: file.author.trim().to_string(),
        description: file.description,
        image,
        software,
        startup_command: file.startup_command.trim().to_string(),
        container_port: if file.container_port == 0 {
            DEFAULT_CONTAINER_PORT
        } else {
            file.container_port
        },
        memory_mb: file.resources.memory_mb,
        cpu_cores: file.resources.cpu_cores,
        docker_images,
        source: source.to_string(),
    })
}

// --- Servers ---------------------------------------------------------------

fn load_servers(path: &FsPath) -> Vec<Server> {
    fs::read_to_string(path)
        .ok()
        .and_then(|source| serde_json::from_str(&source).ok())
        .unwrap_or_default()
}

fn save_servers(state: &AppState) -> Result<(), ApiError> {
    let servers = state.servers.lock().unwrap();
    if let Some(parent) = state.servers_file.parent() {
        fs::create_dir_all(parent).map_err(|error| internal(error.to_string()))?;
    }
    let source =
        serde_json::to_string_pretty(&*servers).map_err(|error| internal(error.to_string()))?;
    fs::write(&state.servers_file, source).map_err(|error| internal(error.to_string()))
}

fn container_name(id: &str) -> String {
    format!("{CONTAINER_PREFIX}{id}")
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

/// Podman prints sizes like "9.765MB" or "16.09GB"; normalise them to MiB.
fn parse_size_mib(value: &str) -> f64 {
    let value = value.trim();
    let split = value
        .find(|character: char| !character.is_ascii_digit() && character != '.')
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

fn validate_allocation_input(allocation: &AllocationInput) -> Result<(), ApiError> {
    let address = allocation.address.trim();
    if address.parse::<Ipv4Addr>().is_err() {
        return Err(bad_request(
            "Primary allocation address must be a valid IPv4 address.",
        ));
    }
    if !(1024..=65_535).contains(&allocation.port) {
        return Err(bad_request(
            "Primary allocation port must be between 1024 and 65535.",
        ));
    }
    Ok(())
}

fn validate_resources(resources: &ServerResources) -> Result<(), ApiError> {
    if resources.cpu.mode == LimitMode::Limited
        && !resources
            .cpu
            .value
            .is_some_and(|value| (1..=100).contains(&value))
    {
        return Err(bad_request("CPU percentage must be between 1 and 100."));
    }
    for (label, limit) in [("Memory", &resources.memory), ("Disk", &resources.disk)] {
        if limit.mode == LimitMode::Limited
            && !limit
                .value
                .is_some_and(|value| (1..=MAX_LIMIT_MIB).contains(&value))
        {
            return Err(bad_request(format!(
                "{label} limit must be between 1 and {MAX_LIMIT_MIB} MiB."
            )));
        }
    }
    if resources.swap.mode == SwapMode::Limited
        && !resources
            .swap
            .value
            .is_some_and(|value| (1..=MAX_LIMIT_MIB).contains(&value))
    {
        return Err(bad_request(format!(
            "Swap limit must be between 1 and {MAX_LIMIT_MIB} MiB."
        )));
    }
    Ok(())
}

/// Podman flags for the supported resource settings.
fn resource_args(resources: &ServerResources) -> Vec<String> {
    let mut args = Vec::new();
    let memory_limit = match resources.memory.mode {
        LimitMode::Limited => resources.memory.value,
        LimitMode::Unlimited => None,
    };
    if let Some(mib) = memory_limit {
        args.extend(["--memory".to_string(), format!("{mib}m")]);
    }
    if resources.cpu.mode == LimitMode::Limited
        && let Some(percent) = resources.cpu.value
    {
        args.extend([
            "--cpus".to_string(),
            format!("{}", f64::from(percent) / 100.0),
        ]);
    }
    if resources.disk.mode == LimitMode::Limited
        && let Some(mib) = resources.disk.value
    {
        args.extend(["--storage-opt".to_string(), format!("size={mib}m")]);
    }
    match resources.swap.mode {
        SwapMode::Unlimited => {
            if memory_limit.is_some() {
                args.extend(["--memory-swap".to_string(), "-1".to_string()]);
            }
        }
        SwapMode::Limited => {
            let total = memory_limit.unwrap_or_default() + resources.swap.value.unwrap_or_default();
            args.extend(["--memory-swap".to_string(), format!("{total}m")]);
        }
        SwapMode::Disabled => {
            let value = memory_limit.unwrap_or_default();
            args.extend(["--memory-swap".to_string(), format!("{value}m")]);
        }
    }
    if !resources.oom_killer {
        args.push("--oom-kill-disable".to_string());
    }
    args
}

// --- Handlers --------------------------------------------------------------

async fn health() -> Json<Value> {
    Json(json!({ "ok": true }))
}

async fn list_shells() -> Json<Vec<String>> {
    #[cfg(unix)]
    {
        Json(vec![
            "/bin/sh".into(),
            "/bin/bash".into(),
            "/bin/ash".into(),
            "/bin/zsh".into(),
            "/bin/fish".into(),
            "/usr/bin/env".into(),
        ])
    }
    #[cfg(windows)]
    {
        Json(vec![
            "powershell.exe".into(),
            "cmd.exe".into(),
            "bash.exe".into(),
        ])
    }
}

/// Authenticated daemon identity/status endpoint.
async fn daemon_status(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Value>, ApiError> {
    authorize(&state, &headers)?;
    let info = NodeInfo {
        name: env::var("LODESTONE_NODE_NAME").unwrap_or_else(|_| "Lodestone node".to_string()),
        version: env!("CARGO_PKG_VERSION").to_string(),
        platform: env::consts::OS.to_string(),
        arch: env::consts::ARCH.to_string(),
        podman_available: podman(&["version"]).is_ok(),
    };
    Ok(Json(json!({ "ok": true, "info": info })))
}

/// The node validates the requested allocation and settings without creating a
/// container. Remote container management is deliberately not implemented.
async fn daemon_validate_server(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<DaemonValidationPayload>,
) -> Result<Json<Value>, ApiError> {
    authorize(&state, &headers)?;
    let name = payload.name.trim();
    if name.is_empty() || name.len() > 100 {
        return Err(bad_request("Name must be between 1 and 100 characters."));
    }
    if payload.image_name.trim().is_empty() || payload.image.trim().is_empty() {
        return Err(bad_request("A Docker image name and image are required."));
    }
    validate_allocation_input(&payload.allocation)?;
    validate_resources(&payload.resources)?;
    allocation::validate(payload.allocation.address.trim(), payload.allocation.port)
        .map_err(bad_request)?;
    Ok(Json(json!({ "ok": true })))
}

async fn list_services(State(state): State<AppState>) -> Json<Vec<Service>> {
    let services = state.services.lock().unwrap();
    Json(services.values().cloned().collect())
}

async fn create_service(
    State(state): State<AppState>,
    Json(payload): Json<CreateServicePayload>,
) -> Result<Json<Service>, ApiError> {
    let key = payload.key.trim();
    if !valid_key(key) {
        return Err(bad_request(
            "Key must be 1-64 lowercase letters, digits, '-' or '_'.",
        ));
    }
    let file: ServiceFile = toml::from_str(&payload.source)
        .map_err(|error| bad_request(format!("Invalid TOML:\n{error}")))?;
    let service = service_from_file(key, &payload.source, file)?;

    let path = state.services_dir.join(format!("{key}.toml"));
    if path.exists() {
        return Err(ApiError(
            StatusCode::CONFLICT,
            "A service with this key already exists.".to_string(),
        ));
    }
    fs::write(&path, &payload.source).map_err(|error| internal(error.to_string()))?;
    state
        .services
        .lock()
        .unwrap()
        .insert(key.to_string(), service.clone());
    Ok(Json(service))
}

async fn update_service(
    State(state): State<AppState>,
    Path(key): Path<String>,
    Json(payload): Json<CreateServicePayload>,
) -> Result<Json<Service>, ApiError> {
    if !state.services.lock().unwrap().contains_key(&key) {
        return Err(not_found("No such service."));
    }
    let file: ServiceFile = toml::from_str(&payload.source)
        .map_err(|error| bad_request(format!("Invalid TOML:\n{error}")))?;
    let service = service_from_file(&key, &payload.source, file)?;

    let path = state.services_dir.join(format!("{key}.toml"));
    fs::write(&path, &payload.source).map_err(|error| internal(error.to_string()))?;
    state.services.lock().unwrap().insert(key, service.clone());
    Ok(Json(service))
}

async fn delete_service(
    State(state): State<AppState>,
    Path(key): Path<String>,
) -> Result<StatusCode, ApiError> {
    if !state.services.lock().unwrap().contains_key(&key) {
        return Err(not_found("No such service."));
    }
    let in_use = state
        .servers
        .lock()
        .unwrap()
        .iter()
        .any(|server| server.service_key == key);
    if in_use {
        return Err(bad_request("This service is used by a server."));
    }
    let path = state.services_dir.join(format!("{key}.toml"));
    fs::remove_file(&path).map_err(|error| internal(error.to_string()))?;
    state.services.lock().unwrap().remove(&key);
    Ok(StatusCode::NO_CONTENT)
}

// --- Nodes -----------------------------------------------------------------

async fn list_nodes(State(state): State<AppState>) -> Json<Vec<PublicNode>> {
    Json(state.nodes.list())
}

async fn create_node(
    State(state): State<AppState>,
    Json(payload): Json<NodePayload>,
) -> Result<Json<PublicNode>, ApiError> {
    let node = state.nodes.add(millis_id("node"), &payload)?;
    Ok(Json(node))
}

async fn update_node(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(payload): Json<NodePayload>,
) -> Result<Json<PublicNode>, ApiError> {
    let node = state.nodes.update(&id, &payload)?;
    Ok(Json(node))
}

async fn delete_node(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<StatusCode, ApiError> {
    let in_use = state
        .servers
        .lock()
        .unwrap()
        .iter()
        .any(|server| server.node_id == id);
    if in_use {
        return Err(bad_request("This node is used by a server."));
    }
    state.nodes.remove(&id)?;
    Ok(StatusCode::NO_CONTENT)
}

async fn test_node(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<NodeConnection>, ApiError> {
    let node = state
        .nodes
        .get(&id)
        .ok_or_else(|| not_found("No such node."))?;
    let connection = nodes::test_connection(&node).await;
    state.nodes.record_state(&id, connection.clone());
    Ok(Json(connection))
}

// --- Server creation -------------------------------------------------------

async fn list_servers(State(state): State<AppState>) -> Json<Vec<Server>> {
    let mut servers = state.servers.lock().unwrap();
    for server in servers.iter_mut() {
        server.status = container_status(&server.id);
    }
    Json(servers.clone())
}

async fn get_server(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<Server>, ApiError> {
    let mut servers = state.servers.lock().unwrap();
    let server = servers
        .iter_mut()
        .find(|server| server.id == id)
        .ok_or_else(|| not_found("No such server."))?;
    server.status = container_status(&server.id);
    Ok(Json(server.clone()))
}

async fn server_stats(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<ServerStats>, ApiError> {
    let exists = state
        .servers
        .lock()
        .unwrap()
        .iter()
        .any(|server| server.id == id);
    if !exists {
        return Err(not_found("No such server."));
    }
    Ok(Json(collect_server_stats(&id)))
}

async fn server_logs(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<ServerLogs>, ApiError> {
    let exists = state
        .servers
        .lock()
        .unwrap()
        .iter()
        .any(|server| server.id == id);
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
    validate_allocation_input(&payload.allocation)?;
    validate_resources(&payload.resources)?;
    let image_name = payload.image_name.trim();
    let image = payload.image.trim();
    if image_name.is_empty() || image.is_empty() {
        return Err(bad_request("Select a Docker image from the service."));
    }

    let service = {
        let services = state.services.lock().unwrap();
        services
            .get(&payload.service_key)
            .ok_or_else(|| bad_request("Unknown service."))?
            .clone()
    };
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
        .nodes
        .get(&payload.node_id)
        .ok_or_else(|| bad_request("Unknown node."))?;

    // Ask the selected node (through the authenticated daemon API) to validate
    // the primary allocation and the requested settings.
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
    nodes::validate_server_request(&node, &validation).await?;

    if !nodes::is_local_node(&node.url, state.local_port) {
        return Err(bad_request(
            "Remote container management is not implemented yet. Select the local node.",
        ));
    }

    let id = {
        let servers = state.servers.lock().unwrap();
        next_server_id(servers.iter().map(|server| server.id.as_str()))
    };
    let container = container_name(&id);
    let address = payload.allocation.address.trim();
    let port_mapping = if address == "0.0.0.0" {
        format!("{}:{}", payload.allocation.port, container_port)
    } else {
        format!("{}:{}:{}", address, payload.allocation.port, container_port)
    };

    let mut args: Vec<String> = vec![
        "run".into(),
        "-d".into(),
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
        // Minecraft mode: configure the itzg image for the chosen platform.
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
    podman(&args).map_err(internal)?;

    let server = Server {
        id,
        name: name.to_string(),
        description: payload.description,
        service_key: payload.service_key,
        software,
        image: image.to_string(),
        image_name: image_name.to_string(),
        node_id: node.id,
        node_name: node.name,
        address: address.to_string(),
        port: payload.allocation.port,
        status: "running".to_string(),
        resources: payload.resources,
    };
    state.servers.lock().unwrap().push(server.clone());
    if let Err(error) = save_servers(&state) {
        state.servers.lock().unwrap().pop();
        return Err(error);
    }
    Ok(Json(server))
}

async fn save_servers_async(state: &AppState) -> Result<(), ApiError> {
    let state = state.clone();
    tokio::task::spawn_blocking(move || save_servers(&state))
        .await
        .map_err(|error| internal(error.to_string()))?
}

async fn server_action(
    State(state): State<AppState>,
    Path((id, action)): Path<(String, String)>,
) -> Result<Json<Server>, ApiError> {
    let container = container_name(&id);

    match action.as_str() {
        "start" => {
            podman(&["start", &container]).map_err(internal)?;
        }
        "stop" => {
            podman(&["stop", &container]).map_err(internal)?;
        }
        "restart" => {
            podman(&["restart", &container]).map_err(internal)?;
        }
        "delete" => {
            podman(&["rm", "-f", &container]).map_err(internal)?;
            let removed = {
                let mut servers = state.servers.lock().unwrap();
                let index = servers
                    .iter()
                    .position(|server| server.id == id)
                    .ok_or_else(|| not_found("No such server."))?;
                servers.remove(index)
            };
            save_servers_async(&state).await?;
            return Ok(Json(removed));
        }
        _ => return Err(bad_request("Unknown action.")),
    }

    let server = {
        let mut servers = state.servers.lock().unwrap();
        let server = servers
            .iter_mut()
            .find(|server| server.id == id)
            .ok_or_else(|| not_found("No such server."))?;
        server.status = container_status(&id);
        server.clone()
    };
    save_servers_async(&state).await?;
    Ok(Json(server))
}

// --- Setup -----------------------------------------------------------------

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
    ensure_default_services(&services_dir);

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
    let nodes = NodeStore::load(state_dir.join("nodes.json"));
    let auth = Arc::new(AuthStore::load(state_dir.join("auth.json")));
    if dev {
        nodes.ensure_local(
            "node-local",
            "Local development node",
            &format!("http://127.0.0.1:{local_port}"),
            identity.key(),
        );
    }

    let state = AppState {
        services: Arc::new(std::sync::Mutex::new(load_services(&services_dir))),
        servers: Arc::new(std::sync::Mutex::new(load_servers(FsPath::new(
            "data/servers.json",
        )))),
        nodes,
        identity,
        auth,
        services_dir,
        servers_file: PathBuf::from("data/servers.json"),
        local_port,
    };

    let app = Router::new()
        .route("/api/health", get(health))
        .route("/api/auth/register", post(register))
        .route("/api/auth/login", post(login))
        .route("/api/auth/logout", post(logout))
        .route("/api/auth/me", get(me))
        .route("/api/shells", get(list_shells))
        .route("/api/daemon/status", get(daemon_status))
        .route(
            "/api/daemon/servers/validate",
            axum::routing::post(daemon_validate_server),
        )
        .route("/api/nodes", get(list_nodes).post(create_node))
        .route("/api/nodes/{id}", put(update_node).delete(delete_node))
        .route("/api/nodes/{id}/test", axum::routing::post(test_node))
        .route("/api/services", get(list_services).post(create_service))
        .route(
            "/api/services/{key}",
            put(update_service).delete(delete_service),
        )
        .route("/api/servers", get(list_servers).post(create_server))
        .route("/api/servers/{id}", get(get_server))
        .route("/api/servers/{id}/stats", get(server_stats))
        .route("/api/servers/{id}/logs", get(server_logs))
        .route(
            "/api/servers/{id}/{action}",
            axum::routing::post(server_action),
        )
        .layer(middleware::from_fn_with_state(state.clone(), require_auth))
        .layer(
            CorsLayer::new()
                .allow_origin(Any)
                .allow_methods(Any)
                .allow_headers(Any),
        )
        .with_state(state);

    let listener = tokio::net::TcpListener::bind(("0.0.0.0", local_port))
        .await
        .expect("could not bind API port");
    println!("Lodestone API listening on http://localhost:{local_port}");
    axum::serve(listener, app).await.expect("server failed");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn service_named_images_are_exposed_with_a_default_fallback() {
        let source = r#"
name = "Paper"
software = "paper"

[[docker_images]]
name = "Java 21"
image = "docker.io/itzg/minecraft-server:java21"
"#;
        let file: ServiceFile = toml::from_str(source).unwrap();
        let service = service_from_file("paper", source, file).unwrap();
        assert_eq!(service.docker_images.len(), 1);
        assert_eq!(service.docker_images[0].name, "Java 21");

        let fallback = service_from_file(
            "paper",
            "name = \"Paper\"\nsoftware = \"paper\"\n",
            toml::from_str("name = \"Paper\"\nsoftware = \"paper\"\n").unwrap(),
        )
        .unwrap();
        assert_eq!(fallback.docker_images[0].name, "Default");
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

    #[test]
    fn creation_inputs_are_validated() {
        assert!(
            validate_allocation_input(&AllocationInput {
                address: "127.0.0.1".into(),
                port: 25565,
            })
            .is_ok()
        );
        assert!(
            validate_allocation_input(&AllocationInput {
                address: "example.com".into(),
                port: 25565,
            })
            .is_err()
        );
        assert!(
            validate_allocation_input(&AllocationInput {
                address: "127.0.0.1".into(),
                port: 80,
            })
            .is_err()
        );

        let mut resources = ServerResources::default();
        assert!(validate_resources(&resources).is_ok());
        resources.cpu = ResourceLimit {
            mode: LimitMode::Limited,
            value: Some(150),
        };
        assert!(validate_resources(&resources).is_err());
        resources.cpu.value = Some(50);
        resources.swap = SwapLimit {
            mode: SwapMode::Limited,
            value: Some(128),
        };
        assert!(validate_resources(&resources).is_ok());
    }

    #[test]
    fn resource_args_translate_limits_into_podman_flags() {
        let resources = ServerResources {
            cpu: ResourceLimit {
                mode: LimitMode::Limited,
                value: Some(50),
            },
            memory: ResourceLimit {
                mode: LimitMode::Limited,
                value: Some(2048),
            },
            disk: ResourceLimit {
                mode: LimitMode::Limited,
                value: Some(4096),
            },
            swap: SwapLimit {
                mode: SwapMode::Limited,
                value: Some(128),
            },
            oom_killer: false,
        };
        let args = resource_args(&resources);
        assert!(args.iter().any(|arg| arg == "0.5"));
        assert!(args.iter().any(|arg| arg == "2048m"));
        assert!(args.iter().any(|arg| arg == "size=4096m"));
        assert!(args.iter().any(|arg| arg == "2176m"));
        assert!(args.iter().any(|arg| arg == "--oom-kill-disable"));
    }
}
