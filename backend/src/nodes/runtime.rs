//! The panel's container runtime across nodes.
//!
//! [`NodeRuntime`] is one node's runtime: `Local` drives this machine through
//! `lodestone_runtime::Runtime` exactly as a single-node panel always did,
//! `Remote` talks to a node agent through [`NodeClient`]. [`Runtimes`] holds
//! all nodes and offers the old `Runtime` methods, routing each call to the
//! node the container's server lives on (`servers.node_id`) and merging the
//! panel-wide calls (`states`, `stats`, `volume_sizes`) across nodes. Nodes
//! that are offline are skipped there, so one unreachable machine never
//! breaks the others.
//!
//! The process-based APIs (`file_command`, `follow_logs`) return
//! [`FileCommand`] and [`LogFollow`], which wrap either a local child process
//! or the agent's framed HTTP / WebSocket streams.

use std::{
    collections::HashMap,
    io,
    sync::{
        Arc, Mutex, RwLock,
        atomic::{AtomicBool, Ordering},
    },
};

use bytes::Bytes;
use futures_util::{SinkExt, Stream, StreamExt, stream::BoxStream};
use lodestone_protocol::{self as protocol, frames};
use tokio::{
    io::{AsyncBufReadExt, AsyncWriteExt, BufReader, Lines},
    process::{Child, ChildStderr, ChildStdin, ChildStdout},
    sync::mpsc,
};
use tokio_util::io::ReaderStream;

use super::{
    LOCAL_NODE_ID,
    client::{ClientError, HostResources, NodeClient},
    secret::SecretKey,
};
use crate::{
    containers::{
        ContainerStats, Exposure, Limits, PowerAction, PowerError, Runtime, Software,
        TemplateSettings,
    },
    db::Db,
};

/// One node's runtime.
#[derive(Clone, Debug)]
pub enum NodeRuntime {
    Local(Arc<Runtime>),
    Remote(Arc<NodeClient>),
}

/// What the last health check found out about a node.
#[derive(Debug, Clone, Default)]
pub struct NodeHealth {
    pub agent_version: String,
    pub runtime: String,
    pub runtime_available: bool,
    pub protocol_version: u32,
    pub resources: HostResources,
    /// Why the node is offline, when it is.
    pub error: Option<String>,
}

/// A node as the panel knows it (a row of `nodes` plus live status).
#[derive(Debug)]
pub struct NodeHandle {
    pub id: i64,
    pub name: String,
    pub url: String,
    pub public_host: String,
    pub port_base: u16,
    pub sftp_port_base: u16,
    pub enabled: bool,
    pub runtime: NodeRuntime,
    online: AtomicBool,
    health: Mutex<NodeHealth>,
}

impl NodeHandle {
    pub fn is_local(&self) -> bool {
        matches!(self.runtime, NodeRuntime::Local(_))
    }

    pub fn is_online(&self) -> bool {
        self.online.load(Ordering::Relaxed)
    }

    pub fn health(&self) -> NodeHealth {
        self.health
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clone()
    }

    pub fn set_health(&self, online: bool, health: NodeHealth) {
        self.online.store(online, Ordering::Relaxed);
        *self
            .health
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner()) = health;
    }

    /// A call found the node unreachable: treat it as offline until the next
    /// health check succeeds.
    fn mark_unreachable(&self, error: &ClientError) {
        if self.online.swap(false, Ordering::Relaxed) {
            tracing::warn!("Node {} is unreachable: {error}", self.name);
        }
        let mut health = self
            .health
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        health.error = Some(error.message());
    }

    fn offline_error(&self) -> String {
        format!("The node \"{}\" is offline.", self.name)
    }

    /// Track unreachable errors while passing results through.
    fn observe<T>(&self, result: Result<T, ClientError>) -> Result<T, ClientError> {
        if let Err(error) = &result
            && error.is_unreachable()
        {
            self.mark_unreachable(error);
        }
        result
    }
}

/// A row of `nodes` the registry is built from.
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct NodeRow {
    pub id: i64,
    pub name: String,
    pub url: String,
    pub token_encrypted: String,
    pub public_host: String,
    pub port_base: i64,
    pub sftp_port_base: i64,
    pub enabled: i64,
}

/// All nodes, and the routing of containers to them. Cheap to clone; clones
/// share the same registry.
#[derive(Clone)]
pub struct Runtimes {
    db: Db,
    local: Arc<Runtime>,
    key: SecretKey,
    nodes: Arc<RwLock<HashMap<i64, Arc<NodeHandle>>>>,
    /// Container name → node id. Servers never move between nodes, so
    /// entries stay valid for the life of the container.
    placement: Arc<RwLock<HashMap<String, i64>>>,
}

