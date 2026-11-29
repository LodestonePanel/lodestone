//! Minimal S3-compatible object storage client for Garage.
//!
//! Only the handful of operations the panel needs are implemented: put, get and
//! delete. Requests are signed with AWS Signature V4 so the same code works
//! against Garage and real S3. The dev credentials default to the local Garage
//! started by `moon run root:garage`.

use reqwest::{Client, StatusCode};
use sha2::{Digest, Sha256};
use time::OffsetDateTime;

const DEFAULT_ENDPOINT: &str = "http://127.0.0.1:3900";
const DEFAULT_REGION: &str = "garage";
const DEFAULT_BUCKET: &str = "lodestone";
const DEFAULT_ACCESS_KEY: &str = "GKlodestone000000000000000";
const DEFAULT_SECRET_KEY: &str =
    "6c6f646573746f6e652d6465762d7365637265742d6b657900000000000000000000";

#[derive(Clone, Debug)]
pub struct S3Config {
    pub endpoint: String,
    pub region: String,
    pub bucket: String,
    pub access_key: String,
    pub secret_key: String,
}

impl Default for S3Config {
    fn default() -> Self {
        Self {
            endpoint: env("S3_ENDPOINT", DEFAULT_ENDPOINT),
            region: env("S3_REGION", DEFAULT_REGION),
            bucket: env("S3_BUCKET", DEFAULT_BUCKET),
            access_key: env("S3_ACCESS_KEY", DEFAULT_ACCESS_KEY),
            secret_key: env("S3_SECRET_KEY", DEFAULT_SECRET_KEY),
        }
    }
}

fn env(name: &str, fallback: &str) -> String {
    std::env::var(name)
        .ok()
        .filter(|value| !value.trim().is_empty())
        .unwrap_or_else(|| fallback.to_string())
}

#[derive(Clone)]
pub struct Storage {
    client: Client,
    config: S3Config,
}

impl Storage {
    pub fn new(config: S3Config) -> Self {
        Self {
            client: Client::builder()
                .timeout(std::time::Duration::from_secs(30))
                .build()
                .unwrap_or_else(|_| Client::new()),
            config,
        }
    }

    pub fn from_env() -> Self {
        Self::new(S3Config::default())
    }

    pub async fn put(&self, key: &str, body: Vec<u8>, content_type: &str) -> Result<(), String> {
        let (url, headers) = self.signed("PUT", key, &body);
        let response = self
            .client
            .put(url)
            .headers(headers)
            .header(reqwest::header::CONTENT_TYPE, content_type)
            .body(body)
            .send()
            .await
            .map_err(|error| format!("Could not reach object storage: {error}"))?;
        ok(response, "upload").await
    }

