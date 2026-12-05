//! Nodes: the machines servers run on.
//!
//! Node 1 (`local`) is the panel's own machine and needs no configuration;
//! a single-node install never sees anything else. Further nodes run the
//! `lodestone-node` agent and are reached over HTTP(S) with a per-node token
//! (see `crates/lodestone-protocol/CONTRACT.md`).
//!
//! - [`runtime::Runtimes`] routes container calls to the right node.
//! - [`spawn_health_poll`] checks every node every 30 s, updating
//!   `last_seen_at` and `version` and marking unreachable nodes offline so
//!   panel-wide work (usage sampling, lists, bulk power) skips them.
//! - The `/v0/admin/nodes` API adds, edits and removes nodes.

pub mod client;
pub mod runtime;
pub mod secret;

use std::{collections::HashMap, sync::Arc, time::Duration};

use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
};
use axum_extra::extract::cookie::CookieJar;
use lodestone_protocol::{PROTOCOL_VERSION, auth::generate_token};
use serde::{Deserialize, Serialize};

pub use runtime::{NodeHandle, NodeHealth, Runtimes};

use crate::{
    AppState, audit,
    auth::{ApiError, bad_request, conflict, current_user, forbidden, internal, not_found},
    roles::Permission,
    util::now,
};
use client::HostResources;

/// The built-in node for the panel's own machine.
pub const LOCAL_NODE_ID: i64 = 1;
const HEALTH_INTERVAL: Duration = Duration::from_secs(30);
const MAX_NAME_LENGTH: usize = 32;
/// Usage samples older than this do not count towards a node's load.
const SAMPLE_MAX_AGE: i64 = 120;
/// Port the agent listens on in the generated snippets.
pub const AGENT_PORT: u16 = 8443;

// ---------------------------------------------------------------------------
// Health
// ---------------------------------------------------------------------------

/// Check every node now and every 30 seconds after.
pub fn spawn_health_poll(state: AppState) {
    tokio::spawn(async move {
        let mut interval = tokio::time::interval(HEALTH_INTERVAL);
        loop {
            interval.tick().await;
            check_all(&state).await;
        }
    });
}

/// Check all nodes concurrently; one slow node never delays the others
/// beyond its own timeout.
pub async fn check_all(state: &AppState) {
    let nodes = state.runtime.nodes();
    let checks = nodes.iter().map(|node| check(state, node));
    let port_base_changed = futures_util::future::join_all(checks)
        .await
        .into_iter()
        .any(|changed| changed);
    if port_base_changed && let Err(error) = state.runtime.reload().await {
        tracing::warn!("Could not reload nodes: {error}");
    }
}

/// Check one node. Returns whether its port base changed.
async fn check(state: &AppState, node: &NodeHandle) -> bool {
    let (online, health, port_base) = match &node.runtime {
        runtime::NodeRuntime::Local(_) => {
            let (binary, available) = local_runtime().await;
            (
                true,
                NodeHealth {
                    agent_version: env!("CARGO_PKG_VERSION").to_string(),
                    runtime: binary,
                    runtime_available: available,
                    protocol_version: PROTOCOL_VERSION,
                    resources: local_resources().await,
                    error: (!available)
                        .then(|| "The container runtime is not available.".to_string()),
                },
                None,
            )
        }
        runtime::NodeRuntime::Remote(client) => match client.health().await {
            Ok(health) if health.response.protocol_version != PROTOCOL_VERSION => (
                false,
                NodeHealth {
                    agent_version: health.response.agent_version.clone(),
                    runtime: health.response.runtime.clone(),
                    runtime_available: health.response.runtime_available,
                    protocol_version: health.response.protocol_version,
                    resources: health.resources,
                    error: Some(format!(
                        "The agent speaks protocol version {}, the panel needs {PROTOCOL_VERSION}. Update the agent or the panel.",
                        health.response.protocol_version
                    )),
                },
                None,
            ),
            Ok(health) => (
                true,
                NodeHealth {
                    agent_version: health.response.agent_version.clone(),
                    runtime: health.response.runtime.clone(),
                    runtime_available: health.response.runtime_available,
                    protocol_version: health.response.protocol_version,
                    resources: health.resources,
                    error: (!health.response.runtime_available).then(|| {
                        "The container runtime on this node is not available.".to_string()
                    }),
                },
                Some(health.response.port_base),
            ),
            Err(error) => {
                if node.is_online() {
                    tracing::warn!("Node {} is offline: {error}", node.name);
                }
                (
                    false,
                    NodeHealth {
                        error: Some(error.message()),
                        ..node.health()
                    },
                    None,
                )
            }
        },
    };
    if online && !node.is_online() {
        tracing::info!("Node {} is online", node.name);
    }
    let version = health.agent_version.clone();
    node.set_health(online, health);
    if !online {
        return false;
    }

    let result = sqlx::query(
        "UPDATE nodes SET last_seen_at = $1, version = $2,
                port_base = COALESCE($3, port_base)
          WHERE id = $4",
    )
    .bind(now())
    .bind(&version)
    .bind(port_base.map(i64::from))
    .bind(node.id)
    .execute(&state.db)
    .await;
    if let Err(error) = result {
        tracing::warn!("Could not store the health of node {}: {error}", node.name);
    }
    port_base.is_some_and(|base| base != node.port_base)
}

