# Lodestone backend (Podman only)

A deliberately small API for the Minecraft panel. No auth, no database, no
websockets. Services are TOML files; servers are Podman containers running
`docker.io/itzg/minecraft-server:latest`.

## Run

```bash
cd backend
cargo run
```

The API listens on `http://localhost:8080`. The frontend expects that address;
override with `NEXT_PUBLIC_API_URL` if needed. Podman must be usable by the
same user running the backend.

- `LODESTONE_SERVICES_DIR` — where service TOML files live (default `./services`).
- Container state is tracked in `./data/servers.json`.

Three Minecraft services ship in `services/`: `paper`, `vanilla`, `velocity`.

## Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Liveness check |
| GET | `/api/shells` | List available shells on the backend host |
| GET | `/api/services` | List available services (includes their TOML source) |
| POST | `/api/services` | Save a service TOML (`{ key, source }`) |
| PUT | `/api/services/{key}` | Update a service TOML |
| DELETE | `/api/services/{key}` | Remove a service (blocked while servers use it) |
| GET | `/api/servers` | List servers with live Podman status |
| POST | `/api/servers` | Create a server (`{ name, serviceKey }`) |
| POST | `/api/servers/{id}/{start,stop,restart,delete}` | Control a server |

## Service TOML format

Services are defined in TOML files. The full schema matches the Pelican Egg
creator (Configuration → Process Management → Install Script tabs).

```toml
# Service definition ("egg"). The file name is the service key.
name = "Paper"
author = "Lodestone Panel"
description = "Fast Paper server with Bukkit and Paper plugin support."
update_url = ""
force_outgoing_ip = false
file_denylist = []
features = ["eula", "java_version"]
tags = ["minecraft", "java"]

# Podman backend settings (not shown in the service editor).
software = "paper"                # empty = run the image as-is
image = "itzg/minecraft-server"   # optional; defaults to itzg for software services
startup_command = "java -Xms128M -XX:MaxRAMPercentage=95.0 -jar {{SERVER_JARFILE}}"
container_port = 25565

[resources]
memory_mb = 2048
cpu_cores = 2

[env]
USE_AIKAR_FLAGS = "true"

[[docker_images]]
name = "Default"
image = "itzg/minecraft-server"

[[startup_commands]]
name = "Default"
command = "java -Xms128M -XX:MaxRAMPercentage=95.0 -jar {{SERVER_JARFILE}}"

[process]
copy_from = ""          # inherit process settings from another service key
stop = "stop"           # command sent to stop the server (^C for SIGINT)
start_config = "{}"     # JSON: values daemon watches for startup completion
config_files = "{}"     # JSON: configuration files to modify
log_config = "{}"       # JSON: log file locations and custom log settings

[install]
copy_from = ""          # inherit install script from another service key
container = "ghcr.io/pelican-eggs/installers:debian"
entry = "/bin/bash"     # shell to run the install script
script = """#!/bin/bash
# Install script runs in the container above
echo "Installing server..."
"""
```

The file stem is the service key. Set `software` for a Minecraft platform
(the panel passes `EULA`, `TYPE`, and `MEMORY` to the itzg image), or clear it
and set `image` to run any Docker image directly. Creating a server runs Podman
with the container name `lodestone-<id>` and publishes host port `25565 + index`
to the service's `container_port`.

Services are managed in the panel at `/admin` (create at `/admin/services/new`,
edit at `/admin/services/<key>`).