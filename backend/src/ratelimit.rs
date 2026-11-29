//! Small in-memory rate limiter for authentication endpoints.
//!
//! Requests reach the API through the Next.js rewrite, so every client appears
//! to come from the same address. Login attempts are therefore keyed by the
//! submitted email and registration by a shared bucket; both are enough to
//! stop ordinary brute-force and signup floods without extra infrastructure.

use std::{
    collections::HashMap,
    sync::Mutex,
    time::{Duration, Instant},
};

use axum::http::StatusCode;

use crate::auth::ApiError;

#[derive(Debug)]
pub struct RateLimiter {
    hits: Mutex<HashMap<String, (Instant, u32)>>,
    limit: u32,
    window: Duration,
}

impl RateLimiter {
    pub fn new(limit: u32, window: Duration) -> Self {
        Self {
            hits: Mutex::default(),
            limit,
            window,
        }
    }

    /// Returns a 429-style error once `limit` attempts occur inside `window`.
    pub fn check(&self, key: &str) -> Result<(), ApiError> {
        let now = Instant::now();
        let mut hits = self
            .hits
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());

        let entry = hits.entry(key.to_string()).or_insert((now, 0));
        if now.duration_since(entry.0) >= self.window {
            *entry = (now, 0);
        }
        entry.1 += 1;
        let count = entry.1;
        if hits.len() > 10_000 {
            hits.retain(|_, (started, _)| now.duration_since(*started) < self.window);
        }
        drop(hits);

        if count > self.limit {
            Err(ApiError::new(
                StatusCode::TOO_MANY_REQUESTS,
                "Too many attempts. Try again in a few minutes.",
            ))
        } else {
            Ok(())
        }
    }
}
