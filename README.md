# Granite

A [moonrepo](https://moonrepo.dev/) monorepo with two independently configured projects:

| Project                            | Stack                                                                                  |
| ---------------------------------- | -------------------------------------------------------------------------------------- |
| [`backend/`](./backend)            | Rust API built with [axum](https://github.com/tokio-rs/axum)                           |
| [`frontend/`](./frontend)          | Next.js 16 App Router (`src/`, TypeScript, Tailwind CSS, Biome, React Compiler, Cache Components, `@/*` alias) |

The projects are registered in [`.moon/workspace.yml`](./.moon/workspace.yml); toolchains and tasks are configured in [`.moon/toolchains.yml`](./.moon/toolchains.yml) and each project's `moon.yml`. The `frontend:dev` task waits on `backend:dev`, so one target starts the whole stack.

## Requirements

- [`moon`](https://moonrepo.dev/docs/install) on your `PATH`
- Rust (`cargo`) and Node.js with npm — versions are read from your `PATH`, moon does not download toolchains

## Getting started

Install moon if needed:

```bash
curl -fsSL https://moonrepo.dev/install/moon.sh | bash
source "$HOME/.moon/bin/env"
```

Run both servers (frontend at `http://localhost:3000`, API at `http://localhost:3001`):

```bash
moon run frontend:dev
```

Or run a single project:

```bash
moon run backend:dev
moon run frontend:dev
```

## Common tasks

```bash
moon run :build              # build both projects
moon run :lint               # clippy + Biome
moon run :check              # type-check both projects
moon run backend:test
moon run frontend:typecheck
moon query projects          # inspect the project graph
```

Individual targets are `backend:{dev,build,check,test,format,lint}` and `frontend:{dev,build,lint,format,typecheck}`.

## API endpoints

| Method | Path           | Response                                            |
| ------ | -------------- | --------------------------------------------------- |
| `GET`  | `/`            | `Granite API is running.`                           |
| `GET`  | `/health`      | `{"status":"ok"}`                                   |
| `GET`  | `/api/message` | `{"message":"Hello from the Rust backend."}`        |
