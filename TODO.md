# TODO / future ideas

A wishlist of possible next steps, grouped by area. These are ideas, not commitments — pick whatever is useful. Notes reflect the state of the code as of this writing.

## Quick wins

- [ ] **Delete / archive a server.** There is no `DELETE /v1/servers/{id}`. Add a guarded delete (owner/creator only, confirmation dialog, stop + remove container and named volume) or a soft-delete/archive flag so worlds are not lost by accident.
- [ ] **Search, filter, and sort the server list.** `/dashboard` currently renders the full list in one long `<ul>`; add text search plus status/software/owner filters and a sensible sort order (and pagination if lists grow).
- [ ] **Account deletion and avatar upload.** `/settings` already covers display name, username, email and password; add a destructive "delete account" flow (with cascading servers/sessions) and a profile picture.
- [ ] **Session management.** List active sessions and revoke individual ones or "sign out everywhere"; make the 7-day lifetime configurable.
- [ ] **Password reset.** Requires an email delivery path and reset tokens with expiry.
- [ ] **CI workflow.** Add GitHub Actions running `moon run root:check` on pushes/PRs, plus a format check (`cargo fmt --check`, `biome check`). Nothing under `.github/` exists yet.
- [ ] **Dark mode.** The UI has `dark:` tokens on shadcn components but the toaster is hard-coded to `theme="light"`; wire up a theme toggle and persist the choice.
- [ ] **Improve empty/error states.** Surface API failures in the dashboard instead of silently falling back to empty arrays in `apiGet` callers.

## Servers and runtime

- [ ] **Per-server configuration.** Version pinning (the image is always `latest` today), memory/JVM flags per server, and a structured `server.properties` editor with validation instead of raw text editing.
- [ ] **Backups.** Scheduled snapshots of the `<container>-data` volume, manual "backup now", retention policy, restore with a preview/confirm step, and download of backups.
- [ ] **Clone / duplicate a server.** Copy the world and config into a new container on a different port.
- [ ] **Boot and restart policies.** Auto-start servers when the API restarts (only interrupted provisioning is recovered today), "start on boot", idle auto-stop, and crash-restart limits.
- [ ] **Quotas and limits.** Max servers per user, memory/disk budgets, and per-user port ranges instead of a single global `MC_PORT_BASE`.
- [ ] **Resource metrics.** CPU, memory, disk, and uptime per server; small charts on the detail page and alerts on thresholds or crashes.
- [ ] **Activity log.** Record who started/stopped a server, changed files, or sent console commands; expose it in the UI.
- [ ] **Console improvements.** Persist command history across reloads, searchable/filterable logs, downloadable log files, timestamps, and multi-user awareness (commands are already serialized per container).
- [ ] **Mod and plugin management.** For Fabric/Forge servers: upload/enable/disable mods, pick loader versions, and show installed mods.
- [ ] **Player management.** Whitelist, operators, and bans through a UI that wraps console commands.

## Access control and security

- [x] **Remove sub-users and change roles.** Sub-users can now be edited and removed from the page, with confirmation for removal.
- [x] **Finer-grained permissions.** Fixed roles were replaced by six permissions grouped under Power, Console and Files.
- [ ] **Optional email verification.** When an email provider is configured, require new accounts to confirm their address before full access (expiring token, resend, `email_verified` flag); when none is configured, signup stays open and unverified. No admin role needed.
- [ ] **Share links / invites.** Invite by email or expiring token link rather than by exact username.
- [ ] **Rate limiting and lockout.** Throttle `/v1/auth/login` and `/v1/auth/register`, and consider CAPTCHA or account lockout after repeated failures.
- [ ] **Re-check authorization on every WebSocket message.** The console handshake is authorized once; revalidate the session when it expires and reject commands from revoked users.
- [ ] **Audit sensitive actions.** Log file edits/deletes, power actions, and ownership changes with actor, target, and timestamp.
- [ ] **CSRF review.** Cookies are `SameSite=Lax`, which covers the current same-origin setup; revisit if the frontend is ever served cross-origin or cookie settings are relaxed.
- [ ] **Dependency and secret scanning.** Dependabot/Renovate plus `cargo audit` and `pnpm audit` in CI.

## Files and uploads

- [ ] **Multi-select actions.** Select several files/folders for download, move, or delete; zip downloads of multiple selections.
- [ ] **Archive extraction server-side.** Upload a `.zip` / `.tar.gz` of mods or a world and extract it inside the container.
- [ ] **Large upload UX.** Chunked/resumable uploads, progress bars, and cancellation (current limit is 512 MiB, streamed to a temp file).
- [ ] **File search and diff.** Search by name across the tree and preview changes before saving an edit.
- [ ] **Permissions/ownership display.** Show mode and `UID:GID` in listings and allow changing them where safe.

## Testing and quality

- [ ] **Backend integration tests.** Spin up a temporary SQLite DB and a fake container runtime (the CLI binary is already configurable via `CONTAINER_RUNTIME`) to test auth, authorization, provisioning, and file endpoints end to end.
- [ ] **Frontend E2E tests.** Playwright flows for register → create server → console command → file edit → logout, including the anonymous `/dashboard` redirect.
- [ ] **Accessibility pass.** Keyboard navigation and focus management in the dialogs, dropdowns, file manager, and console; verify with axe.
- [ ] **Load/stress test the console WebSocket** with many lines per second and many connected clients; tune the 1000-line client cap and 500-line replay.

## Deployment and operations

- [ ] **Production guide.** `cargo build --release`, `pnpm build` + `next start`, a sample reverse proxy (nginx/Caddy) with WebSocket support and a read timeout above the console/proxy timeout, and TLS.
- [ ] **Containerize the panel.** Dockerfiles/compose for the API and frontend so the whole stack can be deployed with one command; document running rootless Podman alongside it.
- [ ] **Health checks with dependencies.** Extend `/v1/health` to report DB connectivity and container-runtime availability, and use it in compose/k8s probes.
- [ ] **Structured logging and request IDs.** Replace `println!` with tracing spans; log auth failures and container CLI errors with a correlation ID.
- [ ] **Database backup/restore tooling.** A documented `sqlite3 .backup` routine and a restore drill, especially before running migrations.
- [ ] **Internationalization.** Extract UI strings and add a locale switcher.