/// The container CLI this machine uses and whether it answers, found the
/// same way `lodestone_runtime` picks it.
async fn local_runtime() -> (String, bool) {
    let probe = |binary: String| async move {
        let ok = tokio::process::Command::new(&binary)
            .arg("--version")
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .status()
            .await
            .is_ok_and(|status| status.success());
        (binary, ok)
    };
    if let Ok(configured) = std::env::var("CONTAINER_RUNTIME")
        && !configured.trim().is_empty()
    {
        return probe(configured.trim().to_string()).await;
    }
    for candidate in ["podman", "docker"] {
        let (binary, ok) = probe(candidate.to_string()).await;
        if ok {
            return (binary, true);
        }
    }
    ("podman".to_string(), false)
}

/// CPU count, memory and disk of the panel's own machine.
async fn local_resources() -> HostResources {
    let mut resources = HostResources {
        cpu_count: std::thread::available_parallelism()
            .ok()
            .map(|count| count.get() as u32),
        ..HostResources::default()
    };
    if let Ok(meminfo) = tokio::fs::read_to_string("/proc/meminfo").await {
        let (total, available) = parse_meminfo(&meminfo);
        resources.memory_total_bytes = total;
        resources.memory_available_bytes = available;
    }
    if let Ok(output) = tokio::process::Command::new("df")
        .args(["-Pk", "/"])
        .output()
        .await
        && let Some((total, available)) = parse_df(&String::from_utf8_lossy(&output.stdout))
    {
        resources.disk_total_bytes = Some(total);
        resources.disk_available_bytes = Some(available);
    }
    resources
}

fn parse_meminfo(meminfo: &str) -> (Option<u64>, Option<u64>) {
    let field = |name: &str| {
        meminfo.lines().find_map(|line| {
            let rest = line.strip_prefix(name)?.strip_prefix(':')?;
            let kib: u64 = rest.trim().trim_end_matches("kB").trim().parse().ok()?;
            Some(kib * 1024)
        })
    };
    (field("MemTotal"), field("MemAvailable"))
}

/// `df -Pk` output → (total, available) bytes.
fn parse_df(output: &str) -> Option<(u64, u64)> {
    let line = output.lines().nth(1)?;
    let fields: Vec<&str> = line.split_whitespace().collect();
    let total: u64 = fields.get(1)?.parse().ok()?;
    let available: u64 = fields.get(3)?.parse().ok()?;
    Some((total * 1024, available * 1024))
}

// ---------------------------------------------------------------------------
// Placement
// ---------------------------------------------------------------------------

/// What placing a new server needs to know about a node.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Candidate {
    pub id: i64,
    pub enabled: bool,
    pub online: bool,
    /// Estimated free memory; `None` when the node reports nothing.
    pub free_memory_bytes: Option<u64>,
}

/// The node a new server goes to when none is chosen: the enabled, online
/// node with the most free memory. Nodes that report no memory figures come
/// after those that do; ties go to the lowest id (the local node first).
pub fn default_node(candidates: &[Candidate]) -> Option<i64> {
    candidates
        .iter()
        .filter(|node| node.enabled && node.online)
        .max_by(|a, b| {
            a.free_memory_bytes
                .is_some()
                .cmp(&b.free_memory_bytes.is_some())
                .then(a.free_memory_bytes.cmp(&b.free_memory_bytes))
                .then(b.id.cmp(&a.id))
        })
        .map(|node| node.id)
}

