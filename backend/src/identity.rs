//! Persistent daemon identity.
//!
//! The key is generated once with 256 bits from the OS random source and stored
//! in a private file. An existing key is never silently replaced: if the file is
//! missing, unreadable or invalid, startup fails with an explicit error.

use std::{
    fmt::Write as _,
    fs::{self, OpenOptions},
    io::{Read as _, Write as _},
    os::unix::fs::{OpenOptionsExt, PermissionsExt},
    path::Path,
};

const IDENTITY_FILE: &str = "identity.key";
const KEY_BYTES: usize = 32;

#[derive(Clone)]
pub struct Identity {
    key: String,
}

impl Identity {
    /// Load the identity from `state_dir`, generating it only when no file exists.
    pub fn load_or_create(state_dir: &Path) -> Result<Self, String> {
        fs::create_dir_all(state_dir).map_err(|error| {
            format!(
                "could not create state directory {}: {error}",
                state_dir.display()
            )
        })?;
        fs::set_permissions(state_dir, fs::Permissions::from_mode(0o700)).map_err(|error| {
            format!(
                "could not secure state directory {}: {error}",
                state_dir.display()
            )
        })?;

        let path = state_dir.join(IDENTITY_FILE);
        let key = if path.exists() {
            let contents = fs::read_to_string(&path).map_err(|error| {
                format!(
                    "existing daemon identity at {} is inaccessible: {error}; refusing to regenerate it",
                    path.display()
                )
            })?;
            let key = contents.trim().to_string();
            if !valid_key(&key) {
                return Err(format!(
                    "existing daemon identity at {} is invalid; refusing to regenerate it",
                    path.display()
                ));
            }
            fs::set_permissions(&path, fs::Permissions::from_mode(0o600))
                .map_err(|error| format!("could not secure {}: {error}", path.display()))?;
            key
        } else {
            let mut bytes = [0u8; KEY_BYTES];
            fs::File::open("/dev/urandom")
                .and_then(|mut file| file.read_exact(&mut bytes))
                .map_err(|error| format!("could not read /dev/urandom: {error}"))?;
            let mut key = String::with_capacity(KEY_BYTES * 2);
            for byte in bytes {
                let _ = write!(key, "{byte:02x}");
            }
            let mut file = OpenOptions::new()
                .write(true)
                .create_new(true)
                .mode(0o600)
                .open(&path)
                .map_err(|error| format!("could not create {}: {error}", path.display()))?;
            writeln!(file, "{key}")
                .map_err(|error| format!("could not write {}: {error}", path.display()))?;
            key
        };

        Ok(Self { key })
    }

    /// The raw key. Only used for outbound `Authorization` headers and inbound
    /// comparison — never logged or returned to the panel API.
    pub fn key(&self) -> &str {
        &self.key
    }
}

/// Write a state file readable only by the daemon's OS user.
pub fn write_private(path: &Path, contents: &str) -> Result<(), String> {
    let mut file = OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(true)
        .mode(0o600)
        .open(path)
        .map_err(|error| format!("could not open {}: {error}", path.display()))?;
    file.set_permissions(fs::Permissions::from_mode(0o600))
        .map_err(|error| format!("could not secure {}: {error}", path.display()))?;
    file.write_all(contents.as_bytes())
        .map_err(|error| format!("could not write {}: {error}", path.display()))
}

fn valid_key(key: &str) -> bool {
    (32..=128).contains(&key.len()) && key.bytes().all(|byte| byte.is_ascii_hexdigit())
}

/// Generate a cryptographically secure random token as lowercase hex.
pub fn random_hex(byte_count: usize) -> Result<String, String> {
    let mut bytes = vec![0u8; byte_count];
    fs::File::open("/dev/urandom")
        .and_then(|mut file| file.read_exact(&mut bytes))
        .map_err(|error| format!("could not read /dev/urandom: {error}"))?;
    let mut token = String::with_capacity(byte_count * 2);
    for byte in bytes {
        let _ = write!(token, "{byte:02x}");
    }
    Ok(token)
}

/// Generate 20 random bytes for TOTP secret.
pub fn random_bytes_20() -> Result<[u8; 20], String> {
    let mut bytes = [0u8; 20];
    fs::File::open("/dev/urandom")
        .and_then(|mut file| file.read_exact(&mut bytes))
        .map_err(|error| format!("could not read /dev/urandom: {error}"))?;
    Ok(bytes)
}

/// Compare two credentials without short-circuiting on the first difference.
pub fn constant_time_eq(left: &str, right: &str) -> bool {
    let left = left.as_bytes();
    let right = right.as_bytes();
    let mut difference = left.len() ^ right.len();
    for index in 0..left.len().max(right.len()) {
        difference |= usize::from(left.get(index).copied().unwrap_or(0))
            ^ usize::from(right.get(index).copied().unwrap_or(0));
    }
    difference == 0
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn unique_dir(label: &str) -> PathBuf {
        static COUNTER: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
        let count = COUNTER.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        let path = std::env::temp_dir().join(format!(
            "lodestone-identity-{label}-{}-{count}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&path);
        path
    }

    #[test]
    fn generates_and_reuses_a_private_identity() {
        let dir = unique_dir("persist");
        let first = Identity::load_or_create(&dir).expect("identity should be created");
        assert_eq!(
            first.key().len(),
            64,
            "key must contain 256 bits of entropy"
        );
        assert!(first.key().bytes().all(|byte| byte.is_ascii_hexdigit()));

        let mode = fs::metadata(dir.join(IDENTITY_FILE))
            .expect("identity file exists")
            .permissions()
            .mode();
        #[cfg(unix)]
        assert_eq!(mode & 0o777, 0o600);

        let second = Identity::load_or_create(&dir).expect("identity should be reused");
        assert_eq!(first.key(), second.key());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn never_regenerates_an_invalid_identity() {
        let dir = unique_dir("invalid");
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join(IDENTITY_FILE), "not-a-key\n").unwrap();
        let error = match Identity::load_or_create(&dir) {
            Ok(_) => panic!("invalid key must fail"),
            Err(error) => error,
        };
        assert!(error.contains("refusing to regenerate"), "{error}");
        assert_eq!(
            fs::read_to_string(dir.join(IDENTITY_FILE)).unwrap(),
            "not-a-key\n"
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn credentials_are_compared_exactly() {
        let key = "a".repeat(64);
        assert!(constant_time_eq(&key, &key));
        assert!(!constant_time_eq(&key, &"b".repeat(64)));
        assert!(!constant_time_eq(&key, "short"));
        assert!(!constant_time_eq(&key, ""));
    }
}
