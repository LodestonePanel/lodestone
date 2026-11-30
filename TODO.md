# TODO / future ideas

A wishlist of possible next steps, grouped by area. These are ideas, not commitments — pick whatever is useful. Notes reflect the state of the code as of this writing.

## Production readiness & Pterodactyl parity

The largest gaps between Lodestone and a production-ready, Pterodactyl-style panel. This builds on the current single-node Rust API + Podman runtime, the new `user`/`admin` roles, and the `/admin` dashboard.

### Roles and administration

- [ ] **Role management UI.** `users.role` and the `/admin` users tab exist, but there is no way to promote/demote accounts. Add guarded `PATCH /v0/admin/users/{id}/role` and delete-user endpoints with invariants: never demote or delete the last admin, never edit your own role, and revoke that user's sessions on demotion.
- [ ] **Fill out the admin dashboard.** The Users and Servers tabs are a start; add tabs for Settings (registration open/closed, maintenance mode, `ALLOWED_IMAGE_PREFIXES`, port base), Activity/Audit log, and runtime health (DB, Podman, S3).
- [ ] **Admin-created servers on behalf of users.** `POST /v0/servers` is admin-only now, but the owner dropdown only works when the admin can see the user. Add an explicit "create for" flow and record the actor separately from the owner in the activity log.
- [ ] **Impersonation / support view.** Let an admin open a user's server view read-only for support, with an audit entry and a visible banner.
- [ ] **Two-factor authentication (TOTP).** Add enrolment, backup codes, and enforced 2FA for admins; store secrets encrypted at rest.
- [ ] **SSO / OIDC / LDAP.** Optional external identity providers with role mapping (e.g. an IdP group maps to `admin`), plus a break-glass local admin account.

### Pterodactyl concepts

- [ ] **Nests and eggs (service templates).** The create-server dialog hardcodes Minecraft/Docker/Blank. Introduce versioned egg definitions with a Docker image, startup command, install script, and user-editable variables, stored in the DB or YAML and selectable at creation.
- [ ] **Allocations (IP:port pools).** Ports are auto-assigned from a single `MC_PORT_BASE`. Add an allocations table with IP + port ranges, assignment/unassignment, and unique-per-node enforcement.
- [ ] **Nodes and a Wings-style daemon.** The API currently shells out to Podman on one host. Define a node model and an authenticated agent so servers can live on remote machines; expose node health and server transfer between nodes.
- [ ] **Schedules / tasks.** Cron-like per-server tasks: backups, restarts, console commands, and power actions, with run history and failure notifications.
- [ ] **Per-server databases.** Provision a database and credentials alongside a service and expose them in a server tab, with rotation and deletion on server removal.
- [ ] **SFTP access.** Pterodactyl's file manager is complemented by SFTP; put a restricted SFTP gateway in front of the same container volume so users can use desktop clients.
- [ ] **Application API and API keys.** A scoped, revocable token API for automation (list/create/power servers) distinct from the browser session cookie, with per-key permissions and rate limits.
- [ ] **Startup command and egg variables editor.** Let users edit the startup command and egg variables from the panel with validation, instead of only `compose.yaml`/`server.properties`.
- [ ] **Server transfer / duplicate across nodes.** Move or clone a server (including its volume) to another node, preserving allocation, sub-users, and activity history.

### Identity, registration, and access

- [ ] **Registration controls.** An admin setting for open / closed / invite-only registration, email-domain allowlists, and a per-user server quota enforced by the API before provisioning.
- [ ] **Email verification and password reset transport.** The TODO item below needs an SMTP/HTTP mail provider, templated messages, verification tokens with expiry, and a resend flow.
- [ ] **Session and API-key inventory in `/settings`.** Combine active browser sessions and API keys on one page with revoke buttons and "sign out everywhere".
- [ ] **Re-authorize live console sockets.** The console handshake checks permissions once; re-check the session and per-server grants before each command, and close sockets whose user was demoted or removed.

### Reliability and data protection

- [ ] **Backups with retention and restore.** Scheduled and manual snapshots of the `<container>-data` volume into the existing S3 storage, with a retention policy, checksums, preview/restore confirmation, and download links.
- [ ] **Soft-delete / archive before destroy.** `DELETE /v0/servers/{id}` exists but is permanent; add an `archived` flag and a trash/restore flow so a mistaken delete cannot lose a world.
- [ ] **Migration safety and rollback.** Back up `granite.db` automatically before `sqlx::migrate!`, add a documented restore drill, and keep migrations backward-compatible during rolling upgrades.
- [ ] **Database-level invariants.** Enforce one-admin-minimum and unique allocation ports with triggers/constraints, not only handler checks, so direct DB edits cannot break the panel.
- [ ] **Health, readiness, and liveness.** Extend `/v0/health` with DB, Podman, and S3 dependency checks and expose separate readiness/liveness endpoints for compose or Kubernetes probes.

### Deployment and operations

- [ ] **Official container image and compose stack.** Publish multi-arch images for the API and frontend with a single `compose.yaml`; document running rootless Podman, the S3 service, and backups together.
- [ ] **Upgrade and versioning story.** A documented upgrade path (image tags, migration order, rollback), a `/v0/version` endpoint, and a build-time version shown in the UI.
- [ ] **Structured logging and audit trail.** Replace `println!` with tracing, add request/correlation IDs, and persist a tamper-evident audit log for every admin and sensitive action.
- [ ] **Configuration validation at startup.** Fail fast on invalid `PORT`, port base, allowed image prefixes, S3 credentials, and runtime paths, with a single documented env-var reference.
- [ ] **Load and soak testing.** Stress the console WebSocket and provisioning path with many concurrent servers/clients; document resource limits and tuning knobs before calling the panel production-ready.

## Quick wins

- [ ] **Archive a server before permanent deletion.** `DELETE /v0/servers/{id}` exists and is permanent; add a soft-delete/archive flag with a confirmation dialog so worlds are not lost by accident.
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
- [ ] **Rate limiting and lockout.** Throttle `/v0/auth/login` and `/v0/auth/register`, and consider CAPTCHA or account lockout after repeated failures.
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
- [ ] **Health checks with dependencies.** Extend `/v0/health` to report DB connectivity and container-runtime availability, and use it in compose/k8s probes.
- [ ] **Structured logging and request IDs.** Replace `println!` with tracing spans; log auth failures and container CLI errors with a correlation ID.
- [ ] **Database backup/restore tooling.** A documented `sqlite3 .backup` routine and a restore drill, especially before running migrations.
- [ ] **Internationalization.** Extract UI strings and add a locale switcher.
