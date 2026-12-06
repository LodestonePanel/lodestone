<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

<!-- BEGIN:library-agent-rules -->

## This is NOT the Tailwind you know

This version has breaking changes — conventions and file structure may all differ from your training data.

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `frontend/node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

<!-- END:library-agent-rules -->

<!-- BEGIN:project-overview -->

## Project overview

A Minecraft-only server panel. `frontend/` is a Next.js 16 app; `backend/` is a
small Rust/Axum API that drives Podman directly. There is no auth, no database,
and no websocket layer — keep it that way unless asked.

Moonrepo v2 manages tasks across both projects. Run `moon projects` to list
projects, `moon run :check` for all checks, and `moon run :build` for production
builds. `moon run root:all` launches both dev servers (frontend on port 3000,
backend on port 8080). CI runs on PRs to `main` via `.github/workflows/ci.yml`.

<!-- END:project-overview -->

<!-- BEGIN:do -->

## Do

- Keep the dashboard empty by default; servers come from the API, never from
  sample data.
- Keep the **Create server** button in the top-right of `/dashboard` and the
  **New service** button and service list on `/admin`.
- Use dedicated pages for creating/editing services: `/admin/services/new` and
  `/admin/services/<key>`, backed by `components/service-editor.tsx`.
- Load Monaco through `next/dynamic` with `ssr: false`, from a client-only
  component (`frontend/src/components/toml-editor.tsx`).
- Keep the Visual and TOML editors in sync whenever a service field is added or
  changed (`frontend/src/lib/toml.ts`).
- Style links that look like buttons with
  `nativeButton={false} render={<Link href="..." />}`.
- Use locally owned shadcn/Base UI components from
  `frontend/src/components/ui/` and lucide-react icons.
- Keep dark mode forced via `<html class="dark">` and `color-scheme: dark`.
- Read API configuration from `NEXT_PUBLIC_API_URL` (default
  `http://localhost:8080`).
- Use moon tasks for all routine commands (`moon run frontend:check`,
  `moon run backend:verify`, etc.).
- Use Oxlint for frontend linting (`.oxlintrc.json`) and Oxfmt for formatting (`.oxfmtrc.json`).
- Use Clippy (`-D warnings`) and rustfmt for Rust code quality.
- Clean up smoke-test containers and temporary services so the panel returns to
  the three stock services (paper, vanilla, velocity) and an empty server list.

<!-- END:do -->

<!-- BEGIN:dont -->

## Do not

- Do not add example servers or hardcode server data in the frontend.
- Do not use native components. Prefer their shadcn/ui equivalent over them.
- Do not add any features unless explicitly asked.
- Do not reintroduce Radix UI or copy Radix-era props into `components/ui/`.
- Do not use `@hugeicons/*`; lucide-react is the icon library.
- Do not statically import Monaco or `lib/monaco.ts` from a page or another
  component — Monaco touches `window` during module evaluation.
- Do not add a theme library or theme toggle, and do not make the app light.
- Do not add a `tailwind.config.*`; Tailwind 4 tokens live in `globals.css`.
- Do not rely on a Tailwind utility without confirming it is emitted, and do not
  use semantic tokens that are not defined in `globals.css`.
- Do not hardcode the backend URL in components or fetch from a page's server
  render path; the API is called from client components.
- Do not use ESLint — Oxlint is the linter.
- Do not commit `node_modules/`, `.next/`, `backend/target/`, or
  `backend/data/servers.json`.
- Do not expose the backend publicly — it has no authentication.
- Do not delete a service that a server still uses; the backend blocks it.

<!-- END:dont -->

<!-- BEGIN:layout -->

## Layout

- `frontend/src/app/dashboard/page.tsx` — server list and **Create server** modal.
- `frontend/src/app/admin/page.tsx` — service list with edit/delete actions,
  **New service** button links to `/admin/services/new`.
