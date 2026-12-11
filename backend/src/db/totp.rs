use sqlx::{Row, SqlitePool};
use totp_rs::{Algorithm, Builder, Secret};

use crate::identity;

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TotpSetup {
    pub secret: String,
    pub uri: String,
    pub qr_code_base64: String,
}

#[derive(Debug, Clone, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TotpVerifyPayload {
    pub code: String,
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TotpStatus {
    pub enabled: bool,
}

pub struct TotpStore {
    pool: SqlitePool,
}

impl TotpStore {
    pub fn new(pool: SqlitePool) -> Self {
        Self { pool }
    }

    pub async fn get_status(&self, username: &str) -> Result<TotpStatus, String> {
        let row = sqlx::query("SELECT totp_secret, totp_enabled FROM users WHERE LOWER(username) = LOWER(?)")
            .bind(username)
            .fetch_optional(&self.pool)
            .await
            .map_err(|e| e.to_string())?;

        let enabled = row
            .as_ref()
            .and_then(|r| r.get::<Option<String>, _>("totp_secret"))
            .map(|s| !s.is_empty())
            .unwrap_or(false);

        Ok(TotpStatus { enabled })
    }

    pub async fn setup(&self, username: &str) -> Result<TotpSetup, String> {
        // Generate a new secret using totp-rs
        let secret_bytes: [u8; 20] = identity::random_bytes_20()?;
        let secret = Secret::new_stack(secret_bytes);

        // Build TOTP with otpauth support for URI and QR
        let totp = Builder::new()
            .with_algorithm(Algorithm::SHA1)
            .with_digits(6)
            .with_step_duration(30)
            .with_skew(1)
            .with_secret(secret)
            .with_account_name(username.to_string())
            .with_issuer(Some("Lodestone"))
            .build()
            .map_err(|e| e.to_string())?;

        let secret_b32 = totp.secret().to_base32();
        let uri = totp.to_url().map_err(|e| e.to_string())?;
        let qr_code_base64 = totp.to_qr_base64().map_err(|e| e.to_string())?;

        Ok(TotpSetup {
            secret: secret_b32,
            uri,
            qr_code_base64,
        })
    }

    pub async fn enable(&self, username: &str, secret: &str) -> Result<(), String> {
        sqlx::query("UPDATE users SET totp_secret = ?, totp_enabled = 1 WHERE LOWER(username) = LOWER(?)")
            .bind(secret)
            .bind(username)
            .execute(&self.pool)
            .await
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub async fn disable(&self, username: &str) -> Result<(), String> {
        sqlx::query("UPDATE users SET totp_secret = '', totp_enabled = 0 WHERE LOWER(username) = LOWER(?)")
            .bind(username)
            .execute(&self.pool)
            .await
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub async fn verify(&self, username: &str, code: &str) -> Result<bool, String> {
        let row = sqlx::query("SELECT totp_secret FROM users WHERE LOWER(username) = LOWER(?) AND totp_enabled = 1")
            .bind(username)
            .fetch_optional(&self.pool)
            .await
            .map_err(|e| e.to_string())?;

        let Some(row) = row else { return Ok(false) };
        let secret: String = row.get("totp_secret");
        if secret.is_empty() {
            return Ok(false);
        }

        let secret = Secret::try_from_base32(&secret).map_err(|e| e.to_string())?;
        let totp = Builder::new()
            .with_algorithm(Algorithm::SHA1)
            .with_digits(6)
            .with_step_duration(30)
            .with_skew(1)
            .with_secret(secret)
            .build()
            .map_err(|e| e.to_string())?;

        // check_current returns Option<u64> (the step number if valid)
        Ok(totp.check_current(code).is_some())
    }

    pub async fn get_secret(&self, username: &str) -> Result<Option<String>, String> {
        let row = sqlx::query("SELECT totp_secret FROM users WHERE LOWER(username) = LOWER(?)")
            .bind(username)
            .fetch_optional(&self.pool)
            .await
            .map_err(|e| e.to_string())?;

        Ok(row.and_then(|r| {
            let secret: Option<String> = r.get("totp_secret");
            secret.filter(|s| !s.is_empty())
        }))
    }
}