/// Estimated free memory: what the host reports as available, or else its
/// total minus what Lodestone's services use.
pub fn free_memory(resources: &HostResources, used_bytes: u64) -> Option<u64> {
    resources.memory_available_bytes.or_else(|| {
        resources
            .memory_total_bytes
            .map(|total| total.saturating_sub(used_bytes))
    })
}

/// Live load of each node from the latest usage samples.
#[derive(Debug, Clone, Copy, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NodeUsage {
    pub server_count: i64,
    pub running_count: i64,
    pub cpu_percent: f64,
    pub memory_bytes: u64,
    pub disk_bytes: u64,
    /// Sum of the memory limits of the node's servers (0 = unlimited ones
    /// are not counted), in MiB.
    pub allocated_memory_mb: i64,
}

async fn node_usage(state: &AppState) -> Result<HashMap<i64, NodeUsage>, sqlx::Error> {
    let counts: Vec<(i64, i64, i64)> = sqlx::query_as(
        "SELECT node_id, COUNT(*), COALESCE(SUM(memory_mb), 0) FROM servers GROUP BY node_id",
    )
    .fetch_all(&state.db)
    .await?;
    let samples: Vec<(i64, i64, f64, i64, i64)> = sqlx::query_as(
        "SELECT s.node_id, COUNT(*), COALESCE(SUM(u.cpu_percent), 0),
                COALESCE(SUM(u.memory_bytes), 0), COALESCE(SUM(u.disk_bytes), 0)
           FROM server_usage u
           JOIN servers s ON s.id = u.server_id
          WHERE u.sampled_at = (SELECT MAX(sampled_at) FROM server_usage l
                                 WHERE l.server_id = u.server_id)
            AND u.sampled_at >= $1
          GROUP BY s.node_id",
    )
    .bind(now() - SAMPLE_MAX_AGE)
    .fetch_all(&state.db)
    .await?;
    let mut usage: HashMap<i64, NodeUsage> = HashMap::new();
    for (node, count, allocated) in counts {
        let entry = usage.entry(node).or_default();
        entry.server_count = count;
        entry.allocated_memory_mb = allocated;
    }
    for (node, running, cpu, memory, disk) in samples {
        let entry = usage.entry(node).or_default();
        entry.running_count = running;
        entry.cpu_percent = cpu;
        entry.memory_bytes = u64::try_from(memory).unwrap_or(0);
        entry.disk_bytes = u64::try_from(disk).unwrap_or(0);
    }
    Ok(usage)
}

fn candidates(state: &AppState, usage: &HashMap<i64, NodeUsage>) -> Vec<Candidate> {
    state
        .runtime
        .nodes()
        .iter()
        .map(|node| Candidate {
            id: node.id,
            enabled: node.enabled,
            online: node.is_local() || node.is_online(),
            free_memory_bytes: free_memory(
                &node.health().resources,
                usage.get(&node.id).map_or(0, |usage| usage.memory_bytes),
            ),
        })
        .collect()
}

/// The node for a new server: the requested one (must exist, be enabled and
/// online) or the default.
pub async fn choose_node(
    state: &AppState,
    requested: Option<i64>,
) -> Result<Arc<NodeHandle>, ApiError> {
    if let Some(id) = requested {
        let node = state
            .runtime
            .node(id)
            .ok_or_else(|| bad_request("That node does not exist."))?;
        if !node.enabled {
            return Err(bad_request(format!(
                "The node \"{}\" does not take new servers.",
                node.name
            )));
        }
        if !node.is_local() && !node.is_online() {
            return Err(conflict(format!("The node \"{}\" is offline.", node.name)));
        }
        return Ok(node);
    }
    let usage = node_usage(state)
        .await
        .map_err(|_| internal("Could not choose a node."))?;
    let id = default_node(&candidates(state, &usage))
        .ok_or_else(|| conflict("No node takes new servers right now."))?;
    state
        .runtime
        .node(id)
        .ok_or_else(|| internal("Could not choose a node."))
}

// ---------------------------------------------------------------------------
// Port allocation
// ---------------------------------------------------------------------------

/// How many candidate ports to check with the node in one go.
const PORT_BATCH: usize = 64;