fn read<T>(lock: &RwLock<T>) -> std::sync::RwLockReadGuard<'_, T> {
    lock.read().unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn write<T>(lock: &RwLock<T>) -> std::sync::RwLockWriteGuard<'_, T> {
    lock.write()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// The server container a name belongs to: SFTP sidecars live next to their
/// server.
fn owning_container(container: &str) -> &str {
    container.strip_suffix("-sftp").unwrap_or(container)
}

impl Runtimes {
    /// A registry holding only the built-in local node; call [`reload`]
    /// to add the nodes from the database.
    ///
    /// [`reload`]: Self::reload
    pub fn new(db: Db, local: Runtime, key: SecretKey) -> Self {
        let local = Arc::new(local);
        let runtimes = Self {
            db,
            key,
            nodes: Arc::default(),
            placement: Arc::default(),
            local,
        };
        let handle = runtimes.build_handle(
            &NodeRow {
                id: LOCAL_NODE_ID,
                name: "local".into(),
                url: "local".into(),
                token_encrypted: String::new(),
                public_host: String::new(),
                port_base: i64::from(runtimes.local.port_base),
                sftp_port_base: i64::from(crate::sftp::sftp_port_base()),
                enabled: 1,
            },
            None,
        );
        write(&runtimes.nodes).insert(LOCAL_NODE_ID, Arc::new(handle));
        runtimes
    }

    pub fn key(&self) -> &SecretKey {
        &self.key
    }

    pub fn local(&self) -> &Arc<Runtime> {
        &self.local
    }

    fn build_handle(&self, row: &NodeRow, previous: Option<&NodeHandle>) -> NodeHandle {
        let local = row.id == LOCAL_NODE_ID;
        let (runtime, problem) = if local {
            (NodeRuntime::Local(self.local.clone()), None)
        } else {
            match self.key.decrypt(&row.token_encrypted) {
                Some(token) => (
                    NodeRuntime::Remote(Arc::new(NodeClient::new(&row.url, &token))),
                    None,
                ),
                None => (
                    NodeRuntime::Remote(Arc::new(NodeClient::new(&row.url, ""))),
                    Some(
                        "The node token cannot be decrypted. Check NODE_SECRET_KEY or create the node again."
                            .to_string(),
                    ),
                ),
            }
        };
        let (online, health) = match (previous, &problem) {
            (_, Some(problem)) => (
                false,
                NodeHealth {
                    error: Some(problem.clone()),
                    ..NodeHealth::default()
                },
            ),
            // Keep the live status across edits of the same node and URL.
            (Some(previous), None) if previous.url == row.url => {
                (previous.is_online(), previous.health())
            }
            // New nodes count as online until the first health check says
            // otherwise; calls to an unreachable one fail fast after that.
            _ => (true, NodeHealth::default()),
        };
        NodeHandle {
            id: row.id,
            name: row.name.clone(),
            url: row.url.clone(),
            public_host: row.public_host.clone(),
            port_base: if local {
                self.local.port_base
            } else {
                u16::try_from(row.port_base).unwrap_or(lodestone_runtime::DEFAULT_CONTAINER_PORT)
            },
            sftp_port_base: if local {
                crate::sftp::sftp_port_base()
            } else {
                u16::try_from(row.sftp_port_base).unwrap_or(2022)
            },
            enabled: row.enabled != 0,
            runtime,
            online: AtomicBool::new(online && problem.is_none()),
            health: Mutex::new(health),
        }
    }

    /// Re-read `nodes` after it changed.
    pub async fn reload(&self) -> Result<(), sqlx::Error> {
        let rows: Vec<NodeRow> = sqlx::query_as(
            "SELECT id, name, url, token_encrypted, public_host, port_base, sftp_port_base,
                    enabled
               FROM nodes",
        )
        .fetch_all(&self.db)
        .await?;
        let previous = read(&self.nodes).clone();
        let mut next = HashMap::with_capacity(rows.len().max(1));
        for row in &rows {
            let handle = self.build_handle(row, previous.get(&row.id).map(Arc::as_ref));
            next.insert(row.id, Arc::new(handle));
        }
        // The local node always exists, even if its row went missing.
        if !next.contains_key(&LOCAL_NODE_ID)
            && let Some(local) = previous.get(&LOCAL_NODE_ID)
        {
            next.insert(LOCAL_NODE_ID, local.clone());
        }
        *write(&self.nodes) = next;
        Ok(())
    }

    /// Why servers on node `id` cannot be reached right now, if they cannot.
    pub fn offline_reason(&self, id: i64) -> Option<String> {
        match self.node(id) {
            None => Some(format!("The server's node (id {id}) no longer exists.")),
            Some(node) if !node.is_local() && !node.is_online() => Some(node.offline_error()),
            Some(_) => None,
        }
    }

