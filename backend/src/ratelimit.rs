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

    /// Returns a 429-style error once `limit` attempts occur inside `window`,
    /// without counting this call. Pair it with [`record`](Self::record) so
    /// only failures consume the budget — a successful login should never
    /// lock someone out.
    pub fn peek(&self, key: &str) -> Result<(), ApiError> {
        let now = Instant::now();
        let mut hits = self.lock();
        if let Some((started, count)) = hits.get_mut(key) {
            if now.duration_since(*started) >= self.window {
                *started = now;
                *count = 0;
            } else if *count >= self.limit {
                return Err(too_many());
            }
        }
        Ok(())
    }

    /// Count one attempt against `key`.
    pub fn record(&self, key: &str) {
        let now = Instant::now();
        let mut hits = self.lock();
        let entry = hits.entry(key.to_string()).or_insert((now, 0));
        if now.duration_since(entry.0) >= self.window {
            *entry = (now, 0);
        }
        entry.1 += 1;
        if hits.len() > 10_000 {
            hits.retain(|_, (started, _)| now.duration_since(*started) < self.window);
        }
    }

    /// Check the limit and count this call, for endpoints where every request
    /// is an attempt (registration, uploads).
    pub fn check(&self, key: &str) -> Result<(), ApiError> {
        self.peek(key)?;
        self.record(key);
        Ok(())
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, HashMap<String, (Instant, u32)>> {
        self.hits
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

fn too_many() -> ApiError {
    ApiError::new(
        StatusCode::TOO_MANY_REQUESTS,
        "Too many attempts. Try again in a few minutes.",
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn successful_checks_do_not_consume_the_budget() {
        let limiter = RateLimiter::new(2, Duration::from_secs(60));
        for _ in 0..10 {
            limiter.peek("login:demo").unwrap();
        }
        limiter.record("login:demo");
        limiter.record("login:demo");
        assert!(limiter.peek("login:demo").is_err());
    }

    #[test]
    fn check_counts_every_call() {
        let limiter = RateLimiter::new(2, Duration::from_secs(60));
        limiter.check("register").unwrap();
        limiter.check("register").unwrap();
        assert!(limiter.check("register").is_err());
    }

    #[test]
    fn keys_are_independent() {
        let limiter = RateLimiter::new(1, Duration::from_secs(60));
        limiter.check("a").unwrap();
        limiter.check("b").unwrap();
        assert!(limiter.check("a").is_err());
        assert!(limiter.check("b").is_err());
    }
}
