//! HTTP client for a remote node agent (see `crates/lodestone-protocol` and
//! its `CONTRACT.md`). Every request is signed with `Lodestone-HMAC`; each
//! method mirrors one `lodestone_runtime::Runtime` method and returns errors
//! in the same shape (`String` / `PowerError`), so callers cannot tell a
//! remote node from the local one.

use std::{collections::HashMap, time::Duration};

use bytes::Bytes;
use futures_util::Stream;
use lodestone_protocol::{self as protocol, auth, frames, routes};
use reqwest::{Method, StatusCode};
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use tokio_tungstenite::tungstenite::{self, client::IntoClientRequest, http::HeaderValue};

use crate::containers::{
    ContainerStats, Exposure, Limits, PowerAction, PowerError, Software, TemplateSettings,
};

/// Quick calls (state, stats, logs).
const SHORT_TIMEOUT: Duration = Duration::from_secs(20);
/// Health checks: a node that does not answer in time counts as offline.
const HEALTH_TIMEOUT: Duration = Duration::from_secs(5);
/// Power and exposure changes; stopping waits up to 60 s for a save.
const POWER_TIMEOUT: Duration = Duration::from_secs(180);
/// Creating a service can pull an image.
const CREATE_TIMEOUT: Duration = Duration::from_secs(11 * 60);
/// RCON: the agent gives up after 10 s.
const RCON_TIMEOUT: Duration = Duration::from_secs(20);
const CONNECT_TIMEOUT: Duration = Duration::from_secs(5);

/// Optional host figures an agent may add to its health response. They are
/// not part of protocol v1 (see the multi-node notes in TODO.md); agents that
/// do not send them simply leave these `None`.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Deserialize, Serialize)]
pub struct HostResources {
    #[serde(default)]
    pub cpu_count: Option<u32>,
    #[serde(default)]
    pub memory_total_bytes: Option<u64>,
    #[serde(default)]
    pub memory_available_bytes: Option<u64>,
    #[serde(default)]
    pub disk_total_bytes: Option<u64>,
    #[serde(default)]
    pub disk_available_bytes: Option<u64>,
}

#[derive(Debug, Clone)]
pub struct Health {
    pub response: protocol::HealthResponse,
    pub resources: HostResources,
}

#[derive(Debug)]
pub enum ClientError {
    /// The node could not be reached or the connection broke.
    Unreachable(String),
    /// The agent answered with an error body.
    Remote {
        code: protocol::ErrorCode,
        message: String,
    },
    /// The agent answered something the contract does not allow.
    Protocol(String),
}

impl ClientError {
    pub fn message(&self) -> String {
        match self {
            Self::Unreachable(error) => format!("The node could not be reached: {error}"),
            Self::Remote { message, .. } => message.clone(),
            Self::Protocol(error) => format!("The node sent an invalid response: {error}"),
        }
    }

    pub fn is_unreachable(&self) -> bool {
        matches!(self, Self::Unreachable(_))
    }
}

impl std::fmt::Display for ClientError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.message())
    }
}

fn unreachable(error: reqwest::Error) -> ClientError {
    // reqwest's Display hides the cause ("error sending request"); include it.
    let mut message = error.to_string();
    let mut source = std::error::Error::source(&error);
    while let Some(cause) = source {
        message.push_str(": ");
        message.push_str(&cause.to_string());
        source = cause.source();
    }
    ClientError::Unreachable(message)
}

/// Percent-encode a query value (`application/x-www-form-urlencoded`
/// compatible: unreserved characters stay, everything else is `%XX`).
pub fn encode_query_value(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for byte in value.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.' | b'~') {
            out.push(byte as char);
        } else {
            out.push_str(&format!("%{byte:02X}"));
        }
    }
    out
}

