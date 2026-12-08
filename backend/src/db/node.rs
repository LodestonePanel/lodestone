//! Node (daemon) registration store backed by SQLite.

use std::collections::BTreeMap;
use std::time::Duration;

use reqwest::{Client, Url};
use serde_json::Value;
use sqlx::SqlitePool;

use crate::{
    ApiError, ConnectionState, NodeConnection, NodeInfo, NodePayload, PublicNode, internal,
};

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct StoredNode {
    pub id: String,
    pub name: String,
    pub description: String,
    pub url: String,
    pub key: String,
}

#[derive(Debug, Clone, sqlx::FromRow)]
struct StoredNodeState {
    node_id: String,
    state: String,
    message: Option<String>,
    info_name: Option<String>,
    info_version: Option<String>,
    info_platform: Option<String>,
    info_arch: Option<String>,
    info_podman: i64,
}

pub struct NodeStore {
    pool: SqlitePool,
}

impl NodeStore {
    pub fn new(pool: SqlitePool) -> Self {
        Self { pool }
    }

    pub async fn list(&self) -> Vec<PublicNode> {
        let nodes: Vec<StoredNode> =
            sqlx::query_as("SELECT id, name, description, url, key FROM nodes ORDER BY created_at")
                .fetch_all(&self.pool)
                .await
                .unwrap_or_default();

        let states: Vec<StoredNodeState> = sqlx::query_as("SELECT * FROM node_states")
            .fetch_all(&self.pool)
            .await
            .unwrap_or_default();
        let state_map: BTreeMap<String, StoredNodeState> =
            states.into_iter().map(|s| (s.node_id.clone(), s)).collect();

        nodes
            .into_iter()
            .map(|node| {
                let connection = state_map
                    .get(&node.id)
                    .map(|s| NodeConnection {
                        state: ConnectionState::from_str_opt(&s.state)
                            .unwrap_or(ConnectionState::Offline),
                        message: s.message.clone(),
                        info: s.info_name.as_ref().map(|name| NodeInfo {
                            name: name.clone(),
                            version: s.info_version.clone().unwrap_or_default(),
                            platform: s.info_platform.clone().unwrap_or_default(),
                            arch: s.info_arch.clone().unwrap_or_default(),
                            podman_available: s.info_podman != 0,
                        }),
                    })
                    .unwrap_or(NodeConnection {
                        state: ConnectionState::Offline,
                        message: Some("Connection has not been tested yet.".to_string()),
                        info: None,
                    });
                PublicNode {
                    id: node.id,
                    name: node.name,
                    description: node.description,
                    url: node.url,
                    connection,
                }
            })
            .collect()
    }

    pub async fn get(&self, id: &str) -> Option<PublicNode> {
        let node: Option<StoredNode> =
            sqlx::query_as("SELECT id, name, description, url, key FROM nodes WHERE id = ?")
                .bind(id)
                .fetch_optional(&self.pool)
                .await
                .ok()?;

        let state: Option<StoredNodeState> =
            sqlx::query_as("SELECT * FROM node_states WHERE node_id = ?")
                .bind(id)
                .fetch_optional(&self.pool)
                .await
                .ok()?;

        node.map(|node| {
            let connection = state
                .map(|s| NodeConnection {
                    state: ConnectionState::from_str_opt(&s.state)
                        .unwrap_or(ConnectionState::Offline),
                    message: s.message,
                    info: s.info_name.map(|name| NodeInfo {
                        name,
                        version: s.info_version.unwrap_or_default(),
                        platform: s.info_platform.unwrap_or_default(),
                        arch: s.info_arch.unwrap_or_default(),
                        podman_available: s.info_podman != 0,
                    }),
                })
                .unwrap_or(NodeConnection {
                    state: ConnectionState::Offline,
                    message: Some("Connection has not been tested yet.".to_string()),
                    info: None,
                });
            PublicNode {
                id: node.id,
                name: node.name,
                description: node.description,
                url: node.url,
                connection,
            }
        })
    }

    pub async fn add(&self, id: &str, payload: &NodePayload) -> Result<PublicNode, String> {
        let mut tx = self.pool.begin().await.map_err(|e| e.to_string())?;

        sqlx::query("INSERT INTO nodes (id, name, description, url, key) VALUES (?, ?, ?, ?, ?)")
            .bind(id)
            .bind(&payload.name)
            .bind(&payload.description)
            .bind(&payload.url)
            .bind(payload.key.as_deref().unwrap_or(""))
            .execute(&mut *tx)
            .await
            .map_err(|e| e.to_string())?;

        sqlx::query(
            "INSERT INTO node_states (node_id, state, message) VALUES (?, 'offline', 'Connection has not been tested yet.')"
        )
        .bind(id)
        .execute(&mut *tx)
        .await
        .map_err(|e| e.to_string())?;

        tx.commit().await.map_err(|e| e.to_string())?;

        self.get(id)
            .await
            .ok_or("Failed to fetch created node".to_string())
    }

    pub async fn update(&self, id: &str, payload: &NodePayload) -> Result<PublicNode, String> {
        let mut tx = self.pool.begin().await.map_err(|e| e.to_string())?;

        if let Some(key) = &payload.key {
            if !key.is_empty() {
                sqlx::query(
                    "UPDATE nodes SET name = ?, description = ?, url = ?, key = ? WHERE id = ?",
                )
                .bind(&payload.name)
                .bind(&payload.description)
                .bind(&payload.url)
                .bind(key)
                .bind(id)
                .execute(&mut *tx)
                .await
                .map_err(|e| e.to_string())?;
            } else {
                sqlx::query("UPDATE nodes SET name = ?, description = ?, url = ? WHERE id = ?")
                    .bind(&payload.name)
                    .bind(&payload.description)
                    .bind(&payload.url)
                    .bind(id)
                    .execute(&mut *tx)
                    .await
                    .map_err(|e| e.to_string())?;
            }
        } else {
            sqlx::query("UPDATE nodes SET name = ?, description = ?, url = ? WHERE id = ?")
                .bind(&payload.name)
                .bind(&payload.description)
                .bind(&payload.url)
                .bind(id)
                .execute(&mut *tx)
                .await
                .map_err(|e| e.to_string())?;
        }

        tx.commit().await.map_err(|e| e.to_string())?;

        self.get(id)
            .await
            .ok_or("Failed to fetch updated node".to_string())
    }

