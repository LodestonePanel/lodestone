# Granite backend

A small [axum](https://github.com/tokio-rs/axum) API written in Rust.

## Run

```bash
cargo run
```

The server listens on `http://localhost:3001` by default. Set `PORT` to override it.

## Endpoints

| Method | Path            | Response                              |
| ------ | --------------- | ------------------------------------- |
| `GET`  | `/`             | `text/plain` welcome message          |
| `GET`  | `/health`       | `{"status":"ok"}`                     |
| `GET`  | `/api/message`  | `{"message":"Hello from the Rust backend."}` |
