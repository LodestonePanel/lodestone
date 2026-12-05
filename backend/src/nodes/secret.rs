//! Encryption of node tokens at rest.
//!
//! The panel signs every request to a node with the node's token, so it needs
//! the plaintext and cannot keep only a hash. Tokens are stored encrypted with
//! XChaCha20-Poly1305 under a 32-byte panel key:
//!
//! - `NODE_SECRET_KEY` when set (64 hex characters are used as the key bytes;
//!   any other value is a passphrase whose SHA-256 is the key). This keeps
//!   database dumps from revealing node tokens.
//! - Otherwise a random key generated on first start and stored in
//!   `panel_settings` (`nodes.secret_key`), so a single-machine install needs
//!   no configuration.
//!
//! When `NODE_SECRET_KEY` is set later, tokens encrypted with the stored key
//! are re-encrypted with it on the next start and the stored key is deleted.
//!
//! Ciphertexts are `v1:` followed by hex of the 24-byte nonce and the sealed
//! token.

use chacha20poly1305::{
    XChaCha20Poly1305, XNonce,
    aead::{Aead, KeyInit},
};
use sha2::{Digest, Sha256};

use crate::db::Db;

const PREFIX: &str = "v1:";
const NONCE_LEN: usize = 24;
const SETTING: &str = "nodes.secret_key";

#[derive(Clone)]
pub struct SecretKey([u8; 32]);

impl std::fmt::Debug for SecretKey {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("SecretKey(..)")
    }
}

impl SecretKey {
    /// A key from `NODE_SECRET_KEY`'s value.
    pub fn from_config(value: &str) -> Self {
        let value = value.trim();
        if value.len() == 64
            && let Ok(bytes) = hex::decode(value)
            && let Ok(key) = <[u8; 32]>::try_from(bytes.as_slice())
        {
            return Self(key);
        }
        Self(Sha256::digest(value.as_bytes()).into())
    }

    pub fn generate() -> Self {
        Self(rand::random())
    }

    fn cipher(&self) -> XChaCha20Poly1305 {
        XChaCha20Poly1305::new(&self.0.into())
    }

    pub fn encrypt(&self, plaintext: &str) -> String {
        let nonce: [u8; NONCE_LEN] = rand::random();
        let sealed = self
            .cipher()
            .encrypt(&XNonce::from(nonce), plaintext.as_bytes())
            .expect("XChaCha20-Poly1305 encryption cannot fail for in-memory buffers");
        let mut out = Vec::with_capacity(NONCE_LEN + sealed.len());
        out.extend_from_slice(&nonce);
        out.extend_from_slice(&sealed);
        format!("{PREFIX}{}", hex::encode(out))
    }

    /// `None` when the value was not encrypted with this key (or is damaged).
    pub fn decrypt(&self, ciphertext: &str) -> Option<String> {
        let bytes = hex::decode(ciphertext.strip_prefix(PREFIX)?).ok()?;
        if bytes.len() < NONCE_LEN {
            return None;
        }
        let (nonce, sealed) = bytes.split_at(NONCE_LEN);
        let nonce = XNonce::from(<[u8; NONCE_LEN]>::try_from(nonce).ok()?);
        let plaintext = self.cipher().decrypt(&nonce, sealed).ok()?;
        String::from_utf8(plaintext).ok()
    }
}

/// SHA-256 of a token, hex. Stored next to the encrypted token.
pub fn token_hash(token: &str) -> String {
    hex::encode(Sha256::digest(token.as_bytes()))
}

async fn stored_key(db: &Db) -> Result<Option<SecretKey>, sqlx::Error> {
    let value: Option<String> =
        sqlx::query_scalar("SELECT value FROM panel_settings WHERE key = $1")
            .bind(SETTING)
            .fetch_optional(db)
            .await?;
    Ok(value.and_then(|value| {
        let bytes = hex::decode(value.trim()).ok()?;
        Some(SecretKey(<[u8; 32]>::try_from(bytes.as_slice()).ok()?))
    }))
}

/// Load the panel key, generating and storing one on first start, and move
/// tokens over to `NODE_SECRET_KEY` when it was set since.
pub async fn load(db: &Db) -> Result<SecretKey, sqlx::Error> {
    let configured = std::env::var("NODE_SECRET_KEY")
        .ok()
        .filter(|value| !value.trim().is_empty())
        .map(|value| SecretKey::from_config(&value));
    let stored = stored_key(db).await?;

    match (configured, stored) {
        (Some(key), None) => Ok(key),
        (Some(key), Some(old)) => {
            let rows: Vec<(i64, String)> =
                sqlx::query_as("SELECT id, token_encrypted FROM nodes WHERE token_encrypted <> ''")
                    .fetch_all(db)
                    .await?;
            let mut tx = db.begin().await?;
            for (id, encrypted) in rows {
                // Already under the configured key, or unreadable with
                // either: leave it alone.
                if key.decrypt(&encrypted).is_some() {
                    continue;
                }
                if let Some(token) = old.decrypt(&encrypted) {
                    sqlx::query("UPDATE nodes SET token_encrypted = $1 WHERE id = $2")
                        .bind(key.encrypt(&token))
                        .bind(id)
                        .execute(&mut *tx)
                        .await?;
                }
            }
            sqlx::query("DELETE FROM panel_settings WHERE key = $1")
                .bind(SETTING)
                .execute(&mut *tx)
                .await?;
            tx.commit().await?;
            tracing::info!("Node tokens are now encrypted with NODE_SECRET_KEY");
            Ok(key)
        }
        (None, Some(key)) => Ok(key),
        (None, None) => {
            let key = SecretKey::generate();
            // Two panels starting at once on one database: only the first
            // insert wins, and both use the stored key.
            sqlx::query(
                "INSERT INTO panel_settings (key, value, updated_at) VALUES ($1, $2, $3)
                 ON CONFLICT (key) DO NOTHING",
            )
            .bind(SETTING)
            .bind(hex::encode(key.0))
            .bind(lodestone_protocol::auth::unix_now())
            .execute(db)
            .await?;
            Ok(stored_key(db).await?.unwrap_or(key))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trips_tokens() {
        let key = SecretKey::generate();
        let token = lodestone_protocol::auth::generate_token();
        let sealed = key.encrypt(&token);
        assert!(sealed.starts_with(PREFIX));
        assert!(!sealed.contains(&token));
        assert_eq!(key.decrypt(&sealed).as_deref(), Some(token.as_str()));
        // Fresh nonce every time.
        assert_ne!(sealed, key.encrypt(&token));
    }

    #[test]
    fn rejects_other_keys_and_tampering() {
        let key = SecretKey::generate();
        let sealed = key.encrypt("secret");
        assert_eq!(SecretKey::generate().decrypt(&sealed), None);
        let mut tampered = sealed.clone().into_bytes();
        let last = tampered.len() - 1;
        tampered[last] = if tampered[last] == b'0' { b'1' } else { b'0' };
        assert_eq!(key.decrypt(&String::from_utf8(tampered).unwrap()), None);
        assert_eq!(key.decrypt("plain"), None);
        assert_eq!(key.decrypt("v1:zz"), None);
    }

    #[test]
    fn configured_keys_accept_hex_or_passphrase() {
        let hex_key = "11".repeat(32);
        let a = SecretKey::from_config(&hex_key);
        assert_eq!(a.0, [0x11; 32]);
        let b = SecretKey::from_config("correct horse battery staple");
        let c = SecretKey::from_config("correct horse battery staple");
        assert_eq!(b.decrypt(&c.encrypt("x")).as_deref(), Some("x"));
    }
}
