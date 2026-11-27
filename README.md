# Granite

A [moonrepo](https://moonrepo.dev/) monorepo with two independently configured projects:

| Project                   | Stack                                                                                  |
| ------------------------- | -------------------------------------------------------------------------------------- |
| [`backend/`](./backend)   | Rust axum API with SQLite (sqlx), Argon2id passwords, cookie sessions                   |
| [`frontend/`](./frontend) | Next.js 16 App Router (`src/`, TypeScript, Tailwind CSS, Biome, React Compiler, Cache Components, `@/*` alias) |

The projects are registered in [`.moon/workspace.yml`](./.moon/workspace.yml); toolchains and tasks live in [`.moon/toolchains.yml`](./.moon/toolchains.yml) and each project's `moon.yml`. The `frontend:dev` task waits on `backend:dev`, so one target starts the whole stack.

## Requirements

- [`moon`](https://moonrepo.dev/docs/install) on your `PATH`
- Rust (`cargo`) and Node.js with pnpm — versions are read from your `PATH`, moon does not download toolchains
- [Podman](https://podman.io/) for running Minecraft servers (see [`backend/README.md`](./backend/README.md#minecraft-servers))

## Getting started

```bash
curl -fsSL https://moonrepo.dev/install/moon.sh | bash
source "$HOME/.moon/bin/env"
moon run root:all
```

Frontend: `http://localhost:3000` — API: `http://localhost:3001`.

Routes: `/` (landing), `/login`, `/register`, `/dashboard` (server list with a **Create Server** dialog: name, software such as Paper or Fabric, port, owner), `/dashboard/servers/[id]` (server details with Start/Restart/Stop and the live console), `/dashboard/servers/[id]/files` (file manager: browse, edit text files, upload with drag and drop, download, rename, delete). The dashboard is protected: a proxy redirects visitors without a session cookie, and the page's data access layer validates the session against `GET /v1/auth/me` before rendering any user data.

The browser reaches the API through a Next.js rewrite (`/v1/*` → `http://localhost:3001/v1/*`), so cookies stay same-origin. This includes the console WebSocket (`/v1/servers/{id}/console`) and file uploads. The rewrite's proxy timeout is raised to 10 minutes (`experimental.proxyTimeout`) because stopping a server can take up to a minute; a reverse proxy in front of the panel needs a similar read timeout. Override the backend origin with the `API_URL` environment variable. The database is created at `backend/data/granite.db` on first start; override with `DATABASE_URL`.

## Common tasks

```bash
moon run root:check          # run every check, test, and build
moon run :build              # build both projects
moon run :lint               # clippy + Biome
moon run :check              # type-check both projects
moon run backend:test
moon run frontend:typecheck
moon query projects          # inspect the project graph
```

The root project in [`moon.yml`](./moon.yml) defines two convenience tasks: `root:all` starts the full stack (both dev servers) and keeps it running until you stop it, while `root:check` runs backend lint/check/test/build and frontend lint/typecheck/build. Formatting tasks are intentionally excluded from `check` because they modify files.

Individual targets are `backend:{dev,build,check,test,format,lint}` and `frontend:{dev,build,lint,format,typecheck}`.

## API

See [`backend/README.md`](./backend/README.md) for the full `/v1/auth/*` endpoint table.
