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
| GET | `/api/services` | List available services (includes their TOML source) |
| POST | `/api/services` | Save a service TOML (`{ key, source }`) |
| PUT | `/api/services/{key}` | Update a service TOML |
| DELETE | `/api/services/{key}` | Remove a service (blocked while servers use it) |
| GET | `/api/servers` | List servers with live Podman status |
| POST | `/api/servers` | Create a server (`{ name, serviceKey }`) |
| POST | `/api/servers/{id}/{start,stop,restart,delete}` | Control a server |

Service files have this shape:

```toml
name = "Paper"
description = "Fast Paper server."
image = "itzg/minecraft-server"   # optional; defaults to itzg for software services
software = "paper"                # empty = run the image as-is
startup_command = ""              # optional, run with sh -c
container_port = 25565

[resources]
memory_mb = 2048
cpu_cores = 2

[env]
USE_AIKAR_FLAGS = "true"
```

The file stem is the service key. Set `software` for a Minecraft platform
(the panel passes `EULA`, `TYPE`, and `MEMORY` to the itzg image), or clear it
and set `image` to run any Docker image directly. Creating a server runs Podman
with the container name `lodestone-<id>` and publishes host port `25565 + index`
to the service's `container_port`.

Services are managed in the panel at `/admin`.