    pub fn node(&self, id: i64) -> Option<Arc<NodeHandle>> {
        read(&self.nodes).get(&id).cloned()
    }

    /// All nodes, ordered by id.
    pub fn nodes(&self) -> Vec<Arc<NodeHandle>> {
        let mut nodes: Vec<_> = read(&self.nodes).values().cloned().collect();
        nodes.sort_by_key(|node| node.id);
        nodes
    }

    /// Remember where a new server's container lives.
    pub fn remember(&self, container: &str, node_id: i64) {
        write(&self.placement).insert(container.to_string(), node_id);
    }

    /// The node a container runs on. Unknown containers belong to the local
    /// node, like everything did before nodes existed.
    pub async fn node_id_of(&self, container: &str) -> i64 {
        let container = owning_container(container);
        if let Some(id) = read(&self.placement).get(container) {
            return *id;
        }
        let found: Option<i64> =
            sqlx::query_scalar("SELECT node_id FROM servers WHERE container_name = $1")
                .bind(container)
                .fetch_optional(&self.db)
                .await
                .ok()
                .flatten();
        match found {
            Some(id) => {
                self.remember(container, id);
                id
            }
            None => LOCAL_NODE_ID,
        }
    }

    async fn handle_of(&self, container: &str) -> Result<Arc<NodeHandle>, String> {
        let id = self.node_id_of(container).await;
        self.node(id)
            .ok_or_else(|| format!("The server's node (id {id}) no longer exists."))
    }

    /// The handle for a targeted call: missing or offline nodes fail fast.
    async fn target(&self, container: &str) -> Result<Arc<NodeHandle>, String> {
        let handle = self.handle_of(container).await?;
        if !handle.is_local() && !handle.is_online() {
            return Err(handle.offline_error());
        }
        Ok(handle)
    }

    // -- Targeted calls ----------------------------------------------------

    pub async fn state(&self, container: &str) -> Option<String> {
        let handle = self.target(container).await.ok()?;
        match &handle.runtime {
            NodeRuntime::Local(runtime) => runtime.state(container).await,
            NodeRuntime::Remote(client) => handle.observe(client.state(container).await).ok()?,
        }
    }

    pub async fn power(&self, container: &str, action: PowerAction) -> Result<(), PowerError> {
        let handle = self.target(container).await.map_err(PowerError::Failed)?;
        match &handle.runtime {
            NodeRuntime::Local(runtime) => runtime.power(container, action).await,
            NodeRuntime::Remote(client) => client.power(container, action).await,
        }
    }

