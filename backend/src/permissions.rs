//! Permissions a sub-user can hold on a server. The owner is not a sub-user
//! and always has every permission.

use serde::{Deserialize, Serialize};
use std::{fmt, str::FromStr};

pub const ALL: [Permission; 6] = [
    Permission::PowerStart,
    Permission::PowerStop,
    Permission::PowerRestart,
    Permission::ConsoleCommand,
    Permission::FileRead,
    Permission::FileWrite,
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Permission {
    /// Start the server.
    PowerStart,
    /// Stop the server.
    PowerStop,
    /// Restart the server.
    PowerRestart,
    /// Send commands through the console.
    ConsoleCommand,
    /// List, read and download files.
    FileRead,
    /// Create, upload, rename and delete files.
    FileWrite,
}

impl Permission {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::PowerStart => "power_start",
            Self::PowerStop => "power_stop",
            Self::PowerRestart => "power_restart",
            Self::ConsoleCommand => "console_command",
            Self::FileRead => "file_read",
            Self::FileWrite => "file_write",
        }
    }
}

impl FromStr for Permission {
    type Err = ();

    fn from_str(value: &str) -> Result<Self, Self::Err> {
        match value {
            "power_start" => Ok(Self::PowerStart),
            "power_stop" => Ok(Self::PowerStop),
            "power_restart" => Ok(Self::PowerRestart),
            "console_command" => Ok(Self::ConsoleCommand),
            "file_read" => Ok(Self::FileRead),
            "file_write" => Ok(Self::FileWrite),
            _ => Err(()),
        }
    }
}

impl fmt::Display for Permission {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str(self.as_str())
    }
}

/// Validate and de-duplicate a list of keys coming from the API.
pub fn parse_list(values: &[String]) -> Result<Vec<Permission>, ()> {
    let mut permissions = Vec::new();
    for value in values {
        let permission = value.parse::<Permission>()?;
        if !permissions.contains(&permission) {
            permissions.push(permission);
        }
    }
    Ok(permissions)
}

pub fn encode(permissions: &[Permission]) -> String {
    serde_json::to_string(permissions).unwrap_or_else(|_| "[]".to_string())
}

pub fn decode(value: &str) -> Vec<Permission> {
    serde_json::from_str(value).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_permissions() {
        assert_eq!(
            "power_start".parse::<Permission>(),
            Ok(Permission::PowerStart)
        );
        assert_eq!(
            "file_write".parse::<Permission>(),
            Ok(Permission::FileWrite)
        );
        assert!("admin".parse::<Permission>().is_err());
    }

    #[test]
    fn rejects_unknown_and_duplicate_keys() {
        assert!(parse_list(&["file_read".into(), "nope".into()]).is_err());
        assert_eq!(
            parse_list(&["file_read".into(), "file_read".into()]),
            Ok(vec![Permission::FileRead])
        );
    }

    #[test]
    fn round_trips_stored_permissions() {
        let stored = encode(&[Permission::PowerStart, Permission::FileRead]);
        assert_eq!(
            decode(&stored),
            vec![Permission::PowerStart, Permission::FileRead]
        );
        assert!(decode("broken json").is_empty());
    }
}
