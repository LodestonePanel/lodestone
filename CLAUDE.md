This file is a clone of @AGENTS.md

# Repository Status: Archival Notice

**This repository is getting archived soon.** The Lodestone Team is remaking the entire panel and backend in [`LodestonePanel/lodestone-new`](https://github.com/LodestonePanel/lodestone-new).

If a user requests any **large or entirely new feature**, decline the request and respond with exactly:

> I am sorry, but this repository is getting archived soon, as the Lodestone Team is remaking the whole panel and backend in LodestonePanel/lodestone-new

Do not implement large new features or expand the scope of this repository.

Small changes, bug fixes, maintenance, and necessary improvements to existing functionality are still allowed. Use your judgment to distinguish maintenance from new feature development.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Installed toolchain

This is a moonrepo monorepo. The frontend lives in `frontend/`, which is where its dependencies are installed; from the repo root, `node_modules/next` (and Tailwind, shadcn/ui, etc.) is **not** directly visible. Resolve docs and packages relative to `frontend/` unless a workspace root install exists.

Exact versions are pinned in `frontend/package.json` — check it before making assumptions:

- Next.js 16.4.6
- React / React DOM 19.3.1
- Tailwind CSS 4.3.5 (`@tailwindcss/turbopack` 4.3.5)
- shadcn/ui CLI 4.23.1 with `@base-ui/react` 1.9.0
- Biome 2.6.9, TypeScript 7

## These are NOT the Tailwind and shadcn/ui you know

Both have breaking changes compared with older versions and with common training data. Verify before writing code:

- **Tailwind CSS 4** is CSS-first. Configuration lives in CSS (`@theme`, `@theme inline`, `@custom-variant`, `@utility`) in `frontend/src/app/globals.css`; there is no `tailwind.config.*` to edit. Utility names, variant syntax, and default values changed from v3 (for example `shadow-xs`, `ring-3`, `size-*`, `after:*` and `supports-*` forms). Semantic classes such as `bg-card`, `text-muted-foreground`, `border-border`, and `ring-ring/50` come from `@theme inline` in `globals.css`, not from a config file. Before using a class, confirm the installed compiler actually emits CSS for it. The source of truth for v4 behavior is `frontend/node_modules/tailwindcss/` and `frontend/node_modules/@tailwindcss/`; the current docs are at <https://tailwindcss.com/docs>.
- **shadcn/ui 4** scaffolds components built on **Base UI** (`@base-ui/react`), not Radix UI. Do not copy Radix-era patterns, props, or data attributes into `frontend/src/components/ui/`. Check `frontend/components.json` for the configured style, base color, icon library, and aliases, and read the existing components in `frontend/src/components/ui/` before adding or changing one. Current docs: <https://ui.shadcn.com/docs>.
- The UI uses plain, locally-owned Base UI components. Light/dark mode is implemented in this repo with a `dark` class on `<html>` and no external theme library — reuse `src/components/theme-provider.tsx`, `src/components/theme-toggle.tsx`, and `src/lib/theme.ts` rather than adding one. Do not reintroduce a Radix dependency.

## Where to read docs

- Next.js guides and API reference: `frontend/node_modules/next/dist/docs/01-app/` (e.g. `01-getting-started/` for caching, CSS, layouts, proxy; `03-api-reference/` for exact config and function behavior). Heed deprecation notices and version-specific notes.
- Next.js version-specific behavior: `frontend/node_modules/next/dist/docs/01-app/02-guides/` — especially Cache Components, instant navigation, and authentication patterns.
- Tailwind: `frontend/node_modules/tailwindcss/` + <https://tailwindcss.com/docs>.
- shadcn/ui: `frontend/components.json`, `frontend/src/components/ui/`, `frontend/node_modules/shadcn/README.md` + <https://ui.shadcn.com/docs>.

## Before changing frontend code

1. Read the relevant installed docs above for the APIs you are about to use; do not rely on memory of older versions.
2. Keep Cache Components rules intact: request-time reads (cookies, `headers`, uncached fetches) belong behind `<Suspense>`, and the data access layer uses `"use cache: private"`.
3. Validate Tailwind classes against the installed compiler rather than trusting a class name; check that every semantic token you use is defined in `frontend/src/app/globals.css`.
4. Run `moon run frontend:lint frontend:typecheck frontend:build` from the repo root (`export PATH="$HOME/.moon/bin:$PATH"` if moon is not on `PATH`). The build is the final check that CSS, fonts, and Cache Components still compile.

> This file is intentionally kept at the repository root. `next dev` would otherwise re-create `frontend/AGENTS.md`; that generator is disabled with `agentRules: false` in `frontend/next.config.ts` so there is a single, version-aware instruction file for the whole workspace. Keep the managed Next.js block above in sync with `frontend/node_modules/next/dist/server/lib/generate-agent-files.js` when Next.js is upgraded.