/// Lowest port at or above `base` that is not in `used` and that `is_free`
/// reports free. `is_free` gets batches of candidates and returns the free
/// ones (in order), so a remote node is asked once per batch.
pub async fn allocate_port<F, Fut>(
    base: u16,
    used: &std::collections::HashSet<i64>,
    mut is_free: F,
) -> Result<Option<u16>, String>
where
    F: FnMut(Vec<u16>) -> Fut,
    Fut: std::future::Future<Output = Result<Vec<u16>, String>>,
{
    let mut candidates = (base..=u16::MAX).filter(|port| !used.contains(&i64::from(*port)));
    loop {
        let batch: Vec<u16> = candidates.by_ref().take(PORT_BATCH).collect();
        if batch.is_empty() {
            return Ok(None);
        }
        let free = is_free(batch.clone()).await?;
        if let Some(port) = batch.into_iter().find(|port| free.contains(port)) {
            return Ok(Some(port));
        }
    }
}

/// Ports already assigned on a node (game and SFTP ports share the host).
pub async fn used_ports(
    state: &AppState,
    node_id: i64,
) -> Result<std::collections::HashSet<i64>, sqlx::Error> {
    let rows: Vec<(i64, i64)> =
        sqlx::query_as("SELECT port, sftp_port FROM servers WHERE node_id = $1")
            .bind(node_id)
            .fetch_all(&state.db)
            .await?;
    Ok(rows
        .into_iter()
        .flat_map(|(port, sftp)| [port, sftp])
        .filter(|port| *port > 0)
        .collect())
}

