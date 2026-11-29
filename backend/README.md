# Lodestone backend

A small [axum](https://github.com/tokio-rs/axum) API written in Rust, backed by SQLite via [sqlx](https://github.com/launchbadge/sqlx).

## Run

```bash
cargo run
```

The server listens on `http://localhost:3001` by default. Set `PORT` to override it. On startup it creates `data/granite.db` (override with `DATABASE_URL`) and applies the bundled migrations in `migrations/` automatically.

## Authentication

Sessions are opaque random tokens stored hashed in SQLite and sent in an `httpOnly`, `SameSite=Lax` cookie named `granite_session`. "Keep me signed in" (on by default) issues a 365-day persistent cookie; opting out issues a 12-hour one. Active sessions are renewed on use, and the cookie is only marked `Secure` when the request is HTTPS, so an HTTP deployment on a LAN address still stays signed in. Passwords are hashed with Argon2id.

| Method | Path                  | Body                                        | Response                                  |
| ------ | --------------------- | ------------------------------------------- | ----------------------------------------- |
| `POST` | `/v1/auth/register`   | `{ "email", "username", "password" }`       | `200` user + session cookie               |
| `POST` | `/v1/auth/login`      | `{ "email", "password" }`                   | `200` user + session cookie               |
| `POST` | `/v1/auth/logout`     | —                                           | `204`, deletes session and clears cookie  |
| `GET`  | `/v1/auth/me`         | — (session cookie)                          | `200` user, or `401`                      |
| `PATCH`| `/v1/auth/me`         | `{ "username"?, "email"?, "display_name"? }` | `200` updated user                        |
| `POST` | `/v1/auth/password`   | `{ "current_password", "new_password" }`    | `204` after verifying the current password |
| `POST` | `/v1/me/avatar`       | multipart `file` (AVIF/WebP/PNG/JPEG/GIF, ≤2 MiB) | `200` user with `avatar_key`               |
| `DELETE`| `/v1/me/avatar`      | —                                           | `204`, removes the stored picture          |
| `GET`  | `/v1/avatars/users/{id}` | —                                        | image bytes, or `404` when unset           |
| `GET`  | `/v1/health`          | —                                           | `{"status":"ok"}`                         |

Errors are JSON: `{ "error": "message" }`. Passwords must be at least 8 characters; usernames are 3-32 letters, numbers, or underscores. Each user also has a `display_name` (up to 50 characters, shown in the panel) that defaults to their username. Profile changes require unique email/username; password changes require the current password.

## Minecraft servers

Servers run as [`itzg/minecraft-server`](https://github.com/itzg/docker-minecraft-server) containers managed through the Podman CLI. Creation returns immediately with status `provisioning`; the image is pulled and the container started in the background, then the status becomes `ready` (or `failed` with an `error`). World data is kept in a named volume `<container>-data`.

A server is visible to its owner and to the user who created it. Others get `404`.

| Method | Path                         | Body                                                        | Response                                   |
| ------ | ---------------------------- | ----------------------------------------------------------- | ------------------------------------------ |
| `GET`  | `/v1/users`                  | —                                                           | `{ users: [{ id, username }] }`            |
| `GET`  | `/v1/servers`                | —                                                           | `{ servers: [{ ...server, container_state? }] }` |
| `GET`  | `/v1/servers/next-port`      | —                                                           | `{ port }` a new server would get          |
| `POST` | `/v1/servers`                | `{ "name", "description"?, "owner_id"?, "port"?, "software"?, "accept_eula" }` | `201 { server }` (owner defaults to you)   |
| `GET`  | `/v1/servers/{id}`           | —                                                           | `{ server, container_state? }`             |
| `POST` | `/v1/servers/{id}/power`     | `{ "action": "start" \| "stop" \| "restart" }`              | `{ server, container_state? }` when done   |
| `GET`  | `/v1/servers/{id}/console`   | WebSocket upgrade                                           | console stream, see below                  |
| `GET`  | `/v1/servers/{id}/activity`  | —                                                           | `{ events: [{ id, kind, detail, created_at, actor }] }` |
| `POST` | `/v1/servers/{id}/avatar`    | multipart `file` (AVIF/WebP/PNG/JPEG/GIF, ≤2 MiB)                | `{ avatar_key }`                                  |
| `DELETE`| `/v1/servers/{id}/avatar`   | —                                                           | `204`, removes the picture                        |
| `GET`  | `/v1/avatars/servers/{id}`   | —                                                           | image bytes, or `404` when unset                  |

**Creating a server.** `software` is one of `vanilla` (default), `paper`, `purpur`, `fabric`, `forge` or `neoforge` and is passed to the image as `TYPE`, always with the latest Minecraft version. `port` is the host port players join on (1024–65535); without it the lowest free port from `MC_PORT_BASE` is used. A chosen port that another server or another program on the host already uses gets `409`. Servers include `software` in every response.

**Power actions** wait until the runtime is done. Stopping sends SIGTERM so the server saves its world and is killed only after 60 seconds; a stopped server stays stopped until it is started again. A second action on the same server while one is running gets `409`.

**Activity** records server creation, power actions, file writes/folders/renames/deletes and added sub-users, each with the actor and timestamp. The latest 100 events are returned, newest first.

**Console protocol** (JSON text frames). The server sends `{"type":"status","status","error"}` while the container is provisioned, then `{"type":"log","line"}` for the last 500 log lines and every new one, `{"type":"response","command","output","ok"}` for each command, and `{"type":"closed","reason"}` when the log stream ends. The client sends `{"type":"command","command":"list"}`. Commands go through the image's bundled `rcon-cli` and are serialized per container. Cross-origin handshakes are rejected.

### Files

The file manager works on the server's `/data` directory (world, `server.properties`, mods, …). Each operation runs a coreutils program in a short-lived helper container that mounts the server's named volume, as the user the server runs as. Files are therefore available **whether the game server is running or stopped**. `path` is always relative to `/data`; `..` is rejected.

Reading files needs `file_read`; creating, editing, renaming, uploading and deleting need `file_write`. Missing permissions return `403`.

| Method   | Path                                   | Body / query                          | Response                                        |
| -------- | -------------------------------------- | ------------------------------------- | ----------------------------------------------- |
| `GET`    | `/v1/servers/{id}/files?path=`         | —                                     | `{ path, entries: [{ name, kind, size, modified }] }`, folders first |
| `DELETE` | `/v1/servers/{id}/files?path=`         | —                                     | `204`, deletes folders recursively              |
| `GET`    | `/v1/servers/{id}/files/content?path=` | —                                     | `{ path, content }` for UTF-8 text up to 2 MiB  |
| `PUT`    | `/v1/servers/{id}/files/content?path=&overwrite=` | raw file bytes (max. 512 MiB) | `204`; `409` if it exists and `overwrite` is not `true` |
| `GET`    | `/v1/servers/{id}/files/download?path=` | —                                    | the file, or a folder as `.tar.gz`              |
| `POST`   | `/v1/servers/{id}/files/folders`       | `{ "path" }`                          | `201`                                           |
| `POST`   | `/v1/servers/{id}/files/move`          | `{ "from", "to" }`                    | `204`; never replaces an existing entry         |

Uploads are streamed into a temporary file that only replaces the target once complete.

### Sub-users

Owners can grant other registered accounts explicit permissions on a server. The owner is listed with `owner: true` and every permission; that cannot be changed.

| Method  | Path                                     | Body                       | Response                                            |
| ------- | ---------------------------------------- | -------------------------- | --------------------------------------------------- |
| `GET`   | `/v1/servers/{id}/subusers`              | —                          | `{ subusers: [{ id, username, owner, permissions }] }` |
| `POST`  | `/v1/servers/{id}/subusers`              | `{ "username", "permissions" }` | `201 { id, username, owner, permissions }`      |
| `PATCH` | `/v1/servers/{id}/subusers/{user_id}`    | `{ "permissions" }`        | `{ id, username, owner, permissions }`              |
| `DELETE`| `/v1/servers/{id}/subusers/{user_id}`    | —                          | `204`                                               |

`permissions` is an array of `power_start`, `power_stop`, `power_restart`, `console_command`, `file_read` and `file_write`. At least one is required. Adding, changing and removing are owner-only; unknown or duplicate keys, unknown usernames and the owner themselves are rejected. Servers a user has access to appear in their `/v1/servers` list, and inaccessible servers return `404`.

### Configuration

| Variable            | Default                                    | Purpose                                              |
| ------------------- | ------------------------------------------ | ---------------------------------------------------- |
| `CONTAINER_RUNTIME` | `podman`                                   | Container CLI (`docker` works too, e.g. for testing) |
| `MC_IMAGE`          | `docker.io/itzg/minecraft-server:latest`   | Server image                                         |
| `MC_FILE_IMAGE`     | `MC_IMAGE`                                 | Image for short-lived file-management containers     |
| `MC_MEMORY`         | `2G`                                       | Java heap per server (`MEMORY`)                      |
| `MC_PORT_BASE`      | `25565`                                    | First host port; servers without a chosen port get the next free one|
| `MC_FILE_USER`      | `1000:1000`                                | `UID:GID` file operations run as (the image's `UID`/`GID`) |
| `S3_ENDPOINT`       | `http://127.0.0.1:3900`                    | Garage/S3 endpoint for profile pictures    |
| `S3_REGION`         | `garage`                                   | S3 signing region                          |
| `S3_BUCKET`         | `lodestone`                                | Bucket for uploaded pictures               |
| `S3_ACCESS_KEY`     | dev key in `deploy/garage/generated.env`       | S3 access key ID                           |
| `S3_SECRET_KEY`     | dev key in `deploy/garage/generated.env`       | S3 secret key                              |
| `COOKIE_SECURE`     | request scheme                                 | Override the session cookie `Secure` flag  |
| `REGISTRATION_INVITE_CODE` | unset                                   | Require an invite code to register         |
| `ALLOWED_IMAGE_PREFIXES`   | unset                                   | Comma-separated allowed image registries   |

With rootless Podman, the user running the API must be able to run `podman` and publish the chosen ports (ports below 1024 need extra configuration).
