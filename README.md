# Lodestone Panel

A **Minecraft-only** server panel in two parts: a Next.js 16 frontend and a small
Rust/Axum API that talks to **Podman**. Services are TOML files ("eggs") in the
Pelican/Pterodactyl style; servers are Podman containers. Accounts, sessions,
services, nodes, servers, and passkeys are persisted in a local **SQLite**
database.

> Status: **early prototype / demo**. It works end to end on a single machine,
> but there is no realtime layer and a lot of the Pelican-style data is stored
> without being applied. See
> [What still needs to be done](#what-still-needs-to-be-done) — there is much,
> very much left.

---

## Contents

- [Design rules](#design-rules)
- [Requirements](#requirements)
- [Quick start](#quick-start)
- [Project layout](#project-layout)
- [Features — what works today](#features--what-works-today)
  - [Accounts, login & access](#accounts-login--access)
  - [Passkeys](#passkeys)
  - [Dashboard](#dashboard)
  - [Create server](#create-server)
  - [Server list cards](#server-list-cards)
  - [Admin / services](#admin--services)
  - [Service editor](#service-editor)
  - [Backend API](#backend-api)
  - [Service TOML format](#service-toml-format)
  - [Stock services](#stock-services)
  - [Tooling and CI](#tooling-and-ci)
- [What still needs to be done](#what-still-needs-to-be-done)
- [Contributing](#contributing)

---

## Design rules

These are deliberate constraints, not oversights:

- Minecraft only. No example/sample servers, no generic app hosting.
- SQLite for all persistent state; no websockets, no SFTP, no plugins, no old
  Granite features. All panel access requires an account.
- Backend is **Podman-only** (no Docker daemon, no container runtime abstraction).
- Dark mode is forced; there is no theme library or theme toggle.
- The frontend is a client app: all data comes from the backend API, never from
  hardcoded server data.
- Services are plain TOML files; the file stem is the service key.

## Requirements

- Node.js 22+ and pnpm 11 (the repo pins `pnpm@11.3.0`)
- Rust stable with `rustfmt` and `clippy`
- Podman usable by the same user that runs the backend
- [moon](https://moonrepo.dev/) v2+ installed globally (`moon --version`)
- Linux or macOS for the current smoke workflow; moon tasks are written to be
  cross-platform, but the backend is a Unix-oriented prototype

## Quick start

```bash
cd lodestone

# Start frontend (:3000) and backend (:8080) together
moon run root:all
```

Open <http://localhost:3000>. You will be sent to `/register` first: create the
**first account**, which automatically receives the `admin` rank. Every later
account is a regular `user`. Subsequent visits go through `/login`. Panel pages
and API routes reject unauthenticated requests.

Other useful commands:

```bash
moon run :check          # tsc, Oxlint, Oxfmt, Clippy, rustfmt, cargo check/test
moon run :build          # production builds for both projects
moon projects            # list moon projects (frontend, backend, root)

# Or run directly
cd frontend && pnpm dev
cd backend  && cargo run
```

Configuration:

| Variable | Used by | Default | Purpose |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_API_URL` | frontend | `http://localhost:8080` | Backend base URL |
| `LODESTONE_SERVICES_DIR` | backend | `./services` | Directory of service TOML files |
| `LODESTONE_STATE_DIR` | backend | `data/dev` (dev), `/var/lib/lodestone` (prod) | SQLite DB + identity key location |
| `LODESTONE_DEV` | backend | unset | Use dev paths and `localhost` as the passkey RP ID |
| `LODESTONE_RP_ID` | backend | `localhost` (dev), `lodestone.local` (prod) | WebAuthn relying party ID |
| `LODESTONE_RP_ORIGIN` | backend | `http://localhost:8080` (dev) | WebAuthn origin (must match the public URL) |
| `LODESTONE_CORS_ORIGINS` | backend | `http://localhost:3000,http://127.0.0.1:3000` | Allowed frontend origins |

Runtime state lives in a SQLite database (`lodestone.db`) in the state directory
(gitignored). Server containers are named `lodestone-<id>`. See
[`docs/passkeys.md`](docs/passkeys.md) for WebAuthn configuration details.

## Project layout

| Path | Role |
| --- | --- |
| `frontend/` | Next.js 16 app (React 19, Tailwind 4, shadcn/Base UI) |
| `frontend/src/app/dashboard/page.tsx` | Server list + **Create server** |
| `frontend/src/app/admin/page.tsx` | Service list + **New service** |
| `frontend/src/app/login/page.tsx`, `frontend/src/app/register/page.tsx` | Sign-in / registration pages |
| `frontend/src/app/settings/page.tsx` | Security settings (passkey management) |
| `frontend/src/components/auth-provider.tsx` | Session guard, header, login methods and logout |
| `frontend/src/components/auth-form.tsx` | Shared login/register form with passkey buttons |
| `frontend/src/components/passkey-manager.tsx` | Add/list/delete passkeys |
| `frontend/src/lib/webauthn.ts` | Browser WebAuthn base64url ⇄ ArrayBuffer helpers |
| `frontend/src/app/admin/services/new/page.tsx` | Create service page |
| `frontend/src/app/admin/services/[key]/page.tsx` | Edit service page |
| `frontend/src/components/service-editor.tsx` | Shared create/edit editor |
| `frontend/src/components/toml-editor.tsx` | Monaco TOML/shell editors (client-only) |
| `frontend/src/app/dashboard/servers/new/page.tsx` | Three-tab server creation page |
| `frontend/src/app/dashboard/servers/[id]/page.tsx` | Server console + live stats page |
| `frontend/src/app/admin/nodes/page.tsx` | Node management page |
| `frontend/src/components/create-server-form.tsx` | Server creation form component |
| `frontend/src/components/server-card.tsx` | Status/metadata row |
| `frontend/src/lib/toml.ts` | Draft ⇄ TOML conversion + required-field validation |
| `frontend/src/lib/api.ts` | Typed API client |
| `frontend/src/lib/node-status.ts` | Node connection state helpers |
| `backend/src/main.rs` | Axum API, WebAuthn handlers, service parsing, all `podman` calls |
| `backend/src/db.rs` | SQLite connection, pool and schema migrations |
| `backend/src/db/auth.rs` | Accounts, Argon2 password hashing, sessions |
| `backend/src/db/passkey.rs` | Passkey credential storage |
| `backend/src/db/{node,server,service}.rs` | Remaining SQLite stores |
| `backend/src/identity.rs` | Daemon identity generation & persistence |
| `backend/src/allocation.rs` | Primary allocation validation |
| `docs/passkeys.md` | Passkey flows, platform guidance and configuration |
| `backend/services/*.toml` | Stock services (paper, vanilla, velocity) |
| `.moon/workspace.yml`, `moon.yml`, `frontend/moon.yml`, `backend/moon.yml` | moonrepo v2 config |
| `.github/workflows/ci.yml` | Code Quality CI |

---

## Features — what works today

### Accounts, login & access

- Registration at `/register` and sign-in at `/login`; all other pages require a
  session. The root page routes to `/dashboard` or `/login` based on the session.
- **The first account ever created is an admin**; later accounts are regular
  users. The header shows the username and an `admin` badge where applicable,
  plus a **Log out** button.
- Passwords are stored as Argon2id PHC strings (never plain text) in SQLite.
  Sessions use a random 256-bit token in an **HttpOnly, SameSite=Lax cookie**
  (`lodestone_session`, with `Secure` when HTTPS is detected). Tokens last 7
  days, survive restarts, and are invalidated on logout. Bearer tokens remain
  accepted for API clients and the daemon.
- Admin-only actions: creating/updating/deleting services and nodes. Reading and
  server operations are available to every signed-in account.
- The daemon API (`/api/daemon/*`) still authenticates with the daemon identity
  key, not a user session.

### Passkeys

- Optional passwordless sign-in using WebAuthn passkeys. Register and manage
  them under **Settings → Security** (`/settings`).
- Two sign-in flows: a username-less **Sign in with a passkey** button
  (discoverable credentials, with browser autofill / conditional UI in the
  username field) and a username-scoped **Use a passkey for this account** link
  next to the password field.
- Passkeys are stored as public keys in SQLite (`passkey_credentials`); private
  keys never leave your authenticator. Multiple passkeys per account are
  supported and can be deleted individually.
- Password sign-in remains available as a fallback. WebAuthn requires a secure
  context: HTTPS in production, `http://localhost` in development.
- Full details, platform guidance, and configuration are in
  [`docs/passkeys.md`](docs/passkeys.md).

### Dashboard

- Server list fetched from `GET /api/servers` on mount; empty by default.
- Empty state with explanation and a **Create server** action.
- "Panel API is offline" hint when the backend cannot be reached.
- **Create server** button pinned to the top-right.
- Link to `/admin` in the top-left.
- Heading count ("No servers yet." / "N Minecraft servers.").
- Forced dark theme, Inter/JetBrains Mono/Geist Pixel fonts, responsive layout.

### Create server

- **Page** at `/dashboard/servers/new` (replaced the dashboard dialog).
- **Tab 1 — General:** required server name, optional description, node selector
  populated from registered nodes, primary allocation (IPv4 address and port).
  Shows the selected node's name, connection status, and available information.
  The requested allocation is validated by the node when creating the server.
- **Tab 2 — Service & Installation:** select an existing service (egg), then pick
  one of its named Docker images and view the corresponding image.
- **Tab 3 — Resource Limits & Docker:** CPU (Unlimited/Limited with percentage),
  Memory (Unlimited/Limited with MiB), Disk (Unlimited/Limited with MiB),
  Swap (Unlimited/Limited/Disabled, default 128 MiB when limited),
  OOM Killer (Enabled/Disabled), Docker Image Name and Image (from service).
- All supported settings are passed to the node for validation and used in the
  local container creation flow.

### Server list cards

- Name with initial avatar, service software or image, published host port.
- Status badge mapped from Podman status: running → Online (green),
  starting/restarting → Starting/Restarting (amber, pulsing), exited/paused →
  Stopped/Paused, dead → Failed, anything else → Unknown.
- Row links to `/dashboard/servers/<id>`, where ids are plain sequential
  numbers (`0`, `1`, `2`, …) with no `srv-` prefix.
- Status comes from `podman inspect` when the list endpoint is called.

### Server detail / console

- Page at `/dashboard/servers/<id>`, linked from every server card.
- Header shows the server name, description, status, software, published port
  and id.
- Live usage tiles for CPU (`podman stats`), RAM (used / limit) and disk
  (writable layer via `podman inspect --size`).
- Console panel shows the last 200 lines from `podman logs`, auto-scrolls to the
  bottom and refreshes every 5 seconds alongside the stats.
- A Refresh button forces an immediate update.

### Admin / services

- Service list from `GET /api/services`: name, software badge or `docker`,
  description, image, container port, memory and CPU.
- **New service** button (top-right) linking to `/admin/services/new`.
- Per-row edit (pencil) and delete (trash) actions.
- Delete confirmation dialog; backend refuses deletion while a server uses the
  service and surfaces the error inline.
- Empty state and offline hint, same as the dashboard.

### Admin / nodes

- Page at `/admin/nodes` linked from the Admin header.
- Add, edit, and remove nodes with name, optional description, daemon URL, and
  authentication key.
- **Test Connection** action performs an authenticated `GET /api/daemon/status`
  call to the daemon.
- Connection states: Online, Offline, Authentication Failed, Unreachable, Error.
- Online nodes show daemon name, version, platform, architecture, and Podman
  availability.
- Authentication keys are never returned by the API or shown in the UI.
- Node list feeds the node selector on the server creation page.

### Service editor

Dedicated admin pages: `/admin/services/new` and `/admin/services/[key]` (the
edit route is `force-dynamic`). A single shared client component provides:

- **Top-level tabs:** Visual editor / TOML editor. Switching preserves
  unfinished input: entering TOML generates it from the current draft;
  returning to Visual parses the current TOML back into the draft. Invalid TOML
  blocks the switch with an error message.
- **Inside Visual editor:** a sidebar on large screens with General, Process
  Management and Install Script sections; on smaller screens these become three
  equal-width tabs directly below the Visual/TOML tabs.
- **Required fields (marked `*`):** Name, Author, Startup Commands, Stop
  command, Script Container, Script Entry. Missing fields are reported together
  before save.
- **General:** name, author, description, update URL (raw YAML/JSON hint),
  force outgoing IP switch, file denylist, features, tags, named Docker images
  list (first image is the default), named startup commands list (first command
  is the default), with add/remove row controls.
- **Process Management:** "copy settings from" service picker, stop command
  (`^C` hint for SIGINT), start configuration, configuration files and log
  configuration (three JSON textareas).
- **Install Script:** "copy settings from" service picker, script container,
  script entry dropdown, and a Monaco shell-script editor.
- **TOML editor:** Monaco with a locally bundled worker (no CDN), custom
  Lodestone dark theme, TOML and shell modes, loaded through `next/dynamic`
  with `ssr: false`.
- Save creates/updates the TOML via the API; new service keys are derived from
  the name (lowercased, invalid characters replaced with `-`).
- Delete action with confirmation on the edit page.
- Backend-only keys (`software`, `image`, `startup_command`, `container_port`,
  `[resources]`, `[env]`) are preserved through Visual ⇄ TOML round trips even
  though they have no form controls.

### Backend API

| Method | Path | What it does |
| --- | --- | --- |
| `GET` | `/api/health` | Liveness (`{"ok":true}`) |
| `POST` | `/api/auth/register` | Create account; first one becomes admin |
| `POST` | `/api/auth/login` | Sign in, sets the session cookie |
| `POST` | `/api/auth/logout` | Invalidate the session and clear the cookie |
| `GET` | `/api/auth/me` | Current account (requires session) |
| `POST` | `/api/auth/passkeys` | Start passkey registration with `{ name }` |
| `POST` | `/api/auth/passkeys/finish` | Finish registration with `{ credential }` |
| `GET` | `/api/auth/passkeys` | List the signed-in user's passkeys |
| `DELETE` | `/api/auth/passkeys/{id}` | Delete a passkey |
| `POST` | `/api/auth/passkeys/login/start` | Start username-scoped login with `{ username }` |
| `POST` | `/api/auth/passkeys/login/finish` | Finish with `{ credential, authId }` |
| `POST` | `/api/auth/passkeys/login/discoverable/start` | Start username-less login |
| `POST` | `/api/auth/passkeys/login/discoverable/finish` | Finish with `{ credential, authId }` |
| `GET` | `/api/shells` | Static shell list (Unix or Windows variant) |
| `GET` | `/api/services` | All services, including TOML source |
| `POST` | `/api/services` | Create `{ key, source }`, validates key and TOML |
| `PUT` | `/api/services/{key}` | Update service TOML |
| `DELETE` | `/api/services/{key}` | Delete service (blocked if in use) |
| `GET` | `/api/nodes` | Registered nodes (public data only) |
| `POST` | `/api/nodes` | Create `{ name, description, url, key }` |
| `PUT` | `/api/nodes/{id}` | Update a node |
| `DELETE` | `/api/nodes/{id}` | Delete a node (blocked if in use) |
| `POST` | `/api/nodes/{id}/test` | Test daemon connection |
| `GET` | `/api/servers` | Servers with live Podman status |
| `POST` | `/api/servers` | Create server with full settings (sequential id) |
| `GET` | `/api/servers/{id}` | One server with live status |
| `GET` | `/api/servers/{id}/stats` | Live CPU/RAM/disk usage |
| `GET` | `/api/servers/{id}/logs` | Last 200 console lines |
| `POST` | `/api/servers/{id}/{start,stop,restart,delete}` | Control a server |

### Daemon API (authenticated, used by panel)

| Method | Path | What it does |
| --- | --- | --- |
| `GET` | `/api/daemon/status` | Returns node info (`name`, `version`, `platform`, `arch`, `podmanAvailable`) |
| `POST` | `/api/daemon/servers/validate` | Validates allocation + resource settings; no container is created |

Daemon endpoints require `Authorization: Bearer <key>`. The key is generated on
first startup and stored at `/var/lib/lodestone/identity.key` (production) or
`data/dev/identity.key` (development, via `LODESTONE_DEV=1`).

Additional backend behavior:

- Seeds `paper`, `vanilla` and `velocity` TOML files into the services directory
  on first run if they are missing.
- Loads every `*.toml` at startup; invalid files are skipped with a log line.
- Validates service keys (1–64 chars, lowercase letters, digits, `-`, `_`) and
  server names (1–100 chars).
- Creates containers with `podman run -d --name lodestone-<id> -p <host>:<container>`.
- In Minecraft mode (`software` set): injects `EULA=TRUE`, `TYPE=<SOFTWARE>`,
  `MEMORY=<n>M`, plus `--memory` and `--cpus` limits.
- In raw image mode (`software` empty, `image` set): runs the image directly.
- Appends `sh -c <startup_command>` when a startup command is configured.
- Host ports start at 25565 and are assigned as `25565 + <number of servers>`.
- Persists accounts, sessions, services, nodes, servers and passkeys in SQLite
  (`<state-dir>/lodestone.db`); start/stop/restart/delete call the matching
  `podman` command and refresh status.
- Permissive CORS (any origin/method/header).

### Service TOML format

The schema mirrors the Pelican Egg creator:

```toml
name = "Paper"
author = "Lodestone Panel"
description = "..."
update_url = ""
force_outgoing_ip = false
file_denylist = []
features = ["eula", "java_version"]
tags = ["minecraft", "java"]

# Backend-only settings (hidden in the editor)
software = "paper"
image = "itzg/minecraft-server"
startup_command = "java -jar {{SERVER_JARFILE}}"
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
command = "java -jar {{SERVER_JARFILE}}"

[process]
copy_from = ""
stop = "stop"
start_config = "{}"
config_files = "{}"
log_config = "{}"

[install]
copy_from = ""
container = "ghcr.io/pelican-eggs/installers:debian"
entry = "/bin/bash"
script = """..."""
```

`software` set = Minecraft platform on the itzg image. Empty `software` = run
`image` directly. The full reference lives in
[`backend/README.md`](backend/README.md).

### Stock services

- **Paper** — `software = "paper"`, 2048 MB, 2 CPUs, `USE_AIKAR_FLAGS`.
- **Vanilla** — `software = "vanilla"`.
- **Velocity** — `software = "velocity"`.

### Tooling and CI

- moonrepo v2 workspace with `frontend`, `backend` and `root` projects.
- `moon run root:all` starts both dev servers; `moon run :check` and
  `moon run :build` cover all checks and production builds.
- Frontend: **Oxlint** (`.oxlintrc.json`) + **Oxfmt** (`.oxfmtrc.json`), no
  ESLint/Prettier.
- Backend: **Clippy** with `-D warnings` and **rustfmt**.
- GitHub Actions `Code Quality CI` on PRs to `main` and pushes to `main`:
  frontend typecheck/lint/format/build, backend fmt/clippy/check/release build,
  and a PR-only integration job that builds both, installs Podman and smoke
  tests the API.

### Daemon identity & authentication

- On first production startup the daemon generates a cryptographically secure
  key (≥ 256 bits from `/dev/urandom`) and stores it at
  `/var/lib/lodestone/identity.key` with mode `0o600`.
- The key is reused across restarts; if the file is missing, unreadable or
  invalid, startup fails with an explicit error — the key is **never silently
  regenerated**.
- In development (`LODESTONE_DEV=1`) the state directory is `data/dev/` instead
  of `/var/lib/lodestone/`. `moon run root:all` sets this automatically and
  registers a local node using the development identity.
- The panel authenticates to the daemon with `Authorization: Bearer <key>`.
  Requests time out after 5 seconds. Keys are never logged.

---

## What still needs to be done

Short version: **much, very much.** The panel is a working skeleton, not a
product. The gaps below are grouped by area; almost every group is a project of
its own.

### 1. Security and access

- [x] Accounts, login/registration, Argon2 password hashing and HttpOnly cookie
      sessions — first account becomes admin.
- [x] Route guards on every panel page and middleware on every API route.
- [x] Session tokens in `HttpOnly` + `SameSite=Lax` cookies (`Secure` on HTTPS).
- [x] Optional WebAuthn passkeys for passwordless and username-scoped sign-in.
- [ ] Add CSRF protection; cookie `SameSite=Lax` mitigates but does not replace it.
- [ ] The backend still listens on `0.0.0.0:8080` with permissive CORS. Bind to
      localhost by default and add TLS/reverse-proxy guidance.
- [ ] No ownership model: any signed-in account can see and operate every
      service and server; only service/node mutations are admin-only.
- [ ] No rate limiting, audit log, password reset, or secret/config management.

### 2. Server detail and control plane

- [x] Server detail page at `/dashboard/servers/<id>` with stats header and
      console (last 200 log lines, refreshed every 5s).
- [ ] Expose start / stop / restart / delete buttons in the UI — the API actions
      exist but nothing calls them.
- [ ] Add console stdin, RCON for Minecraft, command sending and a player list.
- [ ] Add file manager / editor for server files (the `file_denylist` field is
      stored but unused).
- [ ] Add resource graphs (CPU, memory, disk), uptime, crash detection and
      restart policies.
- [ ] Add server settings: configurable port, environment variables, memory/CPU
      overrides, auto-start, version selection.
- [ ] Add backups, snapshots, world management and restore flows.
- [ ] Add scheduling (start/stop/restart on cron) and update handling
      (`update_url` is currently decorative).
- [ ] No realtime updates: add polling or websockets so status changes without
      a manual page reload.
- [ ] Handle port allocation properly: `25565 + server count` can collide after
      deletions, and Podman errors are not reconciled with stored records.
- [ ] Reconcile the server table with real Podman state on startup; clean up
      orphaned containers when records are lost.
- [ ] Use collision-safe server IDs (millisecond timestamps can collide) and
      validate/escape IDs everywhere.

### 3. Service editor / Pelican parity

- [ ] "Copy settings from" dropdowns only store the selected key — they do not
      actually copy process or install settings. Implement inheritance.
- [ ] Script Entry uses a hardcoded `SHELLS` array. `getShells()` exists in
      `api.ts` but is unused; `/api/shells` returns a static OS-based list.
      Detect shells on the backend host and load them dynamically.
- [ ] Expose the hidden backend fields in the UI: software/platform, image,
      startup command, container port, `[resources]`, `[env]`. Right now these
      can only be edited by hand in TOML mode.
- [ ] Validate the JSON fields (`start_config`, `config_files`, `log_config`)
      in the editor and the backend; malformed JSON is accepted today.
- [ ] Replace the hand-written TOML parser in `toml.ts` with a real parser.
      It does not support the full TOML spec (dates, inline tables, dotted
      keys, multiline arrays, nested structures, many escape forms) and can
      silently drop data on a Visual ⇄ TOML round trip.
- [ ] Make the backend actually apply Pelican fields: `stop`, `start_config`,
      `config_files`, `log_config`, `install.script`, `install.container`,
      `install.entry`, `features`, `tags`, `file_denylist`.
- [ ] Execute install scripts in the install container; current "install"
      section is stored but never run.
- [ ] Use all named Docker images and startup commands: only the first is used.
      Add image/command selection at server creation.
- [ ] Apply `[env]` variables to containers (the backend does not even parse
      that table today).
- [ ] Add import from an egg URL (`update_url`), export, duplicate service,
      rename/change key, and service version history.
- [ ] Show `author` in the admin service list.
- [ ] Add "test startup command" / validate-image tooling before saving.
- [ ] Fix lint warnings: unused `ChevronDown`, unused `getShells`, unused
      `required` parameter, unused `updateNested`, and a
      `prefer-logical-operator-over-ternary` warning in the admin page.

### 4. Backend quality

- [ ] Add real tests. `cargo test` currently runs **zero** tests; add unit tests
      for parsing/validation and integration tests for every endpoint.
- [ ] Add frontend tests (component + e2e); there is no test runner configured.
- [ ] Move blocking `std::process::Command` calls off the async runtime with
      `spawn_blocking`; avoid one `podman inspect` subprocess per server per
      list request (batch or cache status).
- [ ] Reload services when files change (currently loaded once at startup), and
      write service files atomically.
- [ ] Use SQLite transactions for multi-step writes so they are atomic and
       serialized; avoid lost updates.
- [ ] Remove `unwrap()` on mutexes and handle poisoned locks and Podman failures
      gracefully; add rollback when persistence fails after container creation.
- [ ] Make bind address and port configurable; add structured logging, request
      IDs and a real health check that includes Podman availability.
- [ ] Validate and sanitize all inputs more strictly (keys, names, TOML, ports).
- [ ] Add pagination, filtering and search for services/servers.
- [ ] Add proper error taxonomy and status codes instead of string errors.

### 5. Frontend quality

- [ ] Add error boundaries and retryable API error states; today failures just
      show empty lists or inline text.
- [ ] Add loading skeletons/pending feedback to list pages.
- [ ] Add toasts for create/update/delete/action results (no notifications now).
- [ ] Audit accessibility (keyboard nav, focus management, labels, screen
      readers) and add automated a11y checks.
- [ ] Trim the unused shadcn/Base UI component library; most of `components/ui/`
      is not imported anywhere.
- [ ] Replace the stale `create-next-app` `frontend/README.md` with a real one.
- [ ] Add internationalisation, keyboard shortcuts and bulk actions.
- [x] Replace the leftover redirect page's hardcoded auth assumption with real
      session-based routing.

### 6. Tooling, CI and delivery

- [ ] Fix `.moon/tasks.yml`: in moon v2 inherited tasks belong in
      `.moon/tasks/*.yml`, so the root orchestration tasks (`ci`, `smoke`,
      `docker:build`, `release`) are effectively dead config. Wire them up or
      delete them.
- [ ] Make `moon run root:all` resilient when port 8080/3000 is already in use.
- [ ] CI: the integration job pipes to `jq` without installing it, and `pkill`
      cleanup is fragile. Add real container lifecycle tests.
- [ ] Turn Oxlint warnings into errors (`--deny-warnings`) once the existing
      warnings are fixed.
- [ ] Add Docker/Podman image build and deployment files; `docker:build` and
      `release` are echo-only stubs.
- [ ] Add versioning, a changelog, release notes and upgrade guidance.
- [ ] Add coverage reporting and CI caching validation.
- [ ] Document Windows support for real (moon tasks are cross-platform, but the
      Podman/backend workflow and shells are Unix-oriented).

### 7. Minecraft-specific features not implemented

- [ ] Console/RCON, player list, whitelist/ops management.
- [ ] Plugin/mod installation UI, version switching, Java version selection.
- [ ] EULA acceptance flow (currently forced `EULA=TRUE`).
- [ ] `server.properties` and config editor with validation.
- [ ] Crash detection, auto-restart, graceful stop handling using the `stop`
      command from the egg.
- [ ] Disk usage/quota reporting, log rotation and downloadable logs.
- [ ] Multi-node support, clustering, remote agents, and resource scheduling.

---

## Contributing

- Keep changes scoped to the panel's stated constraints above; do not add
  websockets, SFTP, plugins or generic app-hosting features unless explicitly
  requested. Panel authentication is in scope and required for all access.
- Run `moon run :check` and `moon run :build` before committing.
- Use moon tasks for routine commands, Oxlint/Oxfmt for the frontend, and
  Clippy/rustfmt for the backend.
- See [`AGENTS.md`](AGENTS.md) for the full contributor rules.