// ---------------------------------------------------------------------------
// API
// ---------------------------------------------------------------------------

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NodeInfo {
    id: i64,
    name: String,
    /// `local` for the built-in node.
    url: String,
    local: bool,
    public_host: String,
    port_base: u16,
    sftp_port_base: u16,
    enabled: bool,
    online: bool,
    last_seen_at: Option<i64>,
    version: String,
    runtime: String,
    runtime_available: bool,
    /// Why the node is offline or unhealthy.
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
    created_at: i64,
    usage: NodeUsage,
    resources: HostResources,
    free_memory_bytes: Option<u64>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NodesResponse {
    nodes: Vec<NodeInfo>,
    /// Where a new server goes when no node is chosen.
    default_node_id: Option<i64>,
}

#[derive(sqlx::FromRow)]
struct StoredNode {
    id: i64,
    last_seen_at: Option<i64>,
    version: String,
    created_at: i64,
}

async fn list_nodes(state: &AppState) -> Result<NodesResponse, ApiError> {
    let failed = |_| internal("Could not list the nodes.");
    let stored: Vec<StoredNode> =
        sqlx::query_as("SELECT id, last_seen_at, version, created_at FROM nodes")
            .fetch_all(&state.db)
            .await
            .map_err(failed)?;
    let stored: HashMap<i64, StoredNode> = stored.into_iter().map(|row| (row.id, row)).collect();
    let usage = node_usage(state).await.map_err(failed)?;
    let default_node_id = default_node(&candidates(state, &usage));
    let nodes = state
        .runtime
        .nodes()
        .into_iter()
        .map(|node| {
            let health = node.health();
            let usage = usage.get(&node.id).copied().unwrap_or_default();
            let row = stored.get(&node.id);
            let local = node.is_local();
            NodeInfo {
                id: node.id,
                name: node.name.clone(),
                url: node.url.clone(),
                local,
                public_host: node.public_host.clone(),
                port_base: node.port_base,
                sftp_port_base: node.sftp_port_base,
                enabled: node.enabled,
                online: local || node.is_online(),
                last_seen_at: row.and_then(|row| row.last_seen_at),
                version: if health.agent_version.is_empty() {
                    row.map(|row| row.version.clone()).unwrap_or_default()
                } else {
                    health.agent_version.clone()
                },
                runtime: health.runtime.clone(),
                runtime_available: health.runtime_available,
                error: health.error.clone(),
                created_at: row.map_or(0, |row| row.created_at),
                free_memory_bytes: free_memory(&health.resources, usage.memory_bytes),
                resources: health.resources,
                usage,
            }
        })
        .collect();
    Ok(NodesResponse {
        nodes,
        default_node_id,
    })
}

async fn require_nodes_manage(
    state: &AppState,
    jar: &CookieJar,
) -> Result<crate::auth::User, ApiError> {
    crate::auth::require_permission(
        &state.db,
        jar,
        Permission::NodesManage,
        "You are not allowed to manage nodes.",
    )
    .await
}

/// `GET /v0/admin/nodes`
pub async fn list(
    State(state): State<AppState>,
    jar: CookieJar,
) -> Result<Json<NodesResponse>, ApiError> {
    require_nodes_manage(&state, &jar).await?;
    Ok(Json(list_nodes(&state).await?))
}

/// A node as shown to people creating servers.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NodeChoice {
    id: i64,
    name: String,
    online: bool,
    enabled: bool,
    server_count: i64,
    free_memory_bytes: Option<u64>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NodeChoicesResponse {
    nodes: Vec<NodeChoice>,
    default_node_id: Option<i64>,
}

/// `GET /v0/nodes` — nodes a new server can go to, for the create form.
pub async fn choices(
    State(state): State<AppState>,
    jar: CookieJar,
) -> Result<Json<NodeChoicesResponse>, ApiError> {
    let user = current_user(&state.db, &jar).await?;
    if !user.can(Permission::ServersCreate) {
        return Err(forbidden("You are not allowed to create services."));
    }
    let listed = list_nodes(&state).await?;
    Ok(Json(NodeChoicesResponse {
        nodes: listed
            .nodes
            .into_iter()
            .map(|node| NodeChoice {
                id: node.id,
                name: node.name,
                online: node.online,
                enabled: node.enabled,
                server_count: node.usage.server_count,
                free_memory_bytes: node.free_memory_bytes,
            })
            .collect(),
        default_node_id: listed.default_node_id,
    }))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateNodeInput {
    name: String,
    url: String,
    #[serde(default)]
    public_host: String,
    #[serde(default)]
    port_base: Option<u16>,
    #[serde(default)]
    sftp_port_base: Option<u16>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateNodeResponse {
    node: NodeInfo,
    /// Shown once; only its hash and an encrypted copy are stored.
    token: String,
    docker_run: String,
    compose: String,
}

fn validate_name(name: &str) -> Result<(), ApiError> {
    if name.is_empty() || name.chars().count() > MAX_NAME_LENGTH {
        return Err(bad_request(format!(
            "Node names are 1 to {MAX_NAME_LENGTH} characters."
        )));
    }
    if !name
        .chars()
        .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '-' | '_' | '.'))
    {
        return Err(bad_request(
            "Node names may only use letters, digits, '-', '_' and '.'.",
        ));
    }
    if name.eq_ignore_ascii_case("local") {
        return Err(bad_request("\"local\" is the name of the built-in node."));
    }
    Ok(())
}

/// Accept `http(s)://host[:port][/prefix]`, normalized without a trailing
/// slash.
fn validate_url(url: &str) -> Result<String, ApiError> {
    let url = url.trim().trim_end_matches('/');
    let parsed = reqwest::Url::parse(url)
        .map_err(|_| bad_request("Enter the agent's URL, e.g. https://node-1.example.com:8443."))?;
    if !matches!(parsed.scheme(), "http" | "https") || parsed.host_str().is_none() {
        return Err(bad_request(
            "The agent URL must start with http:// or https://.",
        ));
    }
    if parsed.query().is_some() || parsed.fragment().is_some() {
        return Err(bad_request(
            "The agent URL cannot have a query or fragment.",
        ));
    }
    Ok(url.to_string())
}

fn validate_host(host: &str) -> Result<String, ApiError> {
    let host = host.trim();
    if host.len() > 253
        || !host
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '-' | '.' | ':' | '[' | ']'))
    {
        return Err(bad_request(
            "The public host must be a host name or IP address.",
        ));
    }
    Ok(host.to_string())
}

fn validate_port_base(port: u16, what: &str) -> Result<(), ApiError> {
    if port < 1024 {
        return Err(bad_request(format!("The {what} must be 1024 or higher.")));
    }
    Ok(())
}

fn conflict_or_internal(error: sqlx::Error) -> ApiError {
    match error {
        sqlx::Error::Database(error) if error.is_unique_violation() => {
            conflict("Another node already has that name.")
        }
        _ => internal("Could not save the node."),
    }
}

async fn node_info(state: &AppState, id: i64) -> Result<NodeInfo, ApiError> {
    list_nodes(state)
        .await?
        .nodes
        .into_iter()
        .find(|node| node.id == id)
        .ok_or_else(|| not_found("Node not found."))
}

