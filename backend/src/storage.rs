//! Minimal S3 client for the local Garage server used to store avatars.
//!
//! Implements just enough AWS Signature V4 to PUT, GET and DELETE objects.
//! Garage is fully S3-compatible, so no heavyweight AWS SDK is needed.

use chrono::Utc;
use hmac::{Hmac, Mac};
use sha2::{Digest, Sha256};

#[derive(Clone)]
pub struct GarageClient {
    endpoint: String,
    host: String,
    bucket: String,
    region: String,
    key_id: String,
    key_secret: String,
    http: reqwest::Client,
}

impl GarageClient {
    /// Returns `None` when Garage has not been configured (e.g. production
    /// without object storage). Upload endpoints then report a clear error.
    pub fn from_env() -> Option<Self> {
        let endpoint = std::env::var("LODESTONE_GARAGE_ENDPOINT").ok()?;
        let bucket = std::env::var("LODESTONE_GARAGE_BUCKET").ok()?;
        let region = std::env::var("LODESTONE_GARAGE_REGION")
            .unwrap_or_else(|_| "garage".to_string());
        let key_id = std::env::var("LODESTONE_GARAGE_KEY_ID").ok()?;
        let key_secret = std::env::var("LODESTONE_GARAGE_KEY_SECRET").ok()?;

        let url = reqwest::Url::parse(&endpoint).ok()?;
        let host = match url.port() {
            Some(port) => format!("{}:{}", url.host_str()?, port),
            None => url.host_str()?.to_string(),
        };

        Some(Self {
            endpoint: endpoint.trim_end_matches('/').to_string(),
            host,
            bucket,
            region,
            key_id,
            key_secret,
            http: reqwest::Client::new(),
        })
    }

    /// Placeholder used when Garage is not configured. Every operation will
    /// fail with a clear "not configured" error rather than panicking.
    pub fn disabled() -> Self {
        Self {
            endpoint: String::new(),
            host: String::new(),
            bucket: String::new(),
            region: String::new(),
            key_id: String::new(),
            key_secret: String::new(),
            http: reqwest::Client::new(),
        }
    }

    pub fn ensure_configured(&self) -> Result<(), String> {
        if self.endpoint.is_empty() {
            Err("Object storage is not configured. Set LODESTONE_GARAGE_* environment variables.".into())
        } else {
            Ok(())
        }
    }

    pub async fn put_object(
        &self,
        key: &str,
        content_type: &str,
        body: &[u8],
    ) -> Result<(), String> {
        let path = self.object_path(key);
        let payload_hash = hex::encode(Sha256::digest(body));
        let url = format!("{}{}", self.endpoint, path);
        let (authorization, timestamp) = self.authorization("PUT", &path, &payload_hash);

        let response = self
            .http
            .put(&url)
            .header("host", &self.host)
            .header("x-amz-content-sha256", &payload_hash)
            .header("x-amz-date", timestamp)
            .header("authorization", authorization)
            .header("content-type", content_type)
            .body(body.to_vec())
            .send()
            .await
            .map_err(|e| format!("Garage upload failed: {e}"))?;

        if !response.status().is_success() {
            let status = response.status();
            let text = response.text().await.unwrap_or_default();
            return Err(format!("Garage upload failed ({status}): {text}"));
        }
        Ok(())
    }

    pub async fn get_object(&self, key: &str) -> Result<(Vec<u8>, String), String> {
        let path = self.object_path(key);
        let empty_hash = hex::encode(Sha256::digest([]));
        let url = format!("{}{}", self.endpoint, path);
        let (authorization, timestamp) = self.authorization("GET", &path, &empty_hash);

        let response = self
            .http
            .get(&url)
            .header("host", &self.host)
            .header("x-amz-content-sha256", &empty_hash)
            .header("x-amz-date", timestamp)
            .header("authorization", authorization)
            .send()
            .await
            .map_err(|e| format!("Garage read failed: {e}"))?;

        if !response.status().is_success() {
            let status = response.status();
            return Err(format!("Garage read failed ({status})"));
        }

        let content_type = response
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("application/octet-stream")
            .to_string();
        let bytes = response
            .bytes()
            .await
            .map_err(|e| format!("Garage read failed: {e}"))?;
        Ok((bytes.to_vec(), content_type))
    }

    pub async fn delete_object(&self, key: &str) -> Result<(), String> {
        let path = self.object_path(key);
        let empty_hash = hex::encode(Sha256::digest([]));
        let url = format!("{}{}", self.endpoint, path);
        let (authorization, timestamp) = self.authorization("DELETE", &path, &empty_hash);

        let response = self
            .http
            .delete(&url)
            .header("host", &self.host)
            .header("x-amz-content-sha256", &empty_hash)
            .header("x-amz-date", timestamp)
            .header("authorization", authorization)
            .send()
            .await
            .map_err(|e| format!("Garage delete failed: {e}"))?;

        if !response.status().is_success() {
            let status = response.status();
            return Err(format!("Garage delete failed ({status})"));
        }
        Ok(())
    }

    fn object_path(&self, key: &str) -> String {
        format!("/{}/{}", self.bucket, key.trim_start_matches('/'))
    }

    fn timestamp(&self) -> String {
        Utc::now().format("%Y%m%dT%H%M%SZ").to_string()
    }

    fn authorization(&self, method: &str, path: &str, payload_hash: &str) -> (String, String) {
        let timestamp = self.timestamp();
        let date = &timestamp[..8];
        let scope = format!("{date}/{}/s3/aws4_request", self.region);

        let canonical_headers = format!(
            "host:{}\nx-amz-content-sha256:{}\nx-amz-date:{}\n",
            self.host, payload_hash, timestamp
        );
        let signed_headers = "host;x-amz-content-sha256;x-amz-date";
        let canonical_request =
            format!("{method}\n{path}\n\n{canonical_headers}\n{signed_headers}\n{payload_hash}");
        let canonical_hash = hex::encode(Sha256::digest(canonical_request.as_bytes()));
        let string_to_sign = format!("AWS4-HMAC-SHA256\n{timestamp}\n{scope}\n{canonical_hash}");

        let k_date = sign(format!("AWS4{}", self.key_secret).as_bytes(), date);
        let k_region = sign(&k_date, &self.region);
        let k_service = sign(&k_region, "s3");
        let k_signing = sign(&k_service, "aws4_request");
        let signature = hex::encode(sign(&k_signing, &string_to_sign));

        let authorization = format!(
            "AWS4-HMAC-SHA256 Credential={}/{scope}, SignedHeaders={signed_headers}, Signature={signature}",
            self.key_id
        );
        (authorization, timestamp)
    }
}

fn sign(key: &[u8], message: &str) -> Vec<u8> {
    let mut mac = Hmac::<Sha256>::new_from_slice(key).expect("HMAC accepts any key length");
    mac.update(message.as_bytes());
    mac.finalize().into_bytes().to_vec()
}