    pub async fn change_exposure(
        &self,
        container: &str,
        server_id: i64,
        host_port: u16,
        limits: Limits,
        exposure: Exposure,
        network_alias: Option<&str>,
    ) -> Result<(), PowerError> {
        let handle = self.target(container).await.map_err(PowerError::Failed)?;
        match &handle.runtime {
            NodeRuntime::Local(runtime) => {
                runtime
                    .change_exposure(
                        container,
                        server_id,
                        host_port,
                        limits,
                        exposure,
                        network_alias,
                    )
                    .await
            }
            NodeRuntime::Remote(client) => {
                client
                    .change_exposure(
                        container,
                        server_id,
                        host_port,
                        limits,
                        exposure,
                        network_alias,
                    )
                    .await
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn create_minecraft(
        &self,
        container: &str,
        host_port: u16,
        motd: &str,
        software: Software,
        server_id: i64,
        limits: Limits,
        template: &TemplateSettings,
        version: Option<&str>,
        build: Option<&str>,
    ) -> Result<(), String> {
        let handle = self.target(container).await?;
        match &handle.runtime {
            NodeRuntime::Local(runtime) => {
                runtime
                    .create_minecraft(
                        container, host_port, motd, software, server_id, limits, template, version,
                        build,
                    )
                    .await
            }
            NodeRuntime::Remote(client) => {
                client
                    .create_minecraft(
                        container, host_port, motd, software, server_id, limits, template, version,
                        build,
                    )
                    .await
            }
        }
    }

    pub async fn create_image(
        &self,
        container: &str,
        host_port: u16,
        image: &str,
        server_id: i64,
        limits: Limits,
        template: &TemplateSettings,
    ) -> Result<(), String> {
        let handle = self.target(container).await?;
        match &handle.runtime {
            NodeRuntime::Local(runtime) => {
                runtime
                    .create_image(container, host_port, image, server_id, limits, template)
                    .await
            }
            NodeRuntime::Remote(client) => {
                client
                    .create_image(container, host_port, image, server_id, limits, template)
                    .await
            }
        }
    }

    pub async fn create_blank(
        &self,
        container: &str,
        server_id: i64,
        limits: Limits,
    ) -> Result<(), String> {
        let handle = self.target(container).await?;
        match &handle.runtime {
            NodeRuntime::Local(runtime) => runtime.create_blank(container, server_id, limits).await,
            NodeRuntime::Remote(client) => client.create_blank(container, server_id, limits).await,
        }
    }

    pub async fn seed_file(
        &self,
        container: &str,
        name: &str,
        content: &str,
    ) -> Result<(), String> {
        let handle = self.target(container).await?;
        match &handle.runtime {
            NodeRuntime::Local(runtime) => runtime.seed_file(container, name, content).await,
            NodeRuntime::Remote(client) => client.seed_file(container, name, content).await,
        }
    }

    pub async fn prepare_volume(&self, container: &str) -> Result<(), String> {
        let handle = self.target(container).await?;
        match &handle.runtime {
            NodeRuntime::Local(runtime) => runtime.prepare_volume(container).await,
            NodeRuntime::Remote(client) => client.prepare_volume(container).await,
        }
    }

    pub async fn remove_service(&self, container: &str) -> Result<(), String> {
        let handle = self.target(container).await?;
        match &handle.runtime {
            NodeRuntime::Local(runtime) => runtime.remove_service(container).await,
            NodeRuntime::Remote(client) => client.remove_service(container).await,
        }
    }

    pub async fn create_sftp(
        &self,
        container: &str,
        server_id: i64,
        host_port: u16,
        exposure: Exposure,
        user: &str,
        password: &str,
    ) -> Result<(), String> {
        let handle = self.target(container).await?;
        match &handle.runtime {
            NodeRuntime::Local(runtime) => {
                runtime
                    .create_sftp(container, server_id, host_port, exposure, user, password)
                    .await
            }
            NodeRuntime::Remote(client) => {
                client
                    .create_sftp(container, server_id, host_port, exposure, user, password)
                    .await
            }
        }
    }

    pub async fn remove_sftp(&self, container: &str) -> Result<(), String> {
        let handle = self.target(container).await?;
        match &handle.runtime {
            NodeRuntime::Local(runtime) => runtime.remove_sftp(container).await,
            NodeRuntime::Remote(client) => client.remove_sftp(container).await,
        }
    }

    pub async fn logs(&self, container: &str) -> Option<String> {
        let handle = self.target(container).await.ok()?;
        match &handle.runtime {
            NodeRuntime::Local(runtime) => runtime.logs(container).await,
            NodeRuntime::Remote(client) => {
                handle.observe(client.logs(container, None).await).ok()?
            }
        }
    }

    pub async fn logs_since(&self, container: &str, unix_seconds: i64) -> Option<String> {
        let handle = self.target(container).await.ok()?;
        match &handle.runtime {
            NodeRuntime::Local(runtime) => runtime.logs_since(container, unix_seconds).await,
            NodeRuntime::Remote(client) => handle
                .observe(client.logs(container, Some(unix_seconds)).await)
                .ok()?,
        }
    }

    pub async fn rcon(&self, container: &str, command: &str) -> Result<String, String> {
        let handle = self.target(container).await?;
        match &handle.runtime {
            NodeRuntime::Local(runtime) => runtime.rcon(container, command).await,
            NodeRuntime::Remote(client) => client.rcon(container, command).await,
        }
    }

    pub async fn follow_logs(&self, container: &str, tail: u32) -> io::Result<LogFollow> {
        let handle = self.target(container).await.map_err(io::Error::other)?;
        match &handle.runtime {
            NodeRuntime::Local(runtime) => LogFollow::local(runtime.follow_logs(container, tail)?),
            NodeRuntime::Remote(client) => {
                let stream = handle
                    .observe(client.follow_logs(container, tail).await)
                    .map_err(|error| io::Error::other(error.message()))?;
                Ok(LogFollow(LogInner::Remote(Box::new(stream))))
            }
        }
    }

    /// A program run against the container's data volume (see
    /// `Runtime::file_command`). Append its arguments, then run it; the node
    /// is looked up when it runs.
    pub fn file_command(&self, container: &str, stdin: bool) -> FileCommand {
        FileCommand {
            runtimes: self.clone(),
            container: container.to_string(),
            stdin,
            args: Vec::new(),
        }
    }

    async fn file_target(&self, container: &str) -> Target {
        match self.target(container).await {
            Ok(handle) => match &handle.runtime {
                NodeRuntime::Local(runtime) => Target::Local(runtime.clone()),
                NodeRuntime::Remote(client) => Target::Remote(client.clone()),
            },
            Err(error) => Target::Unavailable(error),
        }
    }

    // -- Panel-wide calls --------------------------------------------------

    /// Nodes to ask for panel-wide figures: the local one plus remote nodes
    /// that are online.
    fn reachable(&self) -> Vec<Arc<NodeHandle>> {
        self.nodes()
            .into_iter()
            .filter(|node| node.is_local() || node.is_online())
            .collect()
    }

    /// States of all Lodestone containers on every reachable node.
    pub async fn states(&self) -> HashMap<String, String> {
        let calls = self.reachable().into_iter().map(|node| async move {
            match &node.runtime {
                NodeRuntime::Local(runtime) => runtime.states().await,
                NodeRuntime::Remote(client) => {
                    node.observe(client.states().await).unwrap_or_default()
                }
            }
        });
        futures_util::future::join_all(calls)
            .await
            .into_iter()
            .flatten()
            .collect()
    }

    /// Stats of the given running containers, asked of their nodes.
    pub async fn stats(&self, containers: &[String]) -> HashMap<String, ContainerStats> {
        let mut by_node: HashMap<i64, Vec<String>> = HashMap::new();
        for container in containers {
            by_node
                .entry(self.node_id_of(container).await)
                .or_default()
                .push(container.clone());
        }
        let calls = by_node.into_iter().filter_map(|(id, names)| {
            let node = self.node(id)?;
            (node.is_local() || node.is_online()).then_some((node, names))
        });
        let calls = calls.map(|(node, names)| async move {
            match &node.runtime {
                NodeRuntime::Local(runtime) => runtime.stats(&names).await,
                NodeRuntime::Remote(client) => {
                    node.observe(client.stats(&names).await).unwrap_or_default()
                }
            }
        });
        futures_util::future::join_all(calls)
            .await
            .into_iter()
            .flatten()
            .collect()
    }

    /// Sizes of all Lodestone volumes on every reachable node.
    pub async fn volume_sizes(&self) -> HashMap<String, u64> {
        let calls = self.reachable().into_iter().map(|node| async move {
            match &node.runtime {
                NodeRuntime::Local(runtime) => runtime.volume_sizes().await,
                NodeRuntime::Remote(client) => node
                    .observe(client.volume_sizes().await)
                    .unwrap_or_default(),
            }
        });
        futures_util::future::join_all(calls)
            .await
            .into_iter()
            .flatten()
            .collect()
    }
}

impl NodeHandle {
    /// Of `ports`, the ones nothing on this node listens on.
    pub async fn free_ports(&self, ports: &[u16]) -> Result<Vec<u16>, String> {
        match &self.runtime {
            NodeRuntime::Local(_) => Ok(ports
                .iter()
                .copied()
                .filter(|port| lodestone_runtime::host_port_is_free(*port))
                .collect()),
            NodeRuntime::Remote(client) => {
                if !self.is_online() {
                    return Err(self.offline_error());
                }
                self.observe(client.free_ports(ports).await)
                    .map_err(|error| error.message())
            }
        }
    }
}

// ---------------------------------------------------------------------------
// File commands
// ---------------------------------------------------------------------------

enum Target {
    Local(Arc<Runtime>),
    Remote(Arc<NodeClient>),
    Unavailable(String),
}

/// Exit status of a file command.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CommandStatus {
    success: bool,
    code: Option<i32>,
}

impl CommandStatus {
    pub fn success(&self) -> bool {
        self.success
    }

    pub fn code(&self) -> Option<i32> {
        self.code
    }
}

/// Collected output of a file command (like `std::process::Output`).
#[derive(Debug, Clone)]
pub struct CommandOutput {
    pub status: CommandStatus,
    pub stdout: Vec<u8>,
    pub stderr: Vec<u8>,
}

impl From<std::process::Output> for CommandOutput {
    fn from(output: std::process::Output) -> Self {
        Self {
            status: CommandStatus {
                success: output.status.success(),
                code: output.status.code(),
            },
            stdout: output.stdout,
            stderr: output.stderr,
        }
    }
}

/// A program to run against a server's data volume, locally or on its node.
pub struct FileCommand {
    runtimes: Runtimes,
    container: String,
    stdin: bool,
    args: Vec<String>,
}

impl FileCommand {
    pub fn arg(&mut self, arg: impl AsRef<str>) -> &mut Self {
        self.args.push(arg.as_ref().to_string());
        self
    }

    pub fn args<I, S>(&mut self, args: I) -> &mut Self
    where
        I: IntoIterator<Item = S>,
        S: AsRef<str>,
    {
        self.args
            .extend(args.into_iter().map(|arg| arg.as_ref().to_string()));
        self
    }

    fn local_command(&self, runtime: &Runtime) -> tokio::process::Command {
        let mut command = runtime.file_command(&self.container, self.stdin);
        command.args(&self.args);
        command
    }

    /// Run to completion and collect stdout and stderr. Dropping the future
    /// kills the program (locally, or by closing the connection to the node).
    pub async fn output(&mut self) -> io::Result<CommandOutput> {
        match &self.runtimes.file_target(&self.container).await {
            Target::Local(runtime) => {
                let mut command = self.local_command(runtime);
                Ok(command.output().await?.into())
            }
            Target::Remote(client) => {
                let stream = client
                    .exec(&self.container, &self.args, None)
                    .await
                    .map_err(|error| io::Error::other(error.message()))?;
                collect_frames(stream).await
            }
            Target::Unavailable(error) => Err(io::Error::other(error.clone())),
        }
    }

    /// Start the program with stdin open, stdout discarded and stderr
    /// collected.
    pub async fn spawn_writer(&mut self) -> io::Result<FileWriter> {
        self.stdin = true;
        match &self.runtimes.file_target(&self.container).await {
            Target::Local(runtime) => {
                let mut command = self.local_command(runtime);
                let mut child = command
                    .stdout(std::process::Stdio::null())
                    .stderr(std::process::Stdio::piped())
                    .spawn()?;
                let stdin = child
                    .stdin
                    .take()
                    .ok_or_else(|| io::Error::other("stdin is not piped"))?;
                Ok(FileWriter(WriterInner::Local {
                    stdin: Some(stdin),
                    child,
                }))
            }
            Target::Remote(client) => {
                let (sender, receiver) = mpsc::channel::<io::Result<Bytes>>(4);
                let body = reqwest::Body::wrap_stream(tokio_stream_from(receiver));
                let client = client.clone();
                let container = self.container.clone();
                let args = self.args.clone();
                // The request runs while the caller writes; its response
                // (the framed output) is collected when they finish.
                let response = tokio::spawn(async move {
                    let stream = client
                        .exec(&container, &args, Some(body))
                        .await
                        .map_err(|error| io::Error::other(error.message()))?;
                    collect_frames(stream).await
                });
                Ok(FileWriter(WriterInner::Remote {
                    sender: Some(sender),
                    response,
                }))
            }
            Target::Unavailable(error) => Err(io::Error::other(error.clone())),
        }
    }

    /// Start the program and stream its stdout (stderr is discarded). The
    /// program ends when the stream is dropped.
    pub async fn spawn_reader(&mut self) -> io::Result<BoxStream<'static, io::Result<Bytes>>> {
        match &self.runtimes.file_target(&self.container).await {
            Target::Local(runtime) => {
                let mut command = self.local_command(runtime);
                let mut child = command
                    .stdout(std::process::Stdio::piped())
                    .stderr(std::process::Stdio::null())
                    .spawn()?;
                let stdout = child
                    .stdout
                    .take()
                    .ok_or_else(|| io::Error::other("stdout is not piped"))?;
                // The child is killed on drop; keep it alive until it
                // finishes streaming. If the client disconnects, the closed
                // pipe ends it.
                tokio::spawn(async move {
                    let _ = child.wait().await;
                });
                Ok(ReaderStream::new(stdout).boxed())
            }
            Target::Remote(client) => {
                let stream = client
                    .exec(&self.container, &self.args, None)
                    .await
                    .map_err(|error| io::Error::other(error.message()))?;
                Ok(stdout_frames(stream).boxed())
            }
            Target::Unavailable(error) => Err(io::Error::other(error.clone())),
        }
    }
}

fn tokio_stream_from(
    mut receiver: mpsc::Receiver<io::Result<Bytes>>,
) -> impl Stream<Item = io::Result<Bytes>> + Send + 'static {
    futures_util::stream::poll_fn(move |cx| receiver.poll_recv(cx))
}

