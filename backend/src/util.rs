//! Small helpers shared by the API: the clock, opaque tokens and cookie
//! security. Keeping them in one place avoids the copies that had drifted
//! between `auth`, `admin` and `invites`.

use axum::http::Uri;
use sha2::{Digest, Sha256};
use std::time::{SystemTime, UNIX_EPOCH};

/// Seconds since the Unix epoch.
pub fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs() as i64
}

/// 32 random bytes as 64 lowercase hex characters. `rand`'s thread RNG is a
/// CSPRNG seeded from the operating system, which is appropriate for session
/// and invite tokens.
pub fn random_token() -> String {
    let mut bytes = [0u8; 32];
    rand::fill(&mut bytes);
    hex::encode(bytes)
}

/// SHA-256 of a token, hex encoded. Only the hash is stored, so a database
/// leak cannot be replayed as a live session.
pub fn hash_token(token: &str) -> String {
    hex::encode(Sha256::digest(token.as_bytes()))
}

/// Explicit overrides let deployments behind a TLS terminator mark cookies
/// Secure even when the API itself only sees plain HTTP.
pub fn secure_cookie(uri: &Uri) -> bool {
    match std::env::var("COOKIE_SECURE") {
        Ok(value) => matches!(
            value.trim().to_ascii_lowercase().as_str(),
            "1" | "true" | "yes"
        ),
        Err(_) => uri.scheme() == Some(&axum::http::uri::Scheme::HTTPS),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tokens_are_unique_hex() {
        let first = random_token();
        let second = random_token();
        assert_eq!(first.len(), 64);
        assert!(first.chars().all(|ch| ch.is_ascii_hexdigit()));
        assert_ne!(first, second);
    }

    #[test]
    fn token_hashes_are_stable() {
        assert_eq!(hash_token("abc"), hash_token("abc"));
        assert_eq!(hash_token("abc").len(), 64);
        assert_ne!(hash_token("abc"), hash_token("abd"));
    }
}
