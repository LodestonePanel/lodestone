# Granite backend

A small [axum](https://github.com/tokio-rs/axum) API written in Rust, backed by SQLite via [sqlx](https://github.com/launchbadge/sqlx).

## Run

```bash
cargo run
```

The server listens on `http://localhost:3001` by default. Set `PORT` to override it. On startup it creates `data/granite.db` (override with `DATABASE_URL`) and applies the bundled migrations in `migrations/` automatically.

## Authentication

Sessions are opaque random tokens stored hashed in SQLite and sent in an `httpOnly`, `SameSite=Lax` cookie named `granite_session` (7-day lifetime). Passwords are hashed with Argon2id.

| Method | Path                  | Body                                        | Response                                  |
| ------ | --------------------- | ------------------------------------------- | ----------------------------------------- |
| `POST` | `/v1/auth/register`   | `{ "email", "username", "password" }`       | `200` user + session cookie               |
| `POST` | `/v1/auth/login`      | `{ "email", "password" }`                   | `200` user + session cookie               |
| `POST` | `/v1/auth/logout`     | —                                           | `204`, deletes session and clears cookie  |
| `GET`  | `/v1/auth/me`         | — (session cookie)                          | `200` user, or `401`                      |
| `GET`  | `/v1/health`          | —                                           | `{"status":"ok"}`                         |

Errors are JSON: `{ "error": "message" }`. Passwords must be at least 8 characters; usernames are 3-32 letters, numbers, or underscores.