- `frontend/src/app/admin/services/new/page.tsx` — create service page.
- `frontend/src/app/admin/services/[key]/page.tsx` — edit service page.
- `frontend/src/components/service-editor.tsx` — shared create/edit page
  component with Visual editor / TOML editor tabs at the top; the Visual editor
  contains a General / Process Management / Install Script sidebar on large
  screens and the same tabs laid out horizontally below the Visual/TOML tabs on
  smaller screens (client-only, uses `next/dynamic` for Monaco).
- `frontend/src/components/create-server-dialog.tsx` — picks a service, then
  names the server.
- `frontend/src/components/toml-editor.tsx` — Monaco editor (TOML + shell), client-only.
- `frontend/src/lib/toml.ts` — TOML <-> visual form conversion (Pelican Egg schema).
- `frontend/src/lib/api.ts` — typed API client.
- `backend/src/main.rs` — API handlers, service parsing, and `podman` calls.
- `backend/services/*.toml` — stock services; the file stem is the service key.
- `.moon/workspace.yml` — moonrepo workspace config (projects, VCS, pipeline).
- `moon.yml` — root-level project config (`moon run root:all` starts both dev servers).
- `frontend/moon.yml` / `backend/moon.yml` — per-project moon tasks.
- `.github/workflows/ci.yml` — GitHub Actions Code Quality CI on PRs.

<!-- END:layout -->

<!-- BEGIN:toolchain -->

## Toolchain

Versions are pinned in `frontend/package.json`: Next.js 16.5.0, React 19.3.1,
Tailwind CSS 4.3.3 (`@tailwindcss/turbopack`), shadcn/ui 4.24.1 on Base UI
(`@base-ui/react` 1.9.0), Monaco 0.58.0 / `@monaco-editor/react` 4.7.0.
Linting uses Oxlint 1.96.0, formatting uses Oxfmt 0.81.0.

- Tailwind 4 is CSS-first: tokens and variants live in
  `frontend/src/app/globals.css` (`@theme inline`, `@custom-variant`).
- shadcn components in `frontend/src/components/ui/` are locally owned Base UI
  wrappers.

<!-- END:toolchain -->

<!-- BEGIN:backend-contract -->

## Backend contract

Run with `cd backend && cargo run` (or `moon run backend:run`); it listens on
`http://localhost:8080`.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/health` | liveness |
| GET | `/api/shells` | list available shells on the backend host |
| GET/POST | `/api/services` | list (with TOML source) / create `{ key, source }` |
| PUT/DELETE | `/api/services/{key}` | update / remove a service |
| GET/POST | `/api/servers` | list with live Podman status / create `{ name, serviceKey }` |
| POST | `/api/servers/{id}/{start,stop,restart,delete}` | control a container |

A service TOML has the full Pelican Egg schema:
- **General**: `name`, `author`, `description`, `update_url`, `force_outgoing_ip`, `file_denylist`, `features`, `tags`, `docker_images[]`, `startup_commands[]`
- **Process Management**: `copy_from`, `stop`, `start_config`, `config_files`, `log_config`
- **Install Script**: `copy_from`, `container`, `entry`, `script`
- **Backend settings** (not shown in editor): `software`, `image`, `startup_command`, `container_port`, `[resources]`, `[env]`

`software` set means a Minecraft platform on the itzg image (backend
sets `EULA`, `TYPE`, `MEMORY`); `software` empty means run `image` directly.
`startup_command` is run with `sh -c`. Container names are `lodestone-<id>`.
Server records are persisted in `backend/data/servers.json` (gitignored).

<!-- END:backend-contract -->

<!-- BEGIN:validation -->

## Validation

```bash
moon run :check    # all checks: tsc, Oxlint, Oxfmt, Clippy, rustfmt, cargo check
moon run :build    # production builds for both projects
moon run root:all  # start frontend + backend dev servers
```

Or run directly:
```bash
cd frontend && pnpm exec tsc --noEmit && pnpm exec oxlint && pnpm exec oxfmt --check && pnpm build
cd ../backend && cargo fmt -- --check && cargo clippy -- -D warnings && cargo build
```

Podman must be available to the backend user. Remove any smoke-test containers
and temporary services after testing.

<!-- END:validation -->