/// Decode a framed body into collected output.
async fn collect_frames(
    stream: impl Stream<Item = Result<Bytes, reqwest::Error>>,
) -> io::Result<CommandOutput> {
    let mut stream = std::pin::pin!(stream);
    let mut decoder = frames::FrameDecoder::new();
    let mut stdout = Vec::new();
    let mut stderr = Vec::new();
    loop {
        while let Some(frame) = decoder
            .next_frame()
            .map_err(|error| io::Error::other(format!("Invalid output from the node: {error}")))?
        {
            match frame {
                frames::Frame::Stdout(data) => stdout.extend(data),
                frames::Frame::Stderr(data) => stderr.extend(data),
                frames::Frame::Exit(status) => {
                    return Ok(CommandOutput {
                        status: CommandStatus {
                            success: status.success,
                            code: status.code,
                        },
                        stdout,
                        stderr,
                    });
                }
                frames::Frame::Error(error) => return Err(io::Error::other(error.message)),
            }
        }
        match stream.next().await {
            Some(Ok(chunk)) => decoder.push(&chunk),
            Some(Err(error)) => return Err(io::Error::other(error.to_string())),
            None => {
                return Err(io::Error::other(match decoder.finish() {
                    Err(error) => format!("Invalid output from the node: {error}"),
                    Ok(()) => "The node ended the output early.".to_string(),
                }));
            }
        }
    }
}