/// `POST /v0/admin/nodes` — add a node. The response carries its token (once)
/// and ready-to-paste commands to start the agent.
pub async fn create(
    State(state): State<AppState>,
    jar: CookieJar,
    Json(input): Json<CreateNodeInput>,
) -> Result<(StatusCode, Json<CreateNodeResponse>), ApiError> {
    let user = require_nodes_manage(&state, &jar).await?;
    let name = input.name.trim().to_string();
    validate_name(&name)?;
    let url = validate_url(&input.url)?;
    let public_host = validate_host(&input.public_host)?;
    let port_base = input
        .port_base
        .unwrap_or(lodestone_runtime::DEFAULT_CONTAINER_PORT);
    validate_port_base(port_base, "port base")?;
    let sftp_port_base = input.sftp_port_base.unwrap_or(2022);
    validate_port_base(sftp_port_base, "SFTP port base")?;

    let token = generate_token();
    let id: i64 = sqlx::query_scalar(
        "INSERT INTO nodes (name, url, token_hash, token_encrypted, public_host, port_base,
                            sftp_port_base, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING id",
    )
    .bind(&name)
    .bind(&url)
    .bind(secret::token_hash(&token))
    .bind(state.runtime.key().encrypt(&token))
    .bind(&public_host)
    .bind(i64::from(port_base))
    .bind(i64::from(sftp_port_base))
    .bind(now())
    .fetch_one(&state.db)
    .await
    .map_err(conflict_or_internal)?;
    state
        .runtime
        .reload()
        .await
        .map_err(|_| internal("The node was saved, but loading it failed."))?;
    if let Some(node) = state.runtime.node(id) {
        check(&state, &node).await;
    }
    audit::record(
        &state.db,
        &user,
        "node_created",
        &format!("node:{id}"),
        Some(&name),
    )
    .await;

    let snippets = agent_snippets(&token, port_base);
    Ok((
        StatusCode::CREATED,
        Json(CreateNodeResponse {
            node: node_info(&state, id).await?,
            token,
            docker_run: snippets.docker_run,
            compose: snippets.compose,
        }),
    ))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateNodeInput {
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    url: Option<String>,
    #[serde(default)]
    public_host: Option<String>,
    #[serde(default)]
    sftp_port_base: Option<u16>,
    #[serde(default)]
    enabled: Option<bool>,
}

/// `PATCH /v0/admin/nodes/{id}` — rename, move, change the public host or
/// SFTP port base, or stop placing new servers on a node. The local node
/// keeps its name and URL; its ports come from the panel's environment.
pub async fn update(
    State(state): State<AppState>,
    jar: CookieJar,
    Path(id): Path<i64>,
    Json(input): Json<UpdateNodeInput>,
) -> Result<Json<NodeInfo>, ApiError> {
    let user = require_nodes_manage(&state, &jar).await?;
    let node = state
        .runtime
        .node(id)
        .ok_or_else(|| not_found("Node not found."))?;
    let local = node.is_local();

    let name = match input.name.map(|name| name.trim().to_string()) {
        Some(name) if name != node.name => {
            if local {
                return Err(bad_request("The built-in node cannot be renamed."));
            }
            validate_name(&name)?;
            name
        }
        _ => node.name.clone(),
    };
    let url = match input.url {
        Some(url) if url.trim().trim_end_matches('/') != node.url => {
            if local {
                return Err(bad_request("The built-in node has no URL."));
            }
            validate_url(&url)?
        }
        _ => node.url.clone(),
    };
    let public_host = match input.public_host {
        Some(host) => validate_host(&host)?,
        None => node.public_host.clone(),
    };
    let sftp_port_base = match input.sftp_port_base {
        Some(base) if local && base != node.sftp_port_base => {
            return Err(bad_request(
                "The built-in node's SFTP ports come from SFTP_PORT_BASE.",
            ));
        }
        Some(base) => {
            validate_port_base(base, "SFTP port base")?;
            base
        }
        None => node.sftp_port_base,
    };
    let enabled = input.enabled.unwrap_or(node.enabled);

    sqlx::query(
        "UPDATE nodes SET name = $1, url = $2, public_host = $3, sftp_port_base = $4, enabled = $5
          WHERE id = $6",
    )
    .bind(&name)
    .bind(&url)
    .bind(&public_host)
    .bind(i64::from(sftp_port_base))
    .bind(i64::from(enabled))
    .bind(id)
    .execute(&state.db)
    .await
    .map_err(conflict_or_internal)?;
    state
        .runtime
        .reload()
        .await
        .map_err(|_| internal("The node was saved, but loading it failed."))?;
    if url != node.url
        && let Some(node) = state.runtime.node(id)
    {
        check(&state, &node).await;
    }
    audit::record(
        &state.db,
        &user,
        "node_updated",
        &format!("node:{id}"),
        Some(&name),
    )
    .await;
    Ok(Json(node_info(&state, id).await?))
}

/// `DELETE /v0/admin/nodes/{id}` — remove a node without servers. The local
/// node cannot be removed.
pub async fn delete(
    State(state): State<AppState>,
    jar: CookieJar,
    Path(id): Path<i64>,
) -> Result<StatusCode, ApiError> {
    let user = require_nodes_manage(&state, &jar).await?;
    if id == LOCAL_NODE_ID {
        return Err(bad_request("The built-in node cannot be removed."));
    }
    let node = state
        .runtime
        .node(id)
        .ok_or_else(|| not_found("Node not found."))?;
    let servers: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM servers WHERE node_id = $1")
        .bind(id)
        .fetch_one(&state.db)
        .await
        .map_err(|_| internal("Could not check the node's servers."))?;
    if servers > 0 {
        return Err(conflict(format!(
            "\"{}\" still has {servers} server{}. Delete them first.",
            node.name,
            if servers == 1 { "" } else { "s" }
        )));
    }
    // The foreign key from servers keeps a server from being created on
    // the node between the count and the delete.
    sqlx::query("DELETE FROM nodes WHERE id = $1")
        .bind(id)
        .execute(&state.db)
        .await
        .map_err(|_| conflict("The node got a server meanwhile. Try again."))?;
    state
        .runtime
        .reload()
        .await
        .map_err(|_| internal("The node was removed, but reloading failed."))?;
    audit::record(
        &state.db,
        &user,
        "node_deleted",
        &format!("node:{id}"),
        Some(&node.name),
    )
    .await;
    Ok(StatusCode::NO_CONTENT)
}

// ---------------------------------------------------------------------------
// Agent snippets
// ---------------------------------------------------------------------------

pub struct Snippets {
    pub docker_run: String,
    pub compose: String,
}

/// Image the snippets start.
const AGENT_IMAGE: &str = "ghcr.io/lodestonepanel/lodestone-node:latest";

/// `docker run` and compose snippets that start an agent with `token`,
/// following `deploy/node/compose.yaml`.
pub fn agent_snippets(token: &str, port_base: u16) -> Snippets {
    let docker_run = format!(
        "docker run -d --name lodestone-node --restart unless-stopped \\\n  \
         -p {AGENT_PORT}:{AGENT_PORT} \\\n  \
         -v /var/run/docker.sock:/var/run/docker.sock \\\n  \
         -e LODESTONE_NODE_TOKEN={token} \\\n  \
         -e MC_PORT_BASE={port_base} \\\n  \
         --network host \\\n  \
         {AGENT_IMAGE}"
    );
    let compose = format!(
        "services:\n  \
           lodestone-node:\n    \
             image: {AGENT_IMAGE}\n    \
             restart: unless-stopped\n    \
             # Host networking: servers publish their ports on this machine and\n    \
             # the agent checks them there.\n    \
             network_mode: host\n    \
             environment:\n      \
               LODESTONE_NODE_TOKEN: \"{token}\"\n      \
               MC_PORT_BASE: \"{port_base}\"\n    \
             volumes:\n      \
               - /var/run/docker.sock:/var/run/docker.sock\n"
    );
    Snippets {
        docker_run,
        compose,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

    fn candidate(id: i64, free: Option<u64>) -> Candidate {
        Candidate {
            id,
            enabled: true,
            online: true,
            free_memory_bytes: free,
        }
    }

    #[test]
    fn default_node_has_the_most_free_memory() {
        let nodes = [
            candidate(1, Some(4 << 30)),
            candidate(2, Some(12 << 30)),
            candidate(3, Some(8 << 30)),
        ];
        assert_eq!(default_node(&nodes), Some(2));
    }

    #[test]
    fn default_node_skips_disabled_and_offline_nodes() {
        let mut nodes = [
            candidate(1, Some(1 << 30)),
            candidate(2, Some(12 << 30)),
            candidate(3, Some(8 << 30)),
        ];
        nodes[1].enabled = false;
        assert_eq!(default_node(&nodes), Some(3));
        nodes[2].online = false;
        assert_eq!(default_node(&nodes), Some(1));
        nodes[0].enabled = false;
        assert_eq!(default_node(&nodes), None);
    }

    #[test]
    fn default_node_prefers_known_figures_then_low_ids() {
        assert_eq!(
            default_node(&[candidate(1, None), candidate(2, Some(1))]),
            Some(2)
        );
        assert_eq!(
            default_node(&[candidate(2, None), candidate(1, None)]),
            Some(1)
        );
        assert_eq!(
            default_node(&[candidate(3, Some(5)), candidate(2, Some(5))]),
            Some(2)
        );
        // A single-node install always lands on the local node.
        assert_eq!(default_node(&[candidate(LOCAL_NODE_ID, None)]), Some(1));
    }

    #[test]
    fn free_memory_falls_back_to_total_minus_usage() {
        let reported = HostResources {
            memory_total_bytes: Some(16),
            memory_available_bytes: Some(10),
            ..HostResources::default()
        };
        assert_eq!(free_memory(&reported, 3), Some(10));
        let total_only = HostResources {
            memory_total_bytes: Some(16),
            ..HostResources::default()
        };
        assert_eq!(free_memory(&total_only, 3), Some(13));
        assert_eq!(free_memory(&HostResources::default(), 3), None);
    }

    #[tokio::test]
    async fn allocates_ports_per_node() {
        // Node A uses 25565 and 25566; node B uses nothing yet. Both share
        // the same base, and each gets its own lowest free port.
        let node_a: HashSet<i64> = [25565, 25566].into();
        let node_b: HashSet<i64> = HashSet::new();
        let all_free = |batch: Vec<u16>| async move { Ok(batch) };
        assert_eq!(
            allocate_port(25565, &node_a, all_free).await,
            Ok(Some(25567))
        );
        assert_eq!(
            allocate_port(25565, &node_b, all_free).await,
            Ok(Some(25565))
        );

        // Something else listens on 25567 on node A's host.
        let busy = |batch: Vec<u16>| async move {
            Ok(batch.into_iter().filter(|port| *port != 25567).collect())
        };
        assert_eq!(allocate_port(25565, &node_a, busy).await, Ok(Some(25568)));

        // A whole batch taken moves on to the next one.
        let first_batch_busy = |batch: Vec<u16>| async move {
            Ok(batch.into_iter().filter(|port| *port >= 30000).collect())
        };
        assert_eq!(
            allocate_port(29990, &node_b, first_batch_busy).await,
            Ok(Some(30000))
        );

        // An unreachable node fails the allocation instead of guessing.
        let unreachable = |_: Vec<u16>| async move { Err::<Vec<u16>, _>("offline".to_string()) };
        assert!(allocate_port(25565, &node_b, unreachable).await.is_err());
        // Nothing left at the top of the range.
        let none = |_: Vec<u16>| async move { Ok(Vec::new()) };
        assert_eq!(allocate_port(65530, &node_b, none).await, Ok(None));
    }

    #[test]
    fn parses_host_figures() {
        let meminfo = "MemTotal:       16314564 kB\nMemFree:  1 kB\nMemAvailable:    8157282 kB\n";
        assert_eq!(
            parse_meminfo(meminfo),
            (Some(16314564 * 1024), Some(8157282 * 1024))
        );
        let df = "Filesystem 1024-blocks Used Available Capacity Mounted on\n/dev/sda1 100 40 60 40% /\n";
        assert_eq!(parse_df(df), Some((100 * 1024, 60 * 1024)));
    }

    #[test]
    fn validates_node_input() {
        assert!(validate_name("node-1").is_ok());
        assert!(validate_name("local").is_err());
        assert!(validate_name("bad name").is_err());
        assert!(validate_name("").is_err());
        assert_eq!(
            validate_url("https://node.example.com:8443/").unwrap(),
            "https://node.example.com:8443"
        );
        assert!(validate_url("ftp://x").is_err());
        assert!(validate_url("node:8443").is_err());
        assert!(validate_host("mc.example.com").is_ok());
        assert!(validate_host("").is_ok());
        assert!(validate_host("a b").is_err());
    }

    #[test]
    fn snippets_carry_the_token() {
        let snippets = agent_snippets("abc123", 30000);
        assert!(snippets.docker_run.contains("LODESTONE_NODE_TOKEN=abc123"));
        assert!(snippets.docker_run.contains("MC_PORT_BASE=30000"));
        assert!(
            snippets
                .compose
                .contains("LODESTONE_NODE_TOKEN: \"abc123\"")
        );
    }
}