/// Request target of `files/exec`: one `arg=` per argument, in order.
pub fn exec_target(container: &str, args: &[String], stdin: bool) -> String {
    let mut target = routes::path(routes::CONTAINER_FILES_EXEC, container);
    for (index, arg) in args.iter().enumerate() {
        target.push(if index == 0 { '?' } else { '&' });
        target.push_str("arg=");
        target.push_str(&encode_query_value(arg));
    }
    if stdin {
        target.push_str(if args.is_empty() { "?" } else { "&" });
        target.push_str("stdin=1");
    }
    target
}

pub struct NodeClient {
    /// Base URL without a trailing slash, e.g. `https://node-1:8443`.
    base: String,
    token: String,
    http: reqwest::Client,
}

impl std::fmt::Debug for NodeClient {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("NodeClient")
            .field("base", &self.base)
            .finish_non_exhaustive()
    }
}

impl NodeClient {
    pub fn new(base: &str, token: &str) -> Self {
        let http = reqwest::Client::builder()
            .connect_timeout(CONNECT_TIMEOUT)
            .build()
            .expect("the HTTP client builds with static settings");
        Self {
            base: base.trim().trim_end_matches('/').to_string(),
            token: token.to_string(),
            http,
        }
    }

    /// The path a request target is signed with: the base URL's path (if
    /// the agent sits below a prefix) plus the route and query.
    fn signed_target(&self, target: &str) -> String {
        let prefix = reqwest::Url::parse(&self.base)
            .map(|url| url.path().trim_end_matches('/').to_string())
            .unwrap_or_default();
        format!("{prefix}{target}")
    }

    fn authorization(&self, method: &Method, target: &str, body_hash: &str) -> String {
        auth::sign(
            &self.token,
            method.as_str(),
            &self.signed_target(target),
            body_hash,
        )
        .header_value()
    }

    async fn send(
        &self,
        method: Method,
        target: &str,
        body: Option<Vec<u8>>,
        timeout: Duration,
    ) -> Result<reqwest::Response, ClientError> {
        let body = body.unwrap_or_default();
        let authorization = self.authorization(&method, target, &auth::body_hash(&body));
        let mut request = self
            .http
            .request(method, format!("{}{target}", self.base))
            .header(reqwest::header::AUTHORIZATION, authorization)
            .timeout(timeout);
        if !body.is_empty() {
            request = request
                .header(reqwest::header::CONTENT_TYPE, "application/json")
                .body(body);
        }
        let response = request.send().await.map_err(unreachable)?;
        check(response).await
    }

    async fn call<B: Serialize, T: DeserializeOwned>(
        &self,
        method: Method,
        target: &str,
        body: Option<&B>,
        timeout: Duration,
    ) -> Result<T, ClientError> {
        let body = body.map(|body| serde_json::to_vec(body).expect("request bodies serialize"));
        let response = self.send(method, target, body, timeout).await?;
        response
            .json::<T>()
            .await
            .map_err(|error| ClientError::Protocol(error.to_string()))
    }

    async fn call_empty<B: Serialize>(
        &self,
        method: Method,
        target: &str,
        body: Option<&B>,
        timeout: Duration,
    ) -> Result<(), ClientError> {
        let body = body.map(|body| serde_json::to_vec(body).expect("request bodies serialize"));
        self.send(method, target, body, timeout).await.map(|_| ())
    }

    pub async fn health(&self) -> Result<Health, ClientError> {
        let response = self
            .send(Method::GET, routes::HEALTH, None, HEALTH_TIMEOUT)
            .await?;
        let body = response.bytes().await.map_err(unreachable)?;
        let parsed: protocol::HealthResponse = serde_json::from_slice(&body)
            .map_err(|error| ClientError::Protocol(error.to_string()))?;
        let resources = serde_json::from_slice(&body).unwrap_or_default();
        Ok(Health {
            response: parsed,
            resources,
        })
    }

    /// Of `ports`, the ones nothing listens on, in order.
    pub async fn free_ports(&self, ports: &[u16]) -> Result<Vec<u16>, ClientError> {
        let mut free = Vec::new();
        for chunk in ports.chunks(256) {
            let response: protocol::PortCheckResponse = self
                .call(
                    Method::POST,
                    routes::PORTS_CHECK,
                    Some(&protocol::PortCheckRequest {
                        ports: chunk.to_vec(),
                    }),
                    SHORT_TIMEOUT,
                )
                .await?;
            free.extend(response.free);
        }
        Ok(free)
    }

