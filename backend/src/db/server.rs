//! Server store backed by SQLite.

use std::collections::BTreeMap;

use sqlx::SqlitePool;

use crate::{Server, ServerResources};

#[derive(Debug, Clone, sqlx::FromRow)]
struct StoredServer {
    id: String,
    name: String,
    description: String,
    service_key: String,
    software: String,
    image: String,
    image_name: String,
    node_id: String,
    node_name: String,
    address: String,
    port: i64,
    status: String,
    created_at: String,
}

#[derive(Debug, Clone, sqlx::FromRow)]
struct StoredServerResources {
    server_id: String,
    cpu_mode: String,
    cpu_value: Option<f64>,
    mem_mode: String,
    mem_value: Option<i64>,
    disk_mode: String,
    disk_value: Option<i64>,
    swap_mode: String,
    swap_value: Option<i64>,
    oom_killer: i64,
}

pub struct ServerStore {
    pool: SqlitePool,
}

impl ServerStore {
    pub fn new(pool: SqlitePool) -> Self {
        Self { pool }
    }

    pub async fn list(&self) -> Vec<Server> {
        let servers: Vec<StoredServer> =
            sqlx::query_as("SELECT * FROM servers ORDER BY created_at DESC")
                .fetch_all(&self.pool)
                .await
                .unwrap_or_default();

        let resources: Vec<StoredServerResources> =
            sqlx::query_as("SELECT * FROM server_resources")
                .fetch_all(&self.pool)
                .await
                .unwrap_or_default();
        let res_map: BTreeMap<String, StoredServerResources> = resources
            .into_iter()
            .map(|r| (r.server_id.clone(), r))
            .collect();

        servers
            .into_iter()
            .map(|s| {
                let res = res_map
                    .get(&s.id)
                    .map(|r| ServerResources {
                        cpu: crate::ResourceLimit {
                            mode: r.cpu_mode.parse().unwrap_or(crate::LimitMode::Unlimited),
                            value: r.cpu_value.map(|v| v as u32),
                        },
                        memory: crate::ResourceLimit {
                            mode: r.mem_mode.parse().unwrap_or(crate::LimitMode::Unlimited),
                            value: r.mem_value.map(|v| v as u32),
                        },
                        disk: crate::ResourceLimit {
                            mode: r.disk_mode.parse().unwrap_or(crate::LimitMode::Unlimited),
                            value: r.disk_value.map(|v| v as u32),
                        },
                        swap: crate::SwapLimit {
                            mode: r.swap_mode.parse().unwrap_or(crate::SwapMode::Unlimited),
                            value: r.swap_value.map(|v| v as u32),
                        },
                        oom_killer: r.oom_killer != 0,
                    })
                    .unwrap_or_default();

                Server {
                    id: s.id,
                    name: s.name,
                    description: s.description,
                    service_key: s.service_key,
                    software: s.software,
                    image: s.image,
                    image_name: s.image_name,
                    node_id: s.node_id,
                    node_name: s.node_name,
                    address: s.address,
                    port: s.port as u16,
                    status: s.status,
                    resources: res,
                }
            })
            .collect()
    }

