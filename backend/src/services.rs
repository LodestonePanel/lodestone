//! Service definitions ("eggs").
//!
//! Each service is a Pterodactyl-style template defined by a TOML file under
//! the `services/` directory (configurable with `LODSTONE_SERVICES_DIR`).
//! Collections (see `collections.rs`) group multiple service definitions
//! together so administrators can present curated template sets when creating
//! servers.

use std::collections::HashMap;
use std::path::PathBuf;

use serde::{Deserialize, Serialize};

use crate::auth::{ApiError, bad_request, internal};

const DEFAULT_SERVICES_DIR: &str = "services";

/// Where service TOML files live. Defaults to `services/` next to the working
/// directory; override with `LODSTONE_SERVICES_DIR`.
fn services_dir() -> PathBuf {
    std::env::var("LODSTONE_SERVICES_DIR")
        .ok()
        .filter(|value| !value.trim().is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(DEFAULT_SERVICES_DIR))
}

/// One parsed service definition. `key` is the file stem without `.toml`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ServiceDefinition {
    pub key: String,
    pub name: String,
    pub description: String,
    /// `minecraft`, `docker`, or `blank`.
    pub kind: String,
    /// Minecraft software (`vanilla`, `paper`, …) when `kind == "minecraft"`.
    pub software: String,
    /// Container image for `docker` (and the default Minecraft image).
    pub image: String,
    /// Startup command passed to the container.
    pub startup_command: String,
    pub resources: ServiceResources,
    /// Environment variables injected into the container.
    pub env: HashMap<String, String>,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct ServiceResources {
    #[serde(rename = "memoryMb")]
    pub memory_mb: u32,
    #[serde(rename = "cpuCores")]
    pub cpu_cores: u32,
    #[serde(rename = "pidsLimit")]
    pub pids_limit: u32,
}

#[derive(Debug, Deserialize)]
struct ServiceToml {
    name: String,
    description: String,
    kind: String,
    software: String,
    image: String,
    startup_command: String,
    resources: ServiceResourcesToml,
    env: HashMap<String, String>,
}

#[derive(Debug, Deserialize, Default)]
struct ServiceResourcesToml {
    memory_mb: u32,
    cpu_cores: u32,
    pids_limit: u32,
}

/// List every service definition found on disk.
pub fn list_service_definitions() -> Result<Vec<ServiceDefinition>, ApiError> {
    let dir = services_dir();
    let entries = match std::fs::read_dir(&dir) {
        Ok(entries) => entries,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return Ok(Vec::new());
        }
        Err(error) => {
            return Err(internal(format!(
                "Could not read the services directory {dir:?}: {error}"
            )));
        }
    };

    let mut definitions = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|ext| ext.to_str()) != Some("toml") {
            continue;
        }
        let Some(key) = path.file_stem().and_then(|name| name.to_str()) else {
            continue;
        };
        match parse_service_file(&path, key) {
            Ok(definition) => definitions.push(definition),
            Err(error) => {
                eprintln!("Skipping malformed service {key}: {error:?}");
            }
        }
    }

    definitions.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(definitions)
}

/// Look up a single service definition by its key.
#[allow(dead_code)]
pub fn get_service_definition(key: &str) -> Result<Option<ServiceDefinition>, ApiError> {
    let path = services_dir().join(format!("{key}.toml"));
    if !path.exists() {
        return Ok(None);
    }
    parse_service_file(&path, key).map(Some)
}

fn parse_service_file(path: &std::path::Path, key: &str) -> Result<ServiceDefinition, ApiError> {
    let contents = std::fs::read_to_string(path)
        .map_err(|error| internal(format!("Could not read service definition {key}: {error}")))?;
    let parsed: ServiceToml = toml::from_str(&contents).map_err(|error| {
        bad_request(format!(
            "Service definition {key} is not valid TOML: {error}"
        ))
    })?;

    let kind = parsed.kind.trim().to_lowercase();
    if !matches!(kind.as_str(), "minecraft" | "docker" | "blank") {
        return Err(bad_request(format!(
            "Service definition {key} has an invalid kind '{kind}'."
        )));
    }

    Ok(ServiceDefinition {
        key: key.to_string(),
        name: parsed.name,
        description: parsed.description,
        kind,
        software: parsed.software.trim().to_lowercase(),
        image: parsed.image.trim().to_string(),
        startup_command: parsed.startup_command,
        resources: ServiceResources {
            memory_mb: parsed.resources.memory_mb,
            cpu_cores: parsed.resources.cpu_cores,
            pids_limit: parsed.resources.pids_limit,
        },
        env: parsed.env,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn write_temp_service(dir: &std::path::Path, key: &str, contents: &str) {
        fs::create_dir_all(dir).ok();
        fs::write(dir.join(format!("{key}.toml")), contents).ok();
    }

    const GOOD: &str = r#"
name = "Demo Service"
description = "A demo template."
kind = "minecraft"
software = "vanilla"
image = "docker.io/itzg/minecraft-server:latest"
startup_command = ""
[resources]
memory_mb = 1024
cpu_cores = 2
pids_limit = 256
[env]
EULA = "true"
TYPE = "VANILLA"
"#;

    #[test]
    fn lists_and_gets_service_definitions() {
        let dir = std::env::temp_dir().join("lodestone-services-test");
        let _ = fs::remove_dir_all(&dir);
        write_temp_service(&dir, "demo", GOOD);
        write_temp_service(
            &dir,
            "web",
            r#"
name = "Web App"
description = "x"
kind = "docker"
software = ""
image = "nginx:latest"
startup_command = ""
[resources]
memory_mb = 0
cpu_cores = 0
pids_limit = 0
[env]
"#,
        );

        unsafe {
            std::env::set_var("LODSTONE_SERVICES_DIR", &dir);
        }
        let all = list_service_definitions().unwrap();
        unsafe {
            std::env::remove_var("LODSTONE_SERVICES_DIR");
        }

        assert_eq!(all.len(), 2);
        let keys: Vec<&str> = all.iter().map(|d| d.key.as_str()).collect();
        assert!(keys.contains(&"demo"));
        assert!(keys.contains(&"web"));

        let demo = all.iter().find(|d| d.key == "demo").unwrap();
        assert_eq!(demo.name, "Demo Service");
        assert_eq!(demo.kind, "minecraft");
        assert_eq!(demo.software, "vanilla");
        assert_eq!(demo.resources.memory_mb, 1024);
        assert_eq!(demo.env.get("EULA"), Some(&"true".to_string()));

        // A missing key returns None.
        assert!(get_service_definition("does-not-exist").unwrap().is_none());
    }

    #[test]
    fn ignores_non_toml_files() {
        let dir = std::env::temp_dir().join("lodestone-services-test2");
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).ok();
        fs::write(dir.join("README.md"), "# not a service").ok();
        write_temp_service(&dir, "only", GOOD);

        unsafe {
            std::env::set_var("LODSTONE_SERVICES_DIR", &dir);
        }
        let all = list_service_definitions().unwrap();
        unsafe {
            std::env::remove_var("LODSTONE_SERVICES_DIR");
        }

        assert_eq!(all.len(), 1);
        assert_eq!(all[0].key, "only");
    }
}