    pub async fn states(&self) -> Result<HashMap<String, String>, ClientError> {
        let response: protocol::StatesResponse = self
            .call::<(), _>(Method::GET, routes::CONTAINER_STATES, None, SHORT_TIMEOUT)
            .await?;
        Ok(response.states)
    }

    pub async fn stats(
        &self,
        containers: &[String],
    ) -> Result<HashMap<String, ContainerStats>, ClientError> {
        let response: protocol::StatsResponse = self
            .call(
                Method::POST,
                routes::CONTAINER_STATS,
                Some(&protocol::StatsRequest {
                    containers: containers.to_vec(),
                }),
                SHORT_TIMEOUT,
            )
            .await?;
        Ok(response
            .stats
            .into_iter()
            .map(|(name, stats)| (name, stats.into()))
            .collect())
    }

    pub async fn volume_sizes(&self) -> Result<HashMap<String, u64>, ClientError> {
        let response: protocol::VolumeSizesResponse = self
            .call::<(), _>(Method::GET, routes::VOLUME_SIZES, None, SHORT_TIMEOUT)
            .await?;
        Ok(response.sizes)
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
        let body = protocol::CreateMinecraftRequest {
            container: container.to_string(),
            host_port,
            motd: motd.to_string(),
            software: software.into(),
            server_id,
            limits: limits.into(),
            template: template.clone().into(),
            version: version.map(str::to_string),
            build: build.map(str::to_string),
        };
        self.call_empty(
            Method::POST,
            routes::CREATE_MINECRAFT,
            Some(&body),
            CREATE_TIMEOUT,
        )
        .await
        .map_err(|error| error.message())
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
        let body = protocol::CreateImageRequest {
            container: container.to_string(),
            host_port,
            image: image.to_string(),
            server_id,
            limits: limits.into(),
            template: template.clone().into(),
        };
        self.call_empty(
            Method::POST,
            routes::CREATE_IMAGE,
            Some(&body),
            CREATE_TIMEOUT,
        )
        .await
        .map_err(|error| error.message())
    }

    pub async fn create_blank(
        &self,
        container: &str,
        server_id: i64,
        limits: Limits,
    ) -> Result<(), String> {
        let body = protocol::CreateBlankRequest {
            container: container.to_string(),
            server_id,
            limits: limits.into(),
        };
        self.call_empty(
            Method::POST,
            routes::CREATE_BLANK,
            Some(&body),
            CREATE_TIMEOUT,
        )
        .await
        .map_err(|error| error.message())
    }

    pub async fn remove_service(&self, container: &str) -> Result<(), String> {
        self.call_empty::<()>(
            Method::DELETE,
            &routes::path(routes::CONTAINER, container),
            None,
            POWER_TIMEOUT,
        )
        .await
        .map_err(|error| error.message())
    }

    pub async fn state(&self, container: &str) -> Result<Option<String>, ClientError> {
        let response: protocol::StateResponse = self
            .call::<(), _>(
                Method::GET,
                &routes::path(routes::CONTAINER_STATE, container),
                None,
                SHORT_TIMEOUT,
            )
            .await?;
        Ok(response.state)
    }

    pub async fn power(&self, container: &str, action: PowerAction) -> Result<(), PowerError> {
        self.call_empty(
            Method::POST,
            &routes::path(routes::CONTAINER_POWER, container),
            Some(&protocol::PowerRequest {
                action: action.into(),
            }),
            POWER_TIMEOUT,
        )
        .await
        .map_err(power_error)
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
        self.call_empty(
            Method::POST,
            &routes::path(routes::CONTAINER_EXPOSURE, container),
            Some(&protocol::ChangeExposureRequest {
                server_id,
                host_port,
                limits: limits.into(),
                exposure: exposure.into(),
                network_alias: network_alias.map(str::to_string),
            }),
            POWER_TIMEOUT,
        )
        .await
        .map_err(power_error)
    }

