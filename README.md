# Lodestone Panel

Lodestone Panel is a Minecraft server panel: a Next.js UI for creating and managing servers, backed by a Rust API that runs each world in its own container. It is a [moonrepo](https://moonrepo.dev/) monorepo with two independently configured projects.

| Project                   | Stack                                                                                                                                                  |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [`backend/`](./backend)   | Rust axum API, SQLite via [sqlx](https://github.com/launchbadge/sqlx), Argon2id passwords, cookie sessions, [Podman](https://podman.io/) CLI for containers |
| [`frontend/`](./frontend) | Next.js 16 App Router (`src/`, TypeScript, Tailwind CSS 4, Biome, React Compiler, Cache Components, shadcn/ui, `@/*` alias), pnpm                         |
| [`packages/editor/`](./packages/editor) | In-house editor utilities (tokenizer, language detection, diagnostics) used by the Next.js frontend |

Projects are registered in [`.moon/workspace.yml`](./.moon/workspace.yml); toolchains and tasks live in [`.moon/toolchains.yml`](./.moon/toolchains.yml) and each project's `moon.yml`.

## Features

- **Accounts** — email/username/password registration, login, logout, and opaque httpOnly session cookies.
- **Server lifecycle** — create servers with a choice of software (vanilla, Paper, Purpur, Fabric, Forge, NeoForge) and port; Start, Restart, and Stop; provisioning happens in the background and survives an API restart.
- **Live console** — a WebSocket streams the last 500 log lines and new output; commands are sent through the image's `rcon-cli`. Level-based colors (ERROR red, WARNING amber, other grey).
- **File manager** — browse the server's `/data` directory, edit text files, upload (including drag and drop), download files or folders as `.tar.gz`, rename, and delete.
- **Code editor** — dedicated file routes (`/dashboard/servers/{id}/files/{path}`), multi-tab editing with preserved buffers/undo history, hierarchical file tree sidebar, line numbers, active line highlighting, bracket matching/closing, folding, search/replace, autocomplete, YAML/JSON diagnostics, multiple selections, Skript/Properties/TOML/INI language support.
- **Server settings** — edit name, description, port, owner, and choose between an amber initial tile or the Lodestone logo; activity-logged and owner-only.
- **Access control** — owners can grant sub-users exact permissions for power, console and files; API requests are authenticated with the session cookie.

## Lodestone Panel vs Pterodactyl (honest assessment)

| Area | Pterodactyl | Lodestone (current) |
| --- | --- | --- |
| **Maturity** | Years in production, thousands of deployments | Early development, single-user prototype |
| **Panel features** | Nests/eggs, scheduled tasks, backups, databases, allocations, SFTP, API keys, 2FA, Wings daemon for multi-node | Single-node, no scheduled tasks/backups/database management, no SFTP/API keys/2FA |
| **Architecture** | PHP (Laravel) + Go daemon (Wings), separate panel/daemon | Rust (axum) + Next.js, monolithic API with Podman exec |
| **Console** | xterm.js, full ANSI, PTY | Custom DOM terminal with ANSI colors, no PTY |
| **File editor** | Basic textarea via browser | Custom editor with tabs, diagnostics, search and completions |
| **Permissions** | Role-based (admin/user) with granular API keys | Six explicit permissions (Power/Console/Files), owner-only management |
| **Multi-user** | Full user management, servers per user, allocations | Sub-users per server only, no global users list |
| **Database** | MySQL/MariaDB/PostgreSQL | SQLite only |
| **Container runtime** | Wings daemon (Docker) | Direct Podman/Docker CLI calls from API |

**We are not a Pterodactyl replacement yet.** Lodestone is a simpler, opinionated panel for personal/small-group use where you want a modern stack (Rust + Next.js) and a good editing experience. If you need multi-node, scheduled backups, database management, SFTP, or a mature ecosystem, use Pterodactyl.

## Requirements

- [`moon`](https://moonrepo.dev/docs/install) on your `PATH`
- Rust (`cargo`) and Node.js with pnpm — versions are read from your `PATH`, moon does not download toolchains
- [Podman](https://podman.io/) to run Minecraft servers (Docker works too — see [Configuration](#configuration)); the user running the API must be able to publish the chosen ports

## Getting started

```bash
curl -fsSL https://moonrepo.dev/install/moon.sh | bash
source "$HOME/.moon/bin/env"
moon run root:all
```

Frontend: `http://localhost:3000` — API: `http://localhost:3001`. On first start the API creates `backend/data/granite.db` and applies the migrations in `backend/migrations/` automatically. Register an account, then create a server from the dashboard.

## Pages

- `/` — landing page with sign-in and registration links
- `/login`, `/register` — authentication forms
- `/dashboard` — your servers, with a **Create Server** dialog (name, description, software, port, owner)
- `/dashboard/servers/[id]` — server details, power controls, and the live console
- `/dashboard/servers/[id]/files` — the file manager (works while the server is stopped)
- `/dashboard/servers/[id]/files/{path}` — dedicated in-house editor for a file
- `/dashboard/servers/[id]/properties` — edit `server.properties` with a live, color-coded MOTD preview (codes shown greyed out)
- `/dashboard/servers/[id]/activity` — audit trail of power actions, file changes and sub-users, with the actor
- `/dashboard/servers/[id]/subusers` — grant permissions by username, change them, or revoke access
- `/dashboard/servers/[id]/settings` — edit name, description, port, owner, and server icon (initial or Lodestone logo)
- `/settings` — change display name, username, email, and password

The dashboard is protected twice: `frontend/src/proxy.ts` redirects visitors without a session cookie to `/login`, and the server-side data access layer validates the cookie against `GET /v1/auth/me` before rendering user data. Unauthorized API responses from server components also redirect to `/login`.

## How it fits together

The browser reaches the API through a Next.js rewrite (`/v1/*` → `http://localhost:3001/v1/*`), so cookies stay same-origin. This covers the console WebSocket (`/v1/servers/{id}/console`) and file uploads as well. The rewrite's proxy timeout is raised to 10 minutes (`experimental.proxyTimeout`) because stopping a server waits up to a minute for the world to save; a reverse proxy in front of the panel needs a similar read timeout.

Each server is an [`itzg/minecraft-server`](https://github.com/itzg/docker-minecraft-server) container with a named volume for its world data. Creation returns immediately with status `provisioning`, then becomes `ready` (or `failed` with an error). Power actions wait for the runtime to finish, and stop sends SIGTERM so the world can save. File operations run coreutils in a short-lived helper container that mounts the server's volume, so files stay available while the server is stopped.

## Configuration

| Variable            | Default                                  | Used by  | Purpose                                                       |
| ------------------- | ---------------------------------------- | -------- | ------------------------------------------------------------- |
| `API_URL`           | `http://localhost:3001`                  | frontend | API origin for the rewrite and server-side data fetching      |
| `PORT`              | `3001`                                   | backend  | API listen port                                               |
| `DATABASE_URL`      | `sqlite://data/granite.db`               | backend  | SQLite database file                                          |
| `CONTAINER_RUNTIME` | `podman`                                 | backend  | Container CLI (`docker` also works)                            |
| `MC_IMAGE`          | `docker.io/itzg/minecraft-server:latest` | backend  | Server image                                                  |
| `MC_MEMORY`         | `2G`                                     | backend  | Java heap per server                                          |
| `MC_PORT_BASE`      | `25565`                                  | backend  | First host port; servers without a chosen port get the next free one |
| `MC_FILE_USER`      | `1000:1000`                              | backend  | `UID:GID` used for file operations inside the container       |

## Common tasks

```bash
moon run root:all            # start the full stack (API + web), stays running
moon run root:check          # run every check, test, and build
moon run :build              # build both projects
moon run :lint               # clippy + Biome
moon run :check              # type-check both projects
moon run backend:test
moon run frontend:typecheck
moon query projects          # inspect the project graph
```

The root project in [`moon.yml`](./moon.yml) defines `root:all` (starts both dev servers and keeps them running until you stop it) and `root:check` (backend lint/check/test/build and frontend lint/typecheck/build). Formatting tasks are excluded from `check` because they modify files. Individual targets are `backend:{dev,build,check,test,format,lint}`, `frontend:{dev,build,lint,format,typecheck}`, and `editor:{lint,typecheck}`.

## API

All endpoints are under `/v1/`. See [`backend/README.md`](./backend/README.md) for the complete tables and protocols:

- [Authentication](./backend/README.md#authentication) — register, login, logout, `me`, and user listing
- [Minecraft servers](./backend/README.md#minecraft-servers) — create, list, get, power actions, settings (PATCH), and the console WebSocket
- [Files](./backend/README.md#files) — listing, read/write, download, folders, and move
- [Sub-users](./backend/README.md#sub-users) — list, add, update permissions, remove
- [Activity](./backend/README.md#activity) — audit trail