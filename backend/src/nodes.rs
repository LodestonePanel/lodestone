//! Persistent node registration and the small authenticated panel → daemon API.
//!
//! Node credentials are stored in a private JSON file and are only ever used for
//! outbound `Authorization` headers. Public API responses use `PublicNode`,
//! which has no key field.

use reqwest::{Client, Url};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    collections::BTreeMap,
    fs,
    path::PathBuf,
    sync::{Arc, Mutex},
    time::Duration,
};

use crate::{ApiError, bad_request, identity, internal};

const REQUEST_TIMEOUT: Duration = Duration::from_secs(5);

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ConnectionState {
    Online,
    Offline,
    AuthenticationFailed,
    Unreachable,
    Error,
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

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredNode {
    pub id: String,
    pub name: String,
    pub description: String,
    pub url: String,
    pub key: String,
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
#[serde(rename_all = "camelCase")]
pub struct NodePayload {
    pub name: String,
    #[serde(default)]
    pub description: String,
    pub url: String,
    /// `None` (or an empty string) keeps the current key when editing.
    #[serde(default)]
    pub key: Option<String>,
}

#[derive(Clone)]
pub struct NodeStore {
    nodes: Arc<Mutex<Vec<StoredNode>>>,
    states: Arc<Mutex<BTreeMap<String, NodeConnection>>>,
    file: PathBuf,
}

impl NodeStore {
    pub fn load(file: PathBuf) -> Self {
        let nodes = fs::read_to_string(&file)
            .ok()
            .and_then(|source| serde_json::from_str::<Vec<StoredNode>>(&source).ok())
            .unwrap_or_default();
        Self {
            nodes: Arc::new(Mutex::new(nodes)),
            states: Arc::new(Mutex::new(BTreeMap::new())),
            file,
        }
    }

    pub fn list(&self) -> Vec<PublicNode> {
        let nodes = self.nodes.lock().unwrap();
        let states = self.states.lock().unwrap();
        nodes
            .iter()
            .map(|node| PublicNode {
                id: node.id.clone(),
                name: node.name.clone(),
                description: node.description.clone(),
                url: node.url.clone(),
                connection: states
                    .get(&node.id)
                    .cloned()
                    .unwrap_or_else(NodeConnection::offline),
            })
            .collect()
    }

    pub fn get(&self, id: &str) -> Option<StoredNode> {
        self.nodes
            .lock()
            .unwrap()
            .iter()
            .find(|node| node.id == id)
            .cloned()
    }

    pub fn add(&self, id: String, payload: &NodePayload) -> Result<PublicNode, ApiError> {
        validate_fields(payload)?;
        let key = payload.key.as_deref().unwrap_or_default().to_string();
        let node = StoredNode {
            id,
            name: payload.name.trim().to_string(),
            description: payload.description.trim().to_string(),
            url: payload.url.trim().to_string(),
            key,
        };
        let id = node.id.clone();
        self.nodes.lock().unwrap().push(node);
        self.save()?;
        Ok(self
            .list()
            .into_iter()
            .find(|entry| entry.id == id)
            .expect("node was just inserted"))
    }

    pub fn update(&self, id: &str, payload: &NodePayload) -> Result<PublicNode, ApiError> {
        validate_fields(payload)?;
        let mut nodes = self.nodes.lock().unwrap();
        let node = nodes
            .iter_mut()
            .find(|node| node.id == id)
            .ok_or_else(|| crate::not_found("No such node."))?;
        let url_changed = node.url != payload.url.trim();
        node.name = payload.name.trim().to_string();
        node.description = payload.description.trim().to_string();
        node.url = payload.url.trim().to_string();
        if let Some(key) = payload.key.as_deref()
            && !key.trim().is_empty()
        {
            node.key = key.trim().to_string();
        }
        drop(nodes);
        if url_changed {
            self.states.lock().unwrap().remove(id);
        }
        self.save()?;
        Ok(self
            .list()
            .into_iter()
            .find(|entry| entry.id == id)
            .expect("node still exists"))
    }

    pub fn remove(&self, id: &str) -> Result<(), ApiError> {
        let mut nodes = self.nodes.lock().unwrap();
        let index = nodes
            .iter()
            .position(|node| node.id == id)
            .ok_or_else(|| crate::not_found("No such node."))?;
        nodes.remove(index);
        drop(nodes);
        self.states.lock().unwrap().remove(id);
        self.save()
    }

    /// Dev-only: make sure a node pointing at this backend exists and uses the
    /// current development identity. Finds by id first (so port changes update
    /// the existing node) and falls back to url for older data.
    pub fn ensure_local(&self, id: &str, name: &str, url: &str, key: &str) {
        let mut nodes = self.nodes.lock().unwrap();
        if let Some(node) = nodes.iter_mut().find(|node| node.id == id) {
            node.name = name.to_string();
            node.url = url.to_string();
            node.key = key.to_string();
        } else if let Some(node) = nodes.iter_mut().find(|node| node.url == url) {
            node.id = id.to_string();
            node.name = name.to_string();
            node.key = key.to_string();
        } else {
            nodes.push(StoredNode {
                id: id.to_string(),
                name: name.to_string(),
                description: "Development node registered automatically by moon run root:all."
                    .to_string(),
                url: url.to_string(),
                key: key.to_string(),
            });
        }
        drop(nodes);
        if let Err(error) = self.save() {
            eprintln!("could not save development node: {error}");
        }
    }

    pub fn record_state(&self, id: &str, connection: NodeConnection) {
        self.states
            .lock()
            .unwrap()
            .insert(id.to_string(), connection);
    }

    fn save(&self) -> Result<(), ApiError> {
        let nodes = self.nodes.lock().unwrap();
        let source =
            serde_json::to_string_pretty(&*nodes).map_err(|error| internal(error.to_string()))?;
        identity::write_private(&self.file, &source).map_err(internal)
    }
}

/// Reject insecure remote URLs. Loopback HTTP is allowed for local development.
pub fn validate_url(url: &str) -> Result<(), ApiError> {
    let parsed = Url::parse(url)
        .map_err(|_| bad_request("Daemon URL must be an absolute http:// or https:// URL."))?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err(bad_request("Daemon URL must use http or https."));
    }
    if parsed.host_str().is_none_or(str::is_empty) {
        return Err(bad_request("Daemon URL must include a host."));
    }
    if !is_loopback(&parsed) && parsed.scheme() == "http" {
        return Err(bad_request("Remote nodes require HTTPS."));
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err(bad_request("Daemon URL must not contain credentials."));
    }
    Ok(())
}

fn is_loopback(url: &Url) -> bool {
    match url.host_str() {
        Some("localhost") => true,
        Some(host) => host
            .parse::<std::net::IpAddr>()
            .is_ok_and(|address| address.is_loopback()),
        None => false,
    }
}

pub fn is_local_node(url: &str, local_port: u16) -> bool {
    Url::parse(url).is_ok_and(|parsed| {
        is_loopback(&parsed) && parsed.port_or_known_default() == Some(local_port)
    })
}

fn client() -> Result<Client, ApiError> {
    Client::builder()
        .timeout(REQUEST_TIMEOUT)
        .build()
        .map_err(|error| internal(format!("could not build daemon client: {error}")))
}

/// Authenticated status probe used by the Test Connection action.
pub async fn test_connection(node: &StoredNode) -> NodeConnection {
    let url = format!("{}/api/daemon/status", node.url.trim_end_matches('/'));
    let Ok(client) = client() else {
        return NodeConnection::failed(ConnectionState::Error, "Could not create HTTP client.");
    };
    let response = match client.get(url).bearer_auth(&node.key).send().await {
        Ok(response) => response,
        Err(error) if error.is_timeout() => {
            return NodeConnection::failed(ConnectionState::Unreachable, "Connection timed out.");
        }
        Err(error) if error.is_connect() => {
            return NodeConnection::failed(ConnectionState::Unreachable, "Host is unreachable.");
        }
        Err(error) => {
            return NodeConnection::failed(ConnectionState::Error, error.to_string());
        }
    };

    match response.status().as_u16() {
        401 | 403 => {
            NodeConnection::failed(ConnectionState::AuthenticationFailed, "Invalid daemon key.")
        }
        status if !(200..300).contains(&status) => NodeConnection::failed(
            ConnectionState::Error,
            format!("Daemon returned HTTP {status}."),
        ),
        _ => match response.json::<Value>().await {
            Ok(body)
                if body.get("ok").and_then(Value::as_bool) == Some(true)
                    && body.get("info").is_some() =>
            {
                match serde_json::from_value::<NodeInfo>(body.get("info").unwrap().clone()) {
                    Ok(info) => NodeConnection {
                        state: ConnectionState::Online,
                        message: None,
                        info: Some(info),
                    },
                    Err(_) => NodeConnection::failed(
                        ConnectionState::Error,
                        "Daemon returned an unrecognised status payload.",
                    ),
                }
            }
            _ => NodeConnection::failed(
                ConnectionState::Error,
                "Daemon returned an unrecognised status payload.",
            ),
        },
    }
}

/// Send the requested allocation and settings to the node for validation.
/// This is the only server-related panel → daemon call: no containers are
/// created or controlled remotely.
pub async fn validate_server_request(node: &StoredNode, body: &Value) -> Result<(), ApiError> {
    let url = format!(
        "{}/api/daemon/servers/validate",
        node.url.trim_end_matches('/')
    );
    let client = client()?;
    let response = client
        .post(url)
        .bearer_auth(&node.key)
        .json(body)
        .send()
        .await
        .map_err(|error| internal(format!("could not reach node: {error}")))?;
    match response.status().as_u16() {
        401 | 403 => Err(ApiError(
            axum::http::StatusCode::UNAUTHORIZED,
            "Node authentication failed.".to_string(),
        )),
        status if !(200..300).contains(&status) => {
            let message = response
                .json::<Value>()
                .await
                .ok()
                .and_then(|body| {
                    body.get("error")
                        .and_then(Value::as_str)
                        .map(str::to_string)
                })
                .unwrap_or_else(|| format!("Node returned HTTP {status}."));
            Err(ApiError(axum::http::StatusCode::BAD_GATEWAY, message))
        }
        _ => Ok(()),
    }
}

fn validate_fields(payload: &NodePayload) -> Result<(), ApiError> {
    let name = payload.name.trim();
    if name.is_empty() || name.len() > 64 {
        return Err(bad_request(
            "Node name must be between 1 and 64 characters.",
        ));
    }
    if payload.description.len() > 200 {
        return Err(bad_request(
            "Node description must be 200 characters or fewer.",
        ));
    }
    let url = payload.url.trim();
    validate_url(url)?;
    if let Some(key) = payload.key.as_deref()
        && !key.trim().is_empty()
        && !(32..=128).contains(&key.trim().len())
    {
        return Err(bad_request(
            "Daemon key must be between 32 and 128 characters.",
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{Router, extract::State, http::StatusCode, routing::get};
    use serde_json::json;

    fn temp_dir(label: &str) -> PathBuf {
        static COUNTER: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
        let count = COUNTER.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        let path = std::env::temp_dir().join(format!(
            "lodestone-nodes-{label}-{}-{count}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&path);
        fs::create_dir_all(&path).unwrap();
        path
    }

    fn payload(key: &str) -> NodePayload {
        NodePayload {
            name: "Test node".into(),
            description: String::new(),
            url: "https://node.example.com:8443".into(),
            key: Some(key.into()),
        }
    }

    #[test]
    fn credentials_are_never_serialised_in_public_nodes() {
        let dir = temp_dir("public");
        let store = NodeStore::load(dir.join("nodes.json"));
        let node = store
            .add("node-1".into(), &payload(&"f".repeat(64)))
            .unwrap();
        let json = serde_json::to_string(&node).unwrap();
        assert!(!json.contains("ffff"), "{json}");
        assert!(!json.contains("key"), "{json}");
        assert_eq!(node.connection.state, ConnectionState::Offline);
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn registration_persists_across_reloads() {
        let dir = temp_dir("persist");
        let file = dir.join("nodes.json");
        let store = NodeStore::load(file.clone());
        store
            .add("node-1".into(), &payload(&"a".repeat(64)))
            .unwrap();
        let reloaded = NodeStore::load(file);
        assert_eq!(reloaded.list().len(), 1);
        assert_eq!(reloaded.get("node-1").unwrap().key, "a".repeat(64));
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn remote_http_urls_are_rejected_but_https_and_local_http_are_allowed() {
        assert!(validate_url("http://node.example.com:8080").is_err());
        assert!(validate_url("https://node.example.com:8443").is_ok());
        assert!(validate_url("http://127.0.0.1:8080").is_ok());
        assert!(validate_url("ftp://127.0.0.1:8080").is_err());
    }

    #[test]
    fn local_node_detection_uses_loopback_and_backend_port() {
        assert!(is_local_node("http://127.0.0.1:8080", 8080));
        assert!(!is_local_node("http://127.0.0.1:8081", 8080));
        assert!(!is_local_node("https://node.example.com:8080", 8080));
    }

    #[test]
    fn ensure_local_updates_existing_node_on_port_change() {
        let dir = temp_dir("ensure-local");
        let store = NodeStore::load(dir.join("nodes.json"));
        store.ensure_local(
            "node-local",
            "Local development node",
            "http://127.0.0.1:8080",
            "key-1",
        );
        store.ensure_local(
            "node-local",
            "Local development node",
            "http://127.0.0.1:8081",
            "key-2",
        );
        let nodes = store.nodes.lock().unwrap();
        assert_eq!(nodes.len(), 1, "should not create a duplicate node");
        assert_eq!(nodes[0].url, "http://127.0.0.1:8081");
        assert_eq!(nodes[0].key, "key-2");
        let _ = fs::remove_dir_all(dir);
    }

    async fn status(headers: axum::http::HeaderMap, State(expected): State<String>) -> Response {
        let authorized = headers
            .get("authorization")
            .and_then(|value| value.to_str().ok())
            .and_then(|value| value.strip_prefix("Bearer "))
            == Some(expected.as_str());
        if !authorized {
            return (
                StatusCode::UNAUTHORIZED,
                axum::Json(json!({ "error": "no" })),
            )
                .into_response();
        }
        (
            StatusCode::OK,
            axum::Json(json!({
                "ok": true,
                "info": {
                    "name": "mock",
                    "version": "0.1.0",
                    "platform": "linux",
                    "arch": "x86_64",
                    "podmanAvailable": true
                }
            })),
        )
            .into_response()
    }

    use axum::response::{IntoResponse, Response};

    #[tokio::test]
    async fn connection_test_accepts_valid_credentials_and_rejects_invalid_ones() {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let app = Router::new()
            .route("/api/daemon/status", get(status))
            .with_state("secret-key".to_string());
        tokio::spawn(async move {
            let _ = axum::serve(listener, app).await;
        });

        let url = format!("http://127.0.0.1:{port}");
        let good = StoredNode {
            id: "node-1".into(),
            name: "mock".into(),
            description: String::new(),
            url: url.clone(),
            key: "secret-key".into(),
        };
        let connection = test_connection(&good).await;
        assert_eq!(connection.state, ConnectionState::Online);
        assert_eq!(connection.info.unwrap().name, "mock");

        let bad = StoredNode {
            key: "wrong-key".into(),
            ..good
        };
        assert_eq!(
            test_connection(&bad).await.state,
            ConnectionState::AuthenticationFailed
        );
    }

    #[tokio::test]
    async fn connection_test_reports_unreachable_hosts() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        drop(listener);
        let node = StoredNode {
            id: "node-1".into(),
            name: "missing".into(),
            description: String::new(),
            url: format!("http://127.0.0.1:{port}"),
            key: "a".repeat(64),
        };
        assert_eq!(
            test_connection(&node).await.state,
            ConnectionState::Unreachable
        );
    }
}