    pub async fn logs(
        &self,
        container: &str,
        since: Option<i64>,
    ) -> Result<Option<String>, ClientError> {
        let mut target = routes::path(routes::CONTAINER_LOGS, container);
        if let Some(since) = since {
            target.push_str(&format!("?since={since}"));
        }
        let response: protocol::LogsResponse = self
            .call::<(), _>(Method::GET, &target, None, SHORT_TIMEOUT)
            .await?;
        Ok(response.logs)
    }

    pub async fn rcon(&self, container: &str, command: &str) -> Result<String, String> {
        let response: protocol::RconResponse = self
            .call(
                Method::POST,
                &routes::path(routes::CONTAINER_RCON, container),
                Some(&protocol::RconRequest {
                    command: command.to_string(),
                }),
                RCON_TIMEOUT,
            )
            .await
            .map_err(|error| error.message())?;
        Ok(response.output)
    }

    pub async fn seed_file(
        &self,
        container: &str,
        name: &str,
        content: &str,
    ) -> Result<(), String> {
        self.call_empty(
            Method::POST,
            &routes::path(routes::CONTAINER_FILES_SEED, container),
            Some(&protocol::SeedFileRequest {
                name: name.to_string(),
                content: content.to_string(),
            }),
            CREATE_TIMEOUT,
        )
        .await
        .map_err(|error| error.message())
    }

    pub async fn prepare_volume(&self, container: &str) -> Result<(), String> {
        self.call_empty::<()>(
            Method::POST,
            &routes::path(routes::CONTAINER_VOLUME_PREPARE, container),
            None,
            CREATE_TIMEOUT,
        )
        .await
        .map_err(|error| error.message())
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
        self.call_empty(
            Method::POST,
            &routes::path(routes::CONTAINER_SFTP, container),
            Some(&protocol::CreateSftpRequest {
                server_id,
                host_port,
                exposure: exposure.into(),
                user: user.to_string(),
                password: password.to_string(),
            }),
            CREATE_TIMEOUT,
        )
        .await
        .map_err(|error| error.message())
    }

    pub async fn remove_sftp(&self, container: &str) -> Result<(), String> {
        self.call_empty::<()>(
            Method::DELETE,
            &routes::path(routes::CONTAINER_SFTP, container),
            None,
            POWER_TIMEOUT,
        )
        .await
        .map_err(|error| error.message())
    }

    /// Run a file command; the body (if `stdin`) streams to its stdin. The
    /// response body is the framed output; decode it with
    /// [`frames::FrameDecoder`]. No timeout: callers enforce their own by
    /// dropping the response, which closes the connection and makes the agent
    /// kill the program.
    pub async fn exec(
        &self,
        container: &str,
        args: &[String],
        stdin: Option<reqwest::Body>,
    ) -> Result<impl Stream<Item = Result<Bytes, reqwest::Error>> + use<>, ClientError> {
        let target = exec_target(container, args, stdin.is_some());
        let authorization = self.authorization(&Method::POST, &target, auth::UNSIGNED_PAYLOAD);
        let mut request = self
            .http
            .post(format!("{}{target}", self.base))
            .header(reqwest::header::AUTHORIZATION, authorization);
        if let Some(body) = stdin {
            request = request
                .header(reqwest::header::CONTENT_TYPE, "application/octet-stream")
                .body(body);
        }
        let response = check(request.send().await.map_err(unreachable)?).await?;
        let content_type = response
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|value| value.to_str().ok())
            .unwrap_or_default();
        if !content_type.starts_with(frames::CONTENT_TYPE) {
            return Err(ClientError::Protocol(format!(
                "expected {} but got {content_type:?}",
                frames::CONTENT_TYPE
            )));
        }
        Ok(response.bytes_stream())
    }

    /// Open the follow-logs WebSocket.
    pub async fn follow_logs(
        &self,
        container: &str,
        tail: u32,
    ) -> Result<
        tokio_tungstenite::WebSocketStream<
            tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>,
        >,
        ClientError,
    > {
        let target = format!(
            "{}?tail={tail}",
            routes::path(routes::CONTAINER_LOGS_FOLLOW, container)
        );
        let url = format!("{}{target}", self.base)
            .replacen("https://", "wss://", 1)
            .replacen("http://", "ws://", 1);
        let mut request = url
            .into_client_request()
            .map_err(|error| ClientError::Protocol(error.to_string()))?;
        let authorization = self.authorization(&Method::GET, &target, &auth::body_hash(&[]));
        request.headers_mut().insert(
            "authorization",
            HeaderValue::from_str(&authorization)
                .map_err(|error| ClientError::Protocol(error.to_string()))?,
        );
        let connect = tokio_tungstenite::connect_async(request);
        let (stream, _) = tokio::time::timeout(SHORT_TIMEOUT, connect)
            .await
            .map_err(|_| ClientError::Unreachable("timed out".to_string()))?
            .map_err(|error| match error {
                tungstenite::Error::Http(response) => {
                    let status = response.status().as_u16();
                    let body = response
                        .body()
                        .as_deref()
                        .and_then(|body| serde_json::from_slice::<protocol::ErrorBody>(body).ok());
                    match body {
                        Some(body) => ClientError::Remote {
                            code: body.code,
                            message: body.message,
                        },
                        None => ClientError::Protocol(format!("HTTP {status}")),
                    }
                }
                other => ClientError::Unreachable(other.to_string()),
            })?;
        Ok(stream)
    }
}

