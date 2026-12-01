//! Best-effort audit trail for administrative actions that are not tied to a
//! single server (those go to `server_activity`, see `activity.rs`).

use std::time::{SystemTime, UNIX_EPOCH};

use sqlx::SqlitePool;

use crate::auth::User;

pub(crate) fn unix_now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs() as i64
}

/// Record one administrative action. Auditing must never break the action
/// itself, so failures are only logged.
pub(crate) async fn record(
    db: &SqlitePool,
    actor: &User,
    action: &str,
    target: &str,
    detail: Option<&str>,
) {
    let result = sqlx::query(
        "INSERT INTO admin_audit (actor_id, actor_username, action, target, detail, created_at)
         VALUES (?, ?, ?, ?, ?, ?)",
    )
    .bind(actor.id)
    .bind(&actor.username)
    .bind(action)
    .bind(target)
    .bind(detail)
    .bind(unix_now())
    .execute(db)
    .await;
    if let Err(error) = result {
        eprintln!(
            "Failed to record admin audit event {action} on {target} by {}: {error}",
            actor.username
        );
    }
}
