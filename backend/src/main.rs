mod auth;
mod db;

use axum::{Json, Router, routing::get, routing::post};
use serde::Serialize;

const DEFAULT_PORT: u16 = 3001;

#[derive(Serialize)]
struct HealthResponse {
    status: &'static str,
}

#[tokio::main]
async fn main() {
    let state = db::connect().await.expect("failed to initialize database");

    let app = Router::new()
        .route("/", get(root))
        .route("/health", get(health))
        .route("/v1/health", get(health))
        .route("/v1/auth/register", post(auth::register))
        .route("/v1/auth/login", post(auth::login))
        .route("/v1/auth/logout", post(auth::logout))
        .route("/v1/auth/me", get(auth::me))
        .with_state(state);

    let port = std::env::var("PORT")
        .ok()
        .and_then(|value| value.parse::<u16>().ok())
        .unwrap_or(DEFAULT_PORT);

    let listener = tokio::net::TcpListener::bind(("0.0.0.0", port))
        .await
        .expect("failed to bind listener");

    println!(
        "Granite API listening on http://{}",
        listener.local_addr().unwrap()
    );

    axum::serve(listener, app).await.expect("server failed");
}

async fn root() -> &'static str {
    "Granite API is running. See /v1/auth/* for authentication endpoints."
}

async fn health() -> Json<HealthResponse> {
    Json(HealthResponse { status: "ok" })
}
