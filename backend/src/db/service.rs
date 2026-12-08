//! Service (egg) store backed by SQLite.

use sqlx::SqlitePool;

use crate::{DockerImage, NamedCommand, Service};

#[derive(Debug, Clone, sqlx::FromRow)]
struct StoredService {
    key: String,
    name: String,
    author: String,
    description: String,
    image: String,
    software: String,
    startup_command: String,
    container_port: i64,
    memory_mb: i64,
    cpu_cores: i64,
    source: String,
}

pub struct ServiceStore {
    pool: SqlitePool,
}

impl ServiceStore {
    pub fn new(pool: SqlitePool) -> Self {
        Self { pool }
    }

    pub async fn list(&self) -> Vec<Service> {
        let services: Vec<StoredService> =
            sqlx::query_as("SELECT * FROM services ORDER BY created_at")
                .fetch_all(&self.pool)
                .await
                .unwrap_or_default();

        let mut result = Vec::new();
        for s in services {
            let docker_images: Vec<DockerImage> = sqlx::query_as(
                "SELECT name, image FROM service_docker_images WHERE service_key = ? ORDER BY name",
            )
            .bind(&s.key)
            .fetch_all(&self.pool)
            .await
            .unwrap_or_default();

            let startup_commands: Vec<NamedCommand> = sqlx::query_as(
                "SELECT name, command FROM service_startup_commands WHERE service_key = ? ORDER BY name"
            )
            .bind(&s.key)
            .fetch_all(&self.pool)
            .await
            .unwrap_or_default();

            result.push(Service {
                key: s.key,
                name: s.name,
                author: s.author,
                description: s.description,
                image: s.image,
                software: s.software,
                startup_command: s.startup_command,
                container_port: s.container_port as u16,
                memory_mb: s.memory_mb as u32,
                cpu_cores: s.cpu_cores as u32,
                docker_images,
                startup_commands,
                source: s.source,
            });
        }
        result
    }

    pub async fn get(&self, key: &str) -> Option<Service> {
        let service: Option<StoredService> = sqlx::query_as("SELECT * FROM services WHERE key = ?")
            .bind(key)
            .fetch_optional(&self.pool)
            .await
            .ok()?;

        let s = service?;
        let docker_images: Vec<DockerImage> = sqlx::query_as(
            "SELECT name, image FROM service_docker_images WHERE service_key = ? ORDER BY name",
        )
        .bind(&s.key)
        .fetch_all(&self.pool)
        .await
        .unwrap_or_default();

        let startup_commands: Vec<NamedCommand> = sqlx::query_as(
            "SELECT name, command FROM service_startup_commands WHERE service_key = ? ORDER BY name"
        )
        .bind(&s.key)
        .fetch_all(&self.pool)
        .await
        .unwrap_or_default();

        Some(Service {
            key: s.key,
            name: s.name,
            author: s.author,
            description: s.description,
            image: s.image,
            software: s.software,
            startup_command: s.startup_command,
            container_port: s.container_port as u16,
            memory_mb: s.memory_mb as u32,
            cpu_cores: s.cpu_cores as u32,
            docker_images,
            startup_commands,
            source: s.source,
        })
    }

    pub async fn create(pool: &SqlitePool, service: &Service) -> Result<Service, String> {
        let mut tx = pool.begin().await.map_err(|e| e.to_string())?;

        sqlx::query(
            r#"
            INSERT INTO services (key, name, author, description, image, software, startup_command, container_port, memory_mb, cpu_cores, source)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            "#,
        )
        .bind(&service.key)
        .bind(&service.name)
        .bind(&service.author)
        .bind(&service.description)
        .bind(&service.image)
        .bind(&service.software)
        .bind(&service.startup_command)
        .bind(service.container_port as i64)
        .bind(service.memory_mb as i64)
        .bind(service.cpu_cores as i64)
        .bind(&service.source)
        .execute(&mut *tx)
        .await
        .map_err(|e| e.to_string())?;

        for img in &service.docker_images {
            sqlx::query(
                "INSERT INTO service_docker_images (service_key, name, image) VALUES (?, ?, ?)",
            )
            .bind(&service.key)
            .bind(&img.name)
            .bind(&img.image)
            .execute(&mut *tx)
            .await
            .map_err(|e| e.to_string())?;
        }

        for cmd in &service.startup_commands {
            sqlx::query(
                "INSERT INTO service_startup_commands (service_key, name, command) VALUES (?, ?, ?)"
            )
            .bind(&service.key)
            .bind(&cmd.name)
            .bind(&cmd.command)
            .execute(&mut *tx)
            .await
            .map_err(|e| e.to_string())?;
        }

        tx.commit().await.map_err(|e| e.to_string())?;

        Ok(service.clone())
    }