    pub async fn get(&self, id: &str) -> Option<Server> {
        let server: Option<StoredServer> = sqlx::query_as("SELECT * FROM servers WHERE id = ?")
            .bind(id)
            .fetch_optional(&self.pool)
            .await
            .ok()?;

        let res: Option<StoredServerResources> =
            sqlx::query_as("SELECT * FROM server_resources WHERE server_id = ?")
                .bind(id)
                .fetch_optional(&self.pool)
                .await
                .ok()?;

        server.map(|s| {
            let resources = res.map(|r| ServerResources {
                cpu: crate::ResourceLimit {
                    mode: r.cpu_mode.parse().unwrap_or(crate::LimitMode::Unlimited),
                    value: r.cpu_value.map(|v| v as u32),
                },
                memory: crate::ResourceLimit {
                    mode: r.mem_mode.parse().unwrap_or(crate::LimitMode::Unlimited),
                    value: r.mem_value.map(|v| v as u32),
                },
                disk: crate::ResourceLimit {
                    mode: r.disk_mode.parse().unwrap_or(crate::LimitMode::Unlimited),
                    value: r.disk_value.map(|v| v as u32),
                },
                swap: crate::SwapLimit {
                    mode: r.swap_mode.parse().unwrap_or(crate::SwapMode::Unlimited),
                    value: r.swap_value.map(|v| v as u32),
                },
                oom_killer: r.oom_killer != 0,
            });

            Server {
                id: s.id,
                name: s.name,
                description: s.description,
                service_key: s.service_key,
                software: s.software,
                image: s.image,
                image_name: s.image_name,
                node_id: s.node_id,
                node_name: s.node_name,
                address: s.address,
                port: s.port as u16,
                status: s.status,
                resources: resources.unwrap_or_default(),
            }
        })
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn create(
        &self,
        id: &str,
        name: &str,
        description: &str,
        service_key: &str,
        software: &str,
        image: &str,
        image_name: &str,
        node_id: &str,
        node_name: &str,
        address: &str,
        port: u16,
        resources: &ServerResources,
    ) -> Result<Server, String> {
        let mut tx = self.pool.begin().await.map_err(|e| e.to_string())?;

        let now = crate::db::now_iso();

        sqlx::query(
            r#"
            INSERT INTO servers (id, name, description, service_key, software, image, image_name, node_id, node_name, address, port, status, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'running', ?)
            "#,
        )
        .bind(id)
        .bind(name)
        .bind(description)
        .bind(service_key)
        .bind(software)
        .bind(image)
        .bind(image_name)
        .bind(node_id)
        .bind(node_name)
        .bind(address)
        .bind(port as i64)
        .bind(&now)
        .execute(&mut *tx)
        .await
        .map_err(|e| e.to_string())?;

        sqlx::query(
            r#"
            INSERT INTO server_resources (server_id, cpu_mode, cpu_value, mem_mode, mem_value, disk_mode, disk_value, swap_mode, swap_value, oom_killer)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            "#,
        )
        .bind(id)
        .bind(format!("{:?}", resources.cpu.mode).to_lowercase())
        .bind(resources.cpu.value.map(|v| v as f64))
        .bind(format!("{:?}", resources.memory.mode).to_lowercase())
        .bind(resources.memory.value.map(|v| v as i64))
        .bind(format!("{:?}", resources.disk.mode).to_lowercase())
        .bind(resources.disk.value.map(|v| v as i64))
        .bind(format!("{:?}", resources.swap.mode).to_lowercase())
        .bind(resources.swap.value.map(|v| v as i64))
        .bind(if resources.oom_killer { 1 } else { 0 })
        .execute(&mut *tx)
        .await
        .map_err(|e| e.to_string())?;

        tx.commit().await.map_err(|e| e.to_string())?;

        self.get(id)
            .await
            .ok_or("Failed to fetch created server".to_string())
    }

    pub async fn delete(&self, id: &str) -> Result<(), String> {
        let mut tx = self.pool.begin().await.map_err(|e| e.to_string())?;

        sqlx::query("DELETE FROM server_resources WHERE server_id = ?")
            .bind(id)
            .execute(&mut *tx)
            .await
            .map_err(|e| e.to_string())?;

        sqlx::query("DELETE FROM servers WHERE id = ?")
            .bind(id)
            .execute(&mut *tx)
            .await
            .map_err(|e| e.to_string())?;

        tx.commit().await.map_err(|e| e.to_string())?;

        Ok(())
    }

    pub async fn update_status(&self, id: &str, status: &str) -> Result<(), String> {
        sqlx::query("UPDATE servers SET status = ? WHERE id = ?")
            .bind(status)
            .bind(id)
            .execute(&self.pool)
            .await
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub async fn next_id(&self) -> String {
        let max_id: Option<i64> = sqlx::query_scalar(
            "SELECT MAX(CAST(id AS INTEGER)) FROM servers WHERE id GLOB '[0-9]*'",
        )
        .fetch_optional(&self.pool)
        .await
        .ok()
        .flatten()
        .flatten();

        max_id.map_or(0, |max| max + 1).to_string()
    }
}