/// Only the stdout payloads of a framed body; an `error` frame or a broken
/// body ends the stream with an error.
fn stdout_frames(
    stream: impl Stream<Item = Result<Bytes, reqwest::Error>> + Send + 'static,
) -> impl Stream<Item = io::Result<Bytes>> + Send + 'static {
    let state = (Box::pin(stream), frames::FrameDecoder::new(), false);
    futures_util::stream::unfold(state, |(mut stream, mut decoder, done)| async move {
        if done {
            return None;
        }
        loop {
            match decoder.next_frame() {
                Ok(Some(frames::Frame::Stdout(data))) => {
                    return Some((Ok(Bytes::from(data)), (stream, decoder, false)));
                }
                Ok(Some(frames::Frame::Stderr(_))) => continue,
                Ok(Some(frames::Frame::Exit(_))) => return None,
                Ok(Some(frames::Frame::Error(error))) => {
                    return Some((
                        Err(io::Error::other(error.message)),
                        (stream, decoder, true),
                    ));
                }
                Err(error) => {
                    return Some((
                        Err(io::Error::other(error.to_string())),
                        (stream, decoder, true),
                    ));
                }
                Ok(None) => {}
            }
            match stream.next().await {
                Some(Ok(chunk)) => decoder.push(&chunk),
                Some(Err(error)) => {
                    return Some((
                        Err(io::Error::other(error.to_string())),
                        (stream, decoder, true),
                    ));
                }
                None => {
                    return Some((
                        Err(io::Error::other("The node ended the output early.")),
                        (stream, decoder, true),
                    ));
                }
            }
        }
    })
}