    pub async fn get(&self, key: &str) -> Result<(Vec<u8>, String), String> {
        let (url, headers) = self.signed("GET", key, &[]);
        let response = self
            .client
            .get(url)
            .headers(headers)
            .send()
            .await
            .map_err(|error| format!("Could not reach object storage: {error}"))?;
        let content_type = response
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|value| value.to_str().ok())
            .unwrap_or("application/octet-stream")
            .to_string();
        let status = response.status();
        let bytes = response
            .bytes()
            .await
            .map_err(|error| format!("Could not read stored object: {error}"))?;
        if !status.is_success() {
            return Err(format!("Object storage returned {status}."));
        }
        Ok((bytes.to_vec(), content_type))
    }

    pub async fn delete(&self, key: &str) -> Result<(), String> {
        let (url, headers) = self.signed("DELETE", key, &[]);
        let response = self
            .client
            .delete(url)
            .headers(headers)
            .send()
            .await
            .map_err(|error| format!("Could not reach object storage: {error}"))?;
        // Missing objects are fine when removing an old avatar.
        if response.status() == StatusCode::NOT_FOUND {
            return Ok(());
        }
        ok(response, "delete").await
    }

    /// Build the path-style URL and the SigV4 authorization headers.
    fn signed(&self, method: &str, key: &str, body: &[u8]) -> (String, reqwest::header::HeaderMap) {
        let now = OffsetDateTime::now_utc();
        let timestamp = format!(
            "{:04}{:02}{:02}T{:02}{:02}{:02}Z",
            now.year(),
            now.month() as u8,
            now.day(),
            now.hour(),
            now.minute(),
            now.second()
        );
        let date = &timestamp[..8];
        let host = host_of(&self.config.endpoint);
        let object_path = format!("/{}/{}", self.config.bucket, key);
        let url = format!(
            "{}/{}/{}",
            self.config.endpoint.trim_end_matches('/'),
            self.config.bucket,
            key
        );

        let payload_hash = hex(Sha256::digest(body));
        let canonical_request = format!(
            "{method}\n{object_path}\n\nhost:{host}\nx-amz-content-sha256:{payload_hash}\nx-amz-date:{timestamp}\n\nhost;x-amz-content-sha256;x-amz-date\n{payload_hash}"
        );
        let scope = format!("{date}/{}/s3/aws4_request", self.config.region);
        let string_to_sign = format!(
            "AWS4-HMAC-SHA256\n{timestamp}\n{scope}\n{}",
            hex(Sha256::digest(canonical_request.as_bytes()))
        );

        let sign_key = hmac(
            &hmac(
                &hmac(
                    &hmac(
                        format!("AWS4{}", self.config.secret_key).as_bytes(),
                        date.as_bytes(),
                    ),
                    self.config.region.as_bytes(),
                ),
                b"s3",
            ),
            b"aws4_request",
        );
        let signature = hex(hmac(&sign_key, string_to_sign.as_bytes()));
        let authorization = format!(
            "AWS4-HMAC-SHA256 Credential={}/{scope}, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature={signature}",
            self.config.access_key
        );

        let mut headers = reqwest::header::HeaderMap::new();
        let mut insert = |name: reqwest::header::HeaderName, value: String| {
            if let Ok(value) = reqwest::header::HeaderValue::from_str(&value) {
                headers.insert(name, value);
            }
        };
        insert(reqwest::header::HOST, host);
        insert(
            reqwest::header::HeaderName::from_static("x-amz-content-sha256"),
            payload_hash,
        );
        insert(
            reqwest::header::HeaderName::from_static("x-amz-date"),
            timestamp,
        );
        insert(reqwest::header::AUTHORIZATION, authorization);
        (url, headers)
    }
}

async fn ok(response: reqwest::Response, action: &str) -> Result<(), String> {
    let status = response.status();
    if status.is_success() {
        Ok(())
    } else {
        Err(format!("Object storage {action} failed with {status}."))
    }
}

fn host_of(endpoint: &str) -> String {
    endpoint
        .trim_start_matches("http://")
        .trim_start_matches("https://")
        .split('/')
        .next()
        .unwrap_or(endpoint)
        .to_string()
}

fn hex(bytes: impl AsRef<[u8]>) -> String {
    bytes
        .as_ref()
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

/// HMAC-SHA256 built from `sha2` so no extra crypto dependency is needed.
fn hmac(key: &[u8], message: &[u8]) -> [u8; 32] {
    let mut block = [0u8; 64];
    if key.len() > 64 {
        block[..32].copy_from_slice(&Sha256::digest(key));
    } else {
        block[..key.len()].copy_from_slice(key);
    }

    let mut inner = [0x36u8; 64];
    let mut outer = [0x5cu8; 64];
    for index in 0..64 {
        inner[index] ^= block[index];
        outer[index] ^= block[index];
    }

    let mut hash = Sha256::new_with_prefix(inner);
    hash.update(message);
    let inner_hash = hash.finalize();

    let mut hash = Sha256::new_with_prefix(outer);
    hash.update(inner_hash);
    let result = hash.finalize();
    let mut output = [0u8; 32];
    output.copy_from_slice(&result);
    output
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn signs_with_aws_reference_vector() {
        // AWS SigV4 HMAC chain with the documented `wJalrXUtn...` key.
        let date = hmac(b"AWS4wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY", b"20120215");
        let region = hmac(&date, b"us-east-1");
        let service = hmac(&region, b"iam");
        let signing = hmac(&service, b"aws4_request");
        assert_eq!(
            hex(signing),
            "f4780e2d9f65fa895f9c67b32ce1baf0b0d8a43505a000a1a9e090d414db404d"
        );
    }

    #[test]
    fn parses_endpoint_host() {
        assert_eq!(host_of("http://127.0.0.1:3900"), "127.0.0.1:3900");
        assert_eq!(host_of("https://s3.example.com/"), "s3.example.com");
    }
}