    pub async fn update(&self, key: &str, service: &Service) -> Result<Service, String> {
        let mut tx = self.pool.begin().await.map_err(|e| e.to_string())?;

        sqlx::query(
            r#"
            UPDATE services SET name = ?, author = ?, description = ?, image = ?, software = ?, startup_command = ?, container_port = ?, memory_mb = ?, cpu_cores = ?, source = ?
            WHERE key = ?
            "#,
        )
        .bind(&service.name)
        .bind(&service.author)
        .bind(&service.description)
        .bind(&service.image)
        .bind(&service.software)
        .bind(&service.startup_command)
        .bind(service.container_port as i64)
        .bind(service.memory_mb as i64)
        .bind(service.cpu_cores as i64)
        .bind(&service.source)
        .bind(key)
        .execute(&mut *tx)
        .await
        .map_err(|e| e.to_string())?;

        // Replace docker images
        sqlx::query("DELETE FROM service_docker_images WHERE service_key = ?")
            .bind(key)
            .execute(&mut *tx)
            .await
            .map_err(|e| e.to_string())?;
        for img in &service.docker_images {
            sqlx::query(
                "INSERT INTO service_docker_images (service_key, name, image) VALUES (?, ?, ?)",
            )
            .bind(key)
            .bind(&img.name)
            .bind(&img.image)
            .execute(&mut *tx)
            .await
            .map_err(|e| e.to_string())?;
        }

        // Replace startup commands
        sqlx::query("DELETE FROM service_startup_commands WHERE service_key = ?")
            .bind(key)
            .execute(&mut *tx)
            .await
            .map_err(|e| e.to_string())?;
        for cmd in &service.startup_commands {
            sqlx::query("INSERT INTO service_startup_commands (service_key, name, command) VALUES (?, ?, ?)")
                .bind(key)
                .bind(&cmd.name)
                .bind(&cmd.command)
                .execute(&mut *tx)
                .await
                .map_err(|e| e.to_string())?;
        }

        tx.commit().await.map_err(|e| e.to_string())?;

        self.get(key)
            .await
            .ok_or("Failed to fetch updated service".to_string())
    }

    pub async fn delete(&self, key: &str) -> Result<(), String> {
        // Check if any servers use this service
        let count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM servers WHERE service_key = ?")
            .bind(key)
            .fetch_one(&self.pool)
            .await
            .map_err(|e| e.to_string())?;
        if count > 0 {
            return Err("This service is used by a server.".into());
        }

        let mut tx = self.pool.begin().await.map_err(|e| e.to_string())?;

        sqlx::query("DELETE FROM service_docker_images WHERE service_key = ?")
            .bind(key)
            .execute(&mut *tx)
            .await
            .map_err(|e| e.to_string())?;

        sqlx::query("DELETE FROM service_startup_commands WHERE service_key = ?")
            .bind(key)
            .execute(&mut *tx)
            .await
            .map_err(|e| e.to_string())?;

        sqlx::query("DELETE FROM services WHERE key = ?")
            .bind(key)
            .execute(&mut *tx)
            .await
            .map_err(|e| e.to_string())?;

        tx.commit().await.map_err(|e| e.to_string())?;

        Ok(())
    }
}
