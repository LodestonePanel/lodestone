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

# Lodestone

A Minecraft-only server panel. `frontend/` is a Next.js 16 app; `backend/` is a
small Rust/Axum API that drives Podman directly. There is no auth, no database,
and no websocket layer — keep it that way unless asked.

## Layout

- `frontend/src/app/dashboard/page.tsx` — server list. Starts empty; servers come
  from the API, never sample data. Top-right **Create server** opens a modal.
- `frontend/src/app/admin/page.tsx` — service management. Lists services with
  edit/delete and owns the **New service** button.
- `frontend/src/components/create-service-dialog.tsx` — one dialog used for both
  create and edit, with Visual / TOML tabs.
- `frontend/src/components/create-server-dialog.tsx` — picks one of the services
  returned by the backend, then names the server.
- `frontend/src/components/toml-editor.tsx` — Monaco. Monaco touches `window`
  during module evaluation, so always load it through `next/dynamic` with
  `ssr: false`; never import it statically from a page or another component.
- `frontend/src/lib/toml.ts` — TOML <-> visual form conversion. Keep both editor
  modes in sync when adding a field.
- `backend/src/main.rs` — all API handlers, service parsing, and `podman`
  invocation. `backend/services/*.toml` are the stock services; the file stem is
  the service key.

## Toolchain

Versions are pinned in `frontend/package.json`: Next.js 16.5.0, React 19.3.1,
Tailwind CSS 4.3.3 (`@tailwindcss/turbopack`), shadcn/ui 4.24.1 on Base UI
(`@base-ui/react` 1.9.0), Monaco 0.58.0 / `@monaco-editor/react` 4.7.0.

- Tailwind 4 is CSS-first: tokens and variants live in
  `frontend/src/app/globals.css` (`@theme inline`, `@custom-variant`). There is
  no `tailwind.config.*`. Check that a utility is emitted before relying on it,
  and only use semantic tokens defined in `globals.css`.
- shadcn components in `frontend/src/components/ui/` are locally owned Base UI
  wrappers. Do not copy Radix-era props or add a Radix dependency. For links
  styled as buttons use `nativeButton={false} render={<Link href="..." />}`.
- Icons are lucide-react, never `@hugeicons/*`.
- Dark mode is forced: `<html class="dark">` in `frontend/src/app/layout.tsx`
  plus `color-scheme: dark` in `globals.css`. Do not add a theme library or a
  theme toggle. Any new editor theme should be dark.

## Backend contract

Run with `cd backend && cargo run`; it listens on `http://localhost:8080`.
The frontend reads `NEXT_PUBLIC_API_URL` (default `http://localhost:8080`).

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/health` | liveness |
| GET/POST | `/api/services` | list (with TOML source) / create `{ key, source }` |
| PUT/DELETE | `/api/services/{key}` | update / remove a service |
| GET/POST | `/api/servers` | list with live Podman status / create `{ name, serviceKey }` |
| POST | `/api/servers/{id}/{start,stop,restart,delete}` | control a container |

A service TOML has `name`, `description`, `image`, `software`,
`startup_command`, `container_port`, `[resources] memory_mb/cpu_cores`, and
`[env]`. `software` set means a Minecraft platform on the itzg image (backend
sets `EULA`, `TYPE`, `MEMORY`); `software` empty means run `image` directly.
`startup_command` is run with `sh -c`. Container names are `lodestone-<id>`.
Server records are persisted in `backend/data/servers.json` (gitignored).

## Before finishing changes

```bash
cd frontend && pnpm exec tsc --noEmit && pnpm build
cd ../backend && cargo build
```

Podman must be available to the backend user. When smoke-testing containers,
always remove them and any temporary services afterwards so the panel returns
to its empty state with only the three stock services (paper, vanilla, velocity).
