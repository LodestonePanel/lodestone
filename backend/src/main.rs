use axum::{Json, Router, routing::get};
use serde::Serialize;

const DEFAULT_PORT: u16 = 3001;

#[derive(Serialize)]
struct HealthResponse {
    status: &'static str,
}

#[derive(Serialize)]
struct MessageResponse {
    message: &'static str,
}

#[tokio::main]
async fn main() {
    let app = Router::new()
        .route("/", get(root))
        .route("/health", get(health))
        .route("/api/message", get(message));

    let port = std::env::var("PORT")
        .ok()
        .and_then(|value| value.parse::<u16>().ok())
        .unwrap_or(DEFAULT_PORT);

    let listener = tokio::net::TcpListener::bind(("0.0.0.0", port))
        .await
        .expect("failed to bind listener");

    println!("Granite API listening on http://{}", listener.local_addr().unwrap());

    axum::serve(listener, app).await.expect("server failed");
}

async fn root() -> &'static str {
    "Granite API is running."
}

async fn health() -> Json<HealthResponse> {
    Json(HealthResponse { status: "ok" })
}

async fn message() -> Json<MessageResponse> {
    Json(MessageResponse {
        message: "Hello from the Rust backend.",
    })
}
