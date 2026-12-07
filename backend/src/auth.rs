//! Panel accounts, password hashing and session tokens.
//!
//! Accounts live in a private JSON file in the state directory. Passwords are
//! stored as Argon2id PHC strings, never in plain text. The very first account
//! created gets the `admin` role; every later account gets `user`.
//!
//! Session tokens are random 256-bit values persisted alongside the accounts,
//! so a login survives a backend restart and logout invalidates it immediately.

use std::{
    collections::BTreeMap,
    fs,
    path::PathBuf,
    sync::Mutex,
    time::{SystemTime, UNIX_EPOCH},
};

use argon2::{
    Argon2,
    password_hash::{PasswordHasher, PasswordVerifier, phc::PasswordHash},
};
use serde::{Deserialize, Serialize};

use crate::identity;

const SESSION_SECONDS: u64 = 7 * 24 * 60 * 60;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PublicUser {
    pub id: String,
    pub username: String,
    pub role: String,
    pub created_at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct StoredUser {
    id: String,
    username: String,
    password_hash: String,
    role: String,
    created_at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct Session {
    username: String,
    expires_at: u64,
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct AuthFile {
    #[serde(default)]
    users: Vec<StoredUser>,
    #[serde(default)]
    sessions: BTreeMap<String, Session>,
}

pub struct AuthStore {
    file: PathBuf,
    data: Mutex<AuthFile>,
}

impl AuthStore {
    pub fn load(file: PathBuf) -> Self {
        let data = fs::read_to_string(&file)
            .ok()
            .and_then(|source| serde_json::from_str::<AuthFile>(&source).ok())
            .unwrap_or_default();
        Self {
            file,
            data: Mutex::new(data),
        }
    }

    /// Create the first account (admin) or a regular account, then sign it in.
    pub fn register(&self, username: &str, password: &str) -> Result<(PublicUser, String), String> {
        let username = validate_credentials(username, password)?;
        let mut data = self.data.lock().unwrap();
        data.sessions
            .retain(|_, session| session.expires_at > now());
        if data
            .users
            .iter()
            .any(|user| user.username.eq_ignore_ascii_case(&username))
        {
            return Err("That username is already taken.".into());
        }
        let role = if data.users.is_empty() {
            "admin"
        } else {
            "user"
        };
        let password_hash = Argon2::default()
            .hash_password(password.as_bytes())
            .map_err(|error| format!("could not hash password: {error}"))?
            .to_string();
        let user = StoredUser {
            id: identity::random_hex(8)?,
            username,
            password_hash,
            role: role.to_string(),
            created_at: now(),
        };
        let token = identity::random_hex(32)?;
        data.sessions.insert(
            token.clone(),
            Session {
                username: user.username.clone(),
                expires_at: now() + SESSION_SECONDS,
            },
        );
        data.users.push(user.clone());
        if let Err(error) = self.save(&data) {
            data.users.pop();
            data.sessions.remove(&token);
            return Err(error);
        }
        Ok((public_user(&user), token))
    }

    pub fn login(&self, username: &str, password: &str) -> Result<(PublicUser, String), String> {
        let mut data = self.data.lock().unwrap();
        data.sessions
            .retain(|_, session| session.expires_at > now());
        let user = data
            .users
            .iter()
            .find(|user| user.username.eq_ignore_ascii_case(username.trim()))
            .ok_or_else(|| "Invalid username or password.".to_string())?
            .clone();
        let parsed = PasswordHash::new(&user.password_hash)
            .map_err(|_| "Stored password hash is invalid.".to_string())?;
        if Argon2::default()
            .verify_password(password.as_bytes(), &parsed)
            .is_err()
        {
            return Err("Invalid username or password.".into());
        }
        let token = identity::random_hex(32)?;
        data.sessions.insert(
            token.clone(),
            Session {
                username: user.username.clone(),
                expires_at: now() + SESSION_SECONDS,
            },
        );
        if let Err(error) = self.save(&data) {
            data.sessions.remove(&token);
            return Err(error);
        }
        Ok((public_user(&user), token))
    }

    /// Resolve a bearer token to its user, or `None` if missing/expired/unknown.
    pub fn authenticate(&self, token: &str) -> Option<PublicUser> {
        if token.is_empty() {
            return None;
        }
        let data = self.data.lock().unwrap();
        let session = data.sessions.get(token)?;
        if session.expires_at <= now() {
            return None;
        }
        data.users
            .iter()
            .find(|user| user.username == session.username)
            .map(public_user)
    }

    pub fn logout(&self, token: &str) {
        let mut data = self.data.lock().unwrap();
        if data.sessions.remove(token).is_some()
            && let Err(error) = self.save(&data)
        {
            eprintln!("could not save sessions after logout: {error}");
        }
    }

    fn save(&self, data: &AuthFile) -> Result<(), String> {
        let source = serde_json::to_string_pretty(data).map_err(|error| error.to_string())?;
        identity::write_private(&self.file, &source)
    }
}

fn public_user(user: &StoredUser) -> PublicUser {
    PublicUser {
        id: user.id.clone(),
        username: user.username.clone(),
        role: user.role.clone(),
        created_at: user.created_at,
    }
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

fn validate_credentials(username: &str, password: &str) -> Result<String, String> {
    let username = username.trim();
    if !(3..=32).contains(&username.len())
        || !username.bytes().all(|byte| {
            byte.is_ascii_alphanumeric() || byte == b'_' || byte == b'-' || byte == b'.'
        })
    {
        return Err("Username must be 3–32 characters using letters, numbers, _, - or .".into());
    }
    if !(8..=128).contains(&password.len()) {
        return Err("Password must be between 8 and 128 characters.".into());
    }
    Ok(username.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_file(label: &str) -> PathBuf {
        static COUNTER: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
        let count = COUNTER.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        let path = std::env::temp_dir().join(format!(
            "lodestone-auth-{label}-{}-{count}.json",
            std::process::id()
        ));
        let _ = fs::remove_file(&path);
        path
    }

    #[test]
    fn first_account_is_admin_and_later_ones_are_users() {
        let file = temp_file("roles");
        let store = AuthStore::load(file.clone());
        let (first, first_token) = store.register("Admin", "correct horse battery").unwrap();
        assert_eq!(first.role, "admin");
        assert_eq!(first.username, "Admin");
        let (second, _) = store.register("player", "another password").unwrap();
        assert_eq!(second.role, "user");
        assert_eq!(store.authenticate(&first_token).unwrap().role, "admin");
        let _ = fs::remove_file(file);
    }

    #[test]
    fn passwords_are_hashed_and_verified() {
        let file = temp_file("hash");
        let store = AuthStore::load(file.clone());
        store.register("player", "hunter42-secret").unwrap();
        let raw = fs::read_to_string(&file).unwrap();
        assert!(
            !raw.contains("hunter42-secret"),
            "password stored in plain text"
        );
        assert!(raw.contains("$argon2"), "expected an Argon2 PHC string");
        assert!(store.login("PLAYER", "hunter42-secret").is_ok());
        assert!(store.login("player", "wrong-password").is_err());
        let _ = fs::remove_file(file);
    }

    #[test]
    fn duplicate_usernames_are_rejected() {
        let file = temp_file("duplicate");
        let store = AuthStore::load(file.clone());
        store.register("player", "password123").unwrap();
        assert!(store.register("PLAYER", "password123").is_err());
        let _ = fs::remove_file(file);
    }

    #[test]
    fn sessions_persist_and_logout_invalidates_them() {
        let file = temp_file("sessions");
        let store = AuthStore::load(file.clone());
        let (_, token) = store.register("player", "password123").unwrap();
        let reloaded = AuthStore::load(file.clone());
        assert_eq!(reloaded.authenticate(&token).unwrap().username, "player");
        reloaded.logout(&token);
        assert!(reloaded.authenticate(&token).is_none());
        assert!(AuthStore::load(file.clone()).authenticate(&token).is_none());
        let _ = fs::remove_file(file);
    }

    #[test]
    fn weak_credentials_are_rejected() {
        let file = temp_file("validation");
        let store = AuthStore::load(file.clone());
        assert!(store.register("ab", "password123").is_err());
        assert!(store.register("player", "short").is_err());
        assert!(store.register("bad name!", "password123").is_err());
        let _ = fs::remove_file(file);
    }
}
