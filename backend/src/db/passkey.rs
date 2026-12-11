//! WebAuthn passkey storage backed by SQLite.

use base64::Engine as _;
use serde::{Deserialize, Serialize};
use sqlx::{Row, SqlitePool};
use uuid::Uuid;

use webauthn_rs::prelude::*;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredPasskey {
    pub id: String,
    pub username: String,
    pub user_handle: String,
    pub name: String,
    pub credential: String, // JSON-serialised Passkey
    pub created_at: String,
}

/// Minimal passkey data for the discoverable (username-less) flow.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscoverablePasskey {
    pub credential_id: CredentialID,
    pub user_handle: Uuid,
    pub username: String,
    pub passkey: Passkey,
}

pub struct PasskeyStore {
    pool: SqlitePool,
}

impl PasskeyStore {
    pub fn new(pool: SqlitePool) -> Self {
        Self { pool }
    }

    pub async fn add(
        &self,
        username: &str,
        user_handle: Uuid,
        name: &str,
        passkey: &Passkey,
    ) -> Result<(), String> {
        let id = Uuid::new_v4().to_string();
        let credential_json = serde_json::to_string(passkey).map_err(|e| e.to_string())?;
        let user_handle_str = user_handle.to_string();

        sqlx::query(
            r#"
            INSERT INTO passkey_credentials (id, username, user_handle, name, credential)
            VALUES (?, ?, ?, ?, ?)
            "#,
        )
        .bind(&id)
        .bind(username)
        .bind(&user_handle_str)
        .bind(name)
        .bind(&credential_json)
        .execute(&self.pool)
        .await
        .map_err(|e| e.to_string())?;

        Ok(())
    }

    pub async fn get_by_username(&self, username: &str) -> Result<Vec<Passkey>, String> {
        let rows = sqlx::query(
            r#"
            SELECT credential FROM passkey_credentials WHERE username = ?
            "#,
        )
        .bind(username)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| e.to_string())?;

        let mut passkeys = Vec::new();
        for row in rows {
            let credential_json: String = row.get("credential");
            let passkey: Passkey =
                serde_json::from_str(&credential_json).map_err(|e| e.to_string())?;
            passkeys.push(passkey);
        }
        Ok(passkeys)
    }

    pub async fn get_by_credential_id(
        &self,
        credential_id: &[u8],
    ) -> Result<Option<DiscoverablePasskey>, String> {
        let cred_id_b64 = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(credential_id);

        let row = sqlx::query(
            r#"
            SELECT username, user_handle, credential FROM passkey_credentials WHERE credential LIKE ?
            "#,
        )
        .bind(format!("%{}%", cred_id_b64))
        .fetch_optional(&self.pool)
        .await
        .map_err(|e| e.to_string())?;

        let Some(row) = row else { return Ok(None) };

        let username: String = row.get("username");
        let user_handle_str: String = row.get("user_handle");
        let credential_json: String = row.get("credential");

        let user_handle = Uuid::parse_str(&user_handle_str).map_err(|e| e.to_string())?;
        let passkey: Passkey = serde_json::from_str(&credential_json).map_err(|e| e.to_string())?;

        // Verify this is actually the right credential
        let stored_cred_id: &[u8] = passkey.cred_id().as_ref();
        if stored_cred_id != credential_id {
            return Ok(None);
        }

        Ok(Some(DiscoverablePasskey {
            credential_id: passkey.cred_id().clone(),
            user_handle,
            username,
            passkey,
        }))
    }

    pub async fn update(&self, passkey: &Passkey) -> Result<(), String> {
        let credential_json = serde_json::to_string(passkey).map_err(|e| e.to_string())?;
        let cred_id_b64 =
            base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(passkey.cred_id().as_slice());

        sqlx::query(
            r#"
            UPDATE passkey_credentials SET credential = ? WHERE credential LIKE ?
            "#,
        )
        .bind(&credential_json)
        .bind(format!("%{}%", cred_id_b64))
        .execute(&self.pool)
        .await
        .map_err(|e| e.to_string())?;

        Ok(())
    }

    pub async fn delete(&self, username: &str, credential_id: &CredentialID) -> Result<(), String> {
        let cred_id_b64 =
            base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(credential_id.as_slice());

        sqlx::query(
            r#"
            DELETE FROM passkey_credentials WHERE username = ? AND credential LIKE ?
            "#,
        )
        .bind(username)
        .bind(format!("%{}%", cred_id_b64))
        .execute(&self.pool)
        .await
        .map_err(|e| e.to_string())?;

        Ok(())
    }

    pub async fn list(&self, username: &str) -> Result<Vec<StoredPasskey>, String> {
        let rows = sqlx::query(
            r#"
            SELECT id, username, user_handle, name, credential, created_at
            FROM passkey_credentials WHERE username = ?
            ORDER BY created_at DESC
            "#,
        )
        .bind(username)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| e.to_string())?;

        let mut passkeys = Vec::new();
        for row in rows {
            passkeys.push(StoredPasskey {
                id: row.get("id"),
                username: row.get("username"),
                user_handle: row.get("user_handle"),
                name: row.get("name"),
                credential: row.get("credential"),
                created_at: row.get("created_at"),
            });
        }
        Ok(passkeys)
    }
}