fn power_error(error: ClientError) -> PowerError {
    match error {
        ClientError::Remote {
            code: protocol::ErrorCode::Busy,
            ..
        } => PowerError::Busy,
        other => PowerError::Failed(other.message()),
    }
}

/// Turn a non-2xx response into its `ErrorBody`.
async fn check(response: reqwest::Response) -> Result<reqwest::Response, ClientError> {
    let status = response.status();
    if status.is_success() {
        return Ok(response);
    }
    let body = response.bytes().await.unwrap_or_default();
    match serde_json::from_slice::<protocol::ErrorBody>(&body) {
        Ok(error) => Err(ClientError::Remote {
            code: error.code,
            message: error.message,
        }),
        Err(_) if status == StatusCode::UNAUTHORIZED => Err(ClientError::Remote {
            code: protocol::ErrorCode::Unauthorized,
            message: "unauthorized".to_string(),
        }),
        Err(_) => Err(ClientError::Protocol(format!("HTTP {status}"))),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encodes_exec_arguments() {
        assert_eq!(
            exec_target(
                "lodestone-1",
                &["tee".into(), "--".into(), "/data/.a b.part".into()],
                true
            ),
            "/v1/containers/lodestone-1/files/exec?arg=tee&arg=--&arg=%2Fdata%2F.a%20b.part&stdin=1"
        );
        assert_eq!(
            exec_target("c", &["cat".into(), "ü&=".into()], false),
            "/v1/containers/c/files/exec?arg=cat&arg=%C3%BC%26%3D"
        );
    }

    #[test]
    fn signs_below_a_path_prefix() {
        let client = NodeClient::new("https://node.example.com/agent/", "t");
        assert_eq!(client.signed_target("/v1/health"), "/agent/v1/health");
        let client = NodeClient::new("http://10.0.0.2:8443", "t");
        assert_eq!(client.signed_target("/v1/health"), "/v1/health");
    }

    #[test]
    fn extra_health_fields_are_optional() {
        let body = br#"{"status":"ok","protocol_version":1,"agent_version":"0.1.0","runtime":"docker","runtime_available":true,"port_base":25565}"#;
        let resources: HostResources = serde_json::from_slice(body).unwrap();
        assert_eq!(resources, HostResources::default());
        let body = br#"{"memory_total_bytes":8,"memory_available_bytes":4}"#;
        let resources: HostResources = serde_json::from_slice(body).unwrap();
        assert_eq!(resources.memory_available_bytes, Some(4));
    }
}
