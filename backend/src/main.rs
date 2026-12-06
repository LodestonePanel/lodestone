//! Very basic, Podman-only Minecraft panel API.
//!
//! Services ("eggs") are TOML files in `services/`. Servers are Podman
//! containers created from the `itzg/minecraft-server` image and tracked in a
//! small JSON file. No auth, no database, no websockets — just enough to make
//! the dashboard functional.

use axum::{
    Json, Router,
    extract::{Path, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::{get, put},
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    collections::BTreeMap,
    env, fs,
    path::{Path as FsPath, PathBuf},
    process::Command,
    sync::{Arc, Mutex},
    time::{SystemTime, UNIX_EPOCH},
};
use tower_http::cors::{Any, CorsLayer};

const CONTAINER_PREFIX: &str = "lodestone-";
const DEFAULT_IMAGE: &str = "docker.io/itzg/minecraft-server:latest";
const DEFAULT_CONTAINER_PORT: u16 = 25_565;
const FIRST_PORT: u16 = 25_565;

#[derive(Clone)]
struct AppState {
    services: Arc<Mutex<BTreeMap<String, Service>>>,
    servers: Arc<Mutex<Vec<Server>>>,
    services_dir: PathBuf,
    servers_file: PathBuf,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Service {
    key: String,
    name: String,
    /// Author of this version of the service definition.
    author: String,
    description: String,
    /// Container image. Defaults to the itzg image when `software` is set.
    image: String,
    /// Minecraft platform, e.g. `paper`. Empty means run the image as-is.
    software: String,
    /// Command passed to `sh -c` inside the container, if any.
    startup_command: String,
    container_port: u16,
    memory_mb: u32,
    cpu_cores: u32,
    /// Original TOML text, so the panel can edit the service.
    source: String,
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
}

#[derive(Debug, Deserialize, Default)]
struct ServiceResources {
    #[serde(default)]
    memory_mb: u32,
    #[serde(default)]
    cpu_cores: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Server {
    id: String,
    name: String,
    service_key: String,
    software: String,
    #[serde(default)]
    image: String,
    port: u16,
    status: String,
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
    service_key: String,
}

struct ApiError(StatusCode, String);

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

// --- Services -------------------------------------------------------------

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
        source: source.to_string(),
    })
}

// --- Servers --------------------------------------------------------------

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

// --- Handlers -------------------------------------------------------------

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

async fn list_servers(State(state): State<AppState>) -> Json<Vec<Server>> {
    let mut servers = state.servers.lock().unwrap();
    for server in servers.iter_mut() {
        server.status = container_status(&server.id);
    }
    Json(servers.clone())
}

async fn create_server(
    State(state): State<AppState>,
    Json(payload): Json<CreateServerPayload>,
) -> Result<Json<Server>, ApiError> {
    let name = payload.name.trim();
    if name.is_empty() || name.len() > 100 {
        return Err(bad_request("Name must be between 1 and 100 characters."));
    }
    let (software, image, startup_command, container_port, memory_mb, cpu_cores) = {
        let services = state.services.lock().unwrap();
        let service = services
            .get(&payload.service_key)
            .ok_or_else(|| bad_request("Unknown service."))?;
        (
            service.software.clone(),
            service.image.clone(),
            service.startup_command.clone(),
            service.container_port,
            service.memory_mb,
            service.cpu_cores,
        )
    };

    let id = format!(
        "srv-{}",
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis()
    );
    let port = {
        let servers = state.servers.lock().unwrap();
        FIRST_PORT + servers.len() as u16
    };
    let container = container_name(&id);
    let memory = memory_mb.to_string();
    let port_mapping = format!("{port}:{container_port}");

    let mut args: Vec<String> = vec![
        "run".into(),
        "-d".into(),
        "--name".into(),
        container,
        "-p".into(),
        port_mapping,
    ];
    if !software.is_empty() {
        // Minecraft mode: configure the itzg image for the chosen platform.
        args.extend([
            "-e".into(),
            "EULA=TRUE".into(),
            "-e".into(),
            format!("TYPE={}", software.to_uppercase()),
            "-e".into(),
            format!("MEMORY={memory}M"),
        ]);
    }
    if memory_mb > 0 {
        args.extend(["--memory".into(), format!("{memory}m")]);
    }
    if cpu_cores > 0 {
        args.extend(["--cpus".into(), cpu_cores.to_string()]);
    }
    args.push(image.clone());
    if !startup_command.is_empty() {
        args.extend(["sh".into(), "-c".into(), startup_command]);
    }
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    podman(&args).map_err(internal)?;

    let server = Server {
        id,
        name: name.to_string(),
        service_key: payload.service_key,
        software,
        image,
        port,
        status: "running".to_string(),
    };
    state.servers.lock().unwrap().push(server.clone());
    save_servers(&state)?;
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

#[tokio::main]
async fn main() {
    let services_dir = env::var("LODESTONE_SERVICES_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from("services"));
    fs::create_dir_all(&services_dir).expect("could not create services directory");
    ensure_default_services(&services_dir);

    let state = AppState {
        services: Arc::new(Mutex::new(load_services(&services_dir))),
        servers: Arc::new(Mutex::new(load_servers(FsPath::new("data/servers.json")))),
        services_dir,
        servers_file: PathBuf::from("data/servers.json"),
    };

    let app = Router::new()
        .route("/api/health", get(health))
        .route("/api/shells", get(list_shells))
        .route("/api/services", get(list_services).post(create_service))
        .route(
            "/api/services/{key}",
            put(update_service).delete(delete_service),
        )
        .route("/api/servers", get(list_servers).post(create_server))
        .route(
            "/api/servers/{id}/{action}",
            axum::routing::post(server_action),
        )
        .layer(
            CorsLayer::new()
                .allow_origin(Any)
                .allow_methods(Any)
                .allow_headers(Any),
        )
        .with_state(state);

    let listener = tokio::net::TcpListener::bind("0.0.0.0:8080")
        .await
        .expect("could not bind port 8080");
    println!("Lodestone API listening on http://localhost:8080");
    axum::serve(listener, app).await.expect("server failed");
}