/// A running file command whose stdin the caller writes.
pub struct FileWriter(WriterInner);

// One per running command; the size difference does not matter.
#[allow(clippy::large_enum_variant)]
enum WriterInner {
    Local {
        stdin: Option<ChildStdin>,
        child: Child,
    },
    Remote {
        sender: Option<mpsc::Sender<io::Result<Bytes>>>,
        response: tokio::task::JoinHandle<io::Result<CommandOutput>>,
    },
}

impl FileWriter {
    /// Write to the program's stdin. Fails once the program has exited.
    pub async fn write_all(&mut self, data: &[u8]) -> io::Result<()> {
        match &mut self.0 {
            WriterInner::Local { stdin, .. } => match stdin {
                Some(stdin) => stdin.write_all(data).await,
                None => Err(io::ErrorKind::BrokenPipe.into()),
            },
            WriterInner::Remote { sender, .. } => match sender {
                Some(sender) => sender
                    .send(Ok(Bytes::copy_from_slice(data)))
                    .await
                    .map_err(|_| io::ErrorKind::BrokenPipe.into()),
                None => Err(io::ErrorKind::BrokenPipe.into()),
            },
        }
    }

    /// Close stdin and wait for the program; stdout is empty.
    pub async fn finish(mut self) -> io::Result<CommandOutput> {
        match &mut self.0 {
            WriterInner::Local { stdin, child } => {
                drop(stdin.take());
                let mut stderr = Vec::new();
                if let Some(mut pipe) = child.stderr.take() {
                    read_to_end(&mut pipe, &mut stderr).await?;
                }
                let status = child.wait().await?;
                Ok(CommandOutput {
                    status: CommandStatus {
                        success: status.success(),
                        code: status.code(),
                    },
                    stdout: Vec::new(),
                    stderr,
                })
            }
            WriterInner::Remote { sender, response } => {
                drop(sender.take());
                response
                    .await
                    .map_err(|_| io::Error::other("The upload task stopped."))?
            }
        }
    }
}

impl Drop for FileWriter {
    fn drop(&mut self) {
        // An unfinished remote upload is cancelled, which closes the
        // connection and makes the agent stop the program.
        if let WriterInner::Remote { response, .. } = &self.0 {
            response.abort();
        }
    }
}

async fn read_to_end(pipe: &mut ChildStderr, out: &mut Vec<u8>) -> io::Result<()> {
    use tokio::io::AsyncReadExt;
    pipe.read_to_end(out).await.map(|_| ())
}

// ---------------------------------------------------------------------------
// Following logs
// ---------------------------------------------------------------------------

type WebSocket =
    tokio_tungstenite::WebSocketStream<tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>>;

/// Lines of a container's log as they are printed (stdout and stderr
/// interleaved).
pub struct LogFollow(LogInner);

// One per open log stream; the size difference does not matter.
#[allow(clippy::large_enum_variant)]
enum LogInner {
    Local {
        _child: Child,
        stdout: Option<Lines<BufReader<ChildStdout>>>,
        stderr: Option<Lines<BufReader<ChildStderr>>>,
    },
    Remote(Box<WebSocket>),
}