    pub async fn remove(&self, id: &str) -> Result<(), String> {
        // Check if any servers use this node
        let count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM servers WHERE node_id = ?")
            .bind(id)
            .fetch_one(&self.pool)
            .await
            .map_err(|e| e.to_string())?;
        if count > 0 {
            return Err("This node is used by a server.".into());
        }

        let mut tx = self.pool.begin().await.map_err(|e| e.to_string())?;

        sqlx::query("DELETE FROM node_states WHERE node_id = ?")
            .bind(id)
            .execute(&mut *tx)
            .await
            .map_err(|e| e.to_string())?;

        sqlx::query("DELETE FROM nodes WHERE id = ?")
            .bind(id)
            .execute(&mut *tx)
            .await
            .map_err(|e| e.to_string())?;

        tx.commit().await.map_err(|e| e.to_string())?;

        Ok(())
    }

    pub async fn record_state(&self, id: &str, connection: NodeConnection) {
        let _ = sqlx::query(
            r#"
            INSERT INTO node_states (node_id, state, message, info_name, info_version, info_platform, info_arch, info_podman, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
            ON CONFLICT(node_id) DO UPDATE SET
                state = excluded.state,
                message = excluded.message,
                info_name = excluded.info_name,
                info_version = excluded.info_version,
                info_platform = excluded.info_platform,
                info_arch = excluded.info_arch,
                info_podman = excluded.info_podman,
                updated_at = datetime('now')
            "#,
        )
        .bind(id)
        .bind(connection.state.as_str())
        .bind(&connection.message)
        .bind(connection.info.as_ref().map(|i| &i.name))
        .bind(connection.info.as_ref().map(|i| &i.version))
        .bind(connection.info.as_ref().map(|i| &i.platform))
        .bind(connection.info.as_ref().map(|i| &i.arch))
        .bind(connection.info.map_or(0, |i| if i.podman_available { 1 } else { 0 }))
        .execute(&self.pool)
        .await;
    }

    pub async fn validate_url(url: &str, local_port: u16) -> Result<(), String> {
        // Same validation as before
        if url.starts_with("http://") && !url.contains("127.0.0.1") && !url.contains("localhost") {
            return Err(
                "Remote daemons must use HTTPS. Local daemons may use HTTP on loopback.".into(),
            );
        }
        if !url.starts_with("http://") && !url.starts_with("https://") {
            return Err("Daemon URL must start with http:// or https://.".into());
        }
        // Check if it's the local node
        if url == format!("http://127.0.0.1:{local_port}")
            || url == format!("http://localhost:{local_port}")
        {
            return Ok(());
        }
        if url.starts_with("https://") {
            return Ok(());
        }
        Err("Remote daemons must use HTTPS. Local daemons may use HTTP on loopback.".into())
    }

    /// Ensure local development node exists
    pub async fn ensure_local(&self, id: &str, name: &str, url: &str, key: &str) {
        let existing: Option<String> = sqlx::query_scalar("SELECT id FROM nodes WHERE id = ?")
            .bind(id)
            .fetch_optional(&self.pool)
            .await
            .ok()
            .flatten();

        if let Some(_existing_id) = existing {
            // Update existing
            let _ = sqlx::query("UPDATE nodes SET name = ?, url = ?, key = ? WHERE id = ?")
                .bind(name)
                .bind(url)
                .bind(key)
                .bind(id)
                .execute(&self.pool)
                .await;
        } else {
            // Check if there's a node with the same URL but different ID
            let existing_url: Option<String> =
                sqlx::query_scalar("SELECT id FROM nodes WHERE url = ?")
                    .bind(url)
                    .fetch_optional(&self.pool)
                    .await
                    .ok()
                    .flatten();

            if let Some(existing_url_id) = existing_url {
                // Update the URL-matched node to have the correct ID
                let _ = sqlx::query("UPDATE nodes SET id = ?, name = ?, key = ? WHERE id = ?")
                    .bind(id)
                    .bind(name)
                    .bind(key)
                    .bind(&existing_url_id)
                    .execute(&self.pool)
                    .await;
            } else {
                // Create new
                let _ = sqlx::query(
                    "INSERT INTO nodes (id, name, description, url, key) VALUES (?, ?, 'Development node registered automatically.', ?, ?)"
                )
                .bind(id)
                .bind(name)
                .bind(url)
                .bind(key)
                .execute(&self.pool)
                .await;
            }
        }

        // Ensure state row exists
        let _ = sqlx::query(
            "INSERT INTO node_states (node_id, state, message) VALUES (?, 'offline', 'Connection has not been tested yet.') ON CONFLICT(node_id) DO NOTHING"
        )
        .bind(id)
        .execute(&self.pool)
        .await;
    }
}

// --- Panel → daemon HTTP calls ----------------------------------------------

const REQUEST_TIMEOUT: Duration = Duration::from_secs(5);

fn is_loopback(url: &Url) -> bool {
    match url.host_str() {
        Some("localhost") | Some("127.0.0.1") | Some("::1") => true,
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