impl LogFollow {
    fn local(mut child: Child) -> io::Result<Self> {
        let (Some(stdout), Some(stderr)) = (child.stdout.take(), child.stderr.take()) else {
            return Err(io::Error::other("The log output is not piped."));
        };
        Ok(Self(LogInner::Local {
            _child: child,
            stdout: Some(BufReader::new(stdout).lines()),
            stderr: Some(BufReader::new(stderr).lines()),
        }))
    }

    /// The next line, or `None` once the log ended (the container stopped,
    /// or the node connection broke). Cancel-safe, for use in `select!`.
    pub async fn next_line(&mut self) -> Option<String> {
        match &mut self.0 {
            LogInner::Local { stdout, stderr, .. } => loop {
                let line = match (stdout.as_mut(), stderr.as_mut()) {
                    (None, None) => return None,
                    (Some(out), None) => (out.next_line().await, true),
                    (None, Some(err)) => (err.next_line().await, false),
                    (Some(out), Some(err)) => tokio::select! {
                        line = out.next_line() => (line, true),
                        line = err.next_line() => (line, false),
                    },
                };
                match line {
                    (Ok(Some(line)), _) => return Some(line),
                    (_, true) => *stdout = None,
                    (_, false) => *stderr = None,
                }
            },
            LogInner::Remote(socket) => loop {
                let message = socket.next().await?;
                match message {
                    Ok(tokio_tungstenite::tungstenite::Message::Text(text)) => {
                        match serde_json::from_str::<protocol::LogMessage>(&text) {
                            Ok(protocol::LogMessage::Line { line, .. }) => return Some(line),
                            Ok(protocol::LogMessage::End) => return None,
                            Ok(protocol::LogMessage::Error { message }) => {
                                tracing::warn!("Following a node log failed: {message}");
                                return None;
                            }
                            Err(_) => continue,
                        }
                    }
                    Ok(tokio_tungstenite::tungstenite::Message::Close(_)) | Err(_) => {
                        return None;
                    }
                    Ok(_) => continue,
                }
            },
        }
    }

    /// Stop following (closes the socket so the agent ends its process).
    pub async fn close(mut self) {
        if let LogInner::Remote(socket) = &mut self.0 {
            let _ = socket.close().await;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sftp_sidecars_follow_their_server() {
        assert_eq!(owning_container("lodestone-1-sftp"), "lodestone-1");
        assert_eq!(owning_container("lodestone-1"), "lodestone-1");
    }

    fn framed(frames_: &[frames::Frame]) -> Vec<Result<Bytes, reqwest::Error>> {
        let mut body = Vec::new();
        for frame in frames_ {
            body.extend(frame.encode());
        }
        // Split at odd places to exercise the decoder's buffering.
        body.chunks(3)
            .map(|chunk| Ok(Bytes::copy_from_slice(chunk)))
            .collect()
    }

    #[tokio::test]
    async fn collects_framed_output() {
        let body = framed(&[
            frames::Frame::Stdout(b"hello ".to_vec()),
            frames::Frame::Stderr(b"warn".to_vec()),
            frames::Frame::Stdout(b"world".to_vec()),
            frames::Frame::Exit(protocol::ExitStatus {
                success: false,
                code: Some(1),
            }),
        ]);
        let output = collect_frames(futures_util::stream::iter(body))
            .await
            .unwrap();
        assert_eq!(output.stdout, b"hello world");
        assert_eq!(output.stderr, b"warn");
        assert!(!output.status.success());
        assert_eq!(output.status.code(), Some(1));
    }

    #[tokio::test]
    async fn truncated_output_is_an_error() {
        let body = framed(&[frames::Frame::Stdout(b"partial".to_vec())]);
        assert!(
            collect_frames(futures_util::stream::iter(body))
                .await
                .is_err()
        );
        let body = framed(&[frames::Frame::Error(protocol::ExecError {
            message: "spawn failed".into(),
        })]);
        let error = collect_frames(futures_util::stream::iter(body))
            .await
            .unwrap_err();
        assert_eq!(error.to_string(), "spawn failed");
    }

    #[tokio::test]
    async fn streams_only_stdout() {
        let body = framed(&[
            frames::Frame::Stdout(b"ab".to_vec()),
            frames::Frame::Stderr(b"x".to_vec()),
            frames::Frame::Stdout(b"cd".to_vec()),
            frames::Frame::Exit(protocol::ExitStatus {
                success: true,
                code: Some(0),
            }),
        ]);
        let chunks: Vec<_> = stdout_frames(futures_util::stream::iter(body))
            .collect::<Vec<_>>()
            .await;
        let data: Vec<u8> = chunks
            .into_iter()
            .map(Result::unwrap)
            .flat_map(|chunk| chunk.to_vec())
            .collect();
        assert_eq!(data, b"abcd");
    }
}
