//! CPU, memory and disk history of each server, for the Usage graphs.
//!
//! A background task samples every running server every
//! [`SAMPLE_INTERVAL`] with one `stats --no-stream` call and keeps a day of
//! samples. Disk usage of each server's data volume comes from one
//! `system df` call per round. `GET /v0/servers/{id}/usage?range=1h|24h`
//! returns the samples, averaged into fixed buckets so a day stays a few
//! hundred points.

use std::{collections::BTreeMap, time::Duration};

use axum::{
    Json,
    extract::{Path, Query, State},
};
use axum_extra::extract::cookie::CookieJar;
use serde::{Deserialize, Serialize};

use crate::{
    AppState,
    auth::{ApiError, current_user, internal},
    servers::server_access,
};

pub const SAMPLE_INTERVAL: Duration = Duration::from_secs(30);
/// Samples older than this are deleted (a day plus a little slack).
const RETENTION_SECS: i64 = 25 * 60 * 60;
/// Prune old samples every this many sampling rounds (~10 minutes).
const PRUNE_EVERY: u32 = 20;

fn unix_now() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |duration| duration.as_secs() as i64)
}

/// Start the sampler. Errors are logged and the next round tries again.
pub fn spawn_sampler(state: AppState) {
    tokio::spawn(async move {
        let mut ticker = tokio::time::interval(SAMPLE_INTERVAL);
        ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        let mut round: u32 = 0;
        loop {
            ticker.tick().await;
            if let Err(error) = sample(&state.db, &state.runtime).await {
                eprintln!("Could not record server usage: {error}");
            }
            round = round.wrapping_add(1);
            if round.is_multiple_of(PRUNE_EVERY) {
                let cutoff = unix_now() - RETENTION_SECS;
                if let Err(error) = sqlx::query("DELETE FROM server_usage WHERE sampled_at < $1")
                    .bind(cutoff)
                    .execute(&state.db)
                    .await
                {
                    eprintln!("Could not prune server usage: {error}");
                }
            }
        }
    });
}

/// One sampling round across all nodes. Offline nodes are skipped by
/// `Runtimes`, so their servers simply get no sample this round.
async fn sample(db: &crate::db::Db, runtime: &crate::nodes::Runtimes) -> Result<(), sqlx::Error> {
    let rows: Vec<(i64, String)> =
        sqlx::query_as("SELECT id, container_name FROM servers WHERE status = 'ready'")
            .fetch_all(db)
            .await?;
    if rows.is_empty() {
        return Ok(());
    }
    let states = runtime.states().await;
    let running: Vec<String> = rows
        .iter()
        .filter(|(_, container)| states.get(container).is_some_and(|s| s == "running"))
        .map(|(_, container)| container.clone())
        .collect();
    let stats = runtime.stats(&running).await;
    if stats.is_empty() {
        return Ok(());
    }
    // One call for every volume, instead of one `du` per server.
    let sizes = runtime.volume_sizes().await;
    // Align samples to the interval so every server shares timestamps.
    let step = SAMPLE_INTERVAL.as_secs() as i64;
    let now = unix_now() / step * step;
    // One insert per server, outside a transaction: a server deleted since
    // the list was read must not cost every other server its sample.
    for (id, container) in &rows {
        let Some(usage) = stats.get(container) else {
            continue;
        };
        let disk = sizes
            .get(&format!("{container}-data"))
            .copied()
            .unwrap_or(0);
        let inserted = sqlx::query(
            "INSERT INTO server_usage
                 (server_id, sampled_at, cpu_percent, memory_bytes, memory_limit_bytes, disk_bytes)
             VALUES ($1, $2, $3, $4, $5, $6)
             ON CONFLICT (server_id, sampled_at) DO NOTHING",
        )
        .bind(id)
        .bind(now)
        .bind(usage.cpu_percent)
        .bind(i64::try_from(usage.memory_bytes).unwrap_or(i64::MAX))
        .bind(i64::try_from(usage.memory_limit_bytes).unwrap_or(i64::MAX))
        .bind(i64::try_from(disk).unwrap_or(i64::MAX))
        .execute(db)
        .await;
        if let Err(error) = inserted {
            eprintln!("Could not record usage of server {id}: {error}");
        }
    }
    Ok(())
}

#[derive(Debug, Clone, Copy, Default, Deserialize, PartialEq, Eq)]
pub enum Range {
    #[default]
    #[serde(rename = "1h")]
    Hour,
    #[serde(rename = "24h")]
    Day,
}

impl Range {
    fn seconds(self) -> i64 {
        match self {
            Self::Hour => 60 * 60,
            Self::Day => 24 * 60 * 60,
        }
    }

    /// Width of one point: every sample for an hour, 5 minutes for a day.
    fn bucket(self) -> i64 {
        match self {
            Self::Hour => SAMPLE_INTERVAL.as_secs() as i64,
            Self::Day => 5 * 60,
        }
    }
}

#[derive(Debug, Deserialize)]
pub struct UsageQuery {
    #[serde(default)]
    range: Range,
}

/// One point: averages over its bucket, plus the bucket's CPU peak.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UsagePoint {
    /// Start of the bucket, Unix seconds.
    pub t: i64,
    pub cpu_percent: f64,
    pub cpu_peak: f64,
    pub memory_bytes: u64,
    pub memory_limit_bytes: u64,
    /// Size of the server's data volume, averaged over the bucket.
    pub disk_bytes: u64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UsageHistory {
    /// Seconds per point; consecutive points further apart mean a gap
    /// (the server was stopped or the panel was not running).
    interval_seconds: i64,
    from: i64,
    to: i64,
    points: Vec<UsagePoint>,
}

/// Average raw samples `(t, cpu, memory, limit, disk)` into buckets of `width`.
pub fn bucket_samples(samples: &[(i64, f64, i64, i64, i64)], width: i64) -> Vec<UsagePoint> {
    let mut buckets: BTreeMap<i64, (f64, f64, i128, i64, i128, u32)> = BTreeMap::new();
    for &(t, cpu, memory, limit, disk) in samples {
        let start = t.div_euclid(width) * width;
        let entry = buckets.entry(start).or_insert((0.0, 0.0, 0, 0, 0, 0));
        entry.0 += cpu;
        entry.1 = entry.1.max(cpu);
        entry.2 += i128::from(memory);
        entry.3 = entry.3.max(limit);
        entry.4 += i128::from(disk);
        entry.5 += 1;
    }
    buckets
        .into_iter()
        .map(|(t, (cpu, peak, memory, limit, disk, count))| UsagePoint {
            t,
            cpu_percent: cpu / f64::from(count),
            cpu_peak: peak,
            memory_bytes: u64::try_from(memory / i128::from(count)).unwrap_or(0),
            memory_limit_bytes: u64::try_from(limit).unwrap_or(0),
            disk_bytes: u64::try_from(disk / i128::from(count)).unwrap_or(0),
        })
        .collect()
}

/// `GET /v0/servers/{id}/usage?range=1h|24h`
pub async fn history(
    State(state): State<AppState>,
    jar: CookieJar,
    Path(id): Path<i64>,
    Query(query): Query<UsageQuery>,
) -> Result<Json<UsageHistory>, ApiError> {
    let user = current_user(&state.db, &jar).await?;
    // Anyone who may open the server may see its usage.
    server_access(&state, id, &user).await?;

    let to = unix_now();
    let from = to - query.range.seconds();
    let samples: Vec<(i64, f64, i64, i64, i64)> = sqlx::query_as(
        "SELECT sampled_at, cpu_percent, memory_bytes, memory_limit_bytes, disk_bytes
           FROM server_usage
          WHERE server_id = $1 AND sampled_at >= $2
          ORDER BY sampled_at",
    )
    .bind(id)
    .bind(from)
    .fetch_all(&state.db)
    .await
    .map_err(|_| internal("Could not load the usage history."))?;

    Ok(Json(UsageHistory {
        interval_seconds: query.range.bucket(),
        from,
        to,
        points: bucket_samples(&samples, query.range.bucket()),
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn buckets_average_and_keep_peaks() {
        let samples = [
            (0, 10.0, 100, 1000, 1_000),
            (30, 30.0, 300, 1000, 3_000),
            (300, 50.0, 500, 2000, 5_000),
        ];
        let points = bucket_samples(&samples, 300);
        assert_eq!(points.len(), 2);
        assert_eq!(points[0].t, 0);
        assert!((points[0].cpu_percent - 20.0).abs() < 1e-9);
        assert!((points[0].cpu_peak - 30.0).abs() < 1e-9);
        assert_eq!(points[0].memory_bytes, 200);
        assert_eq!(points[0].disk_bytes, 2_000);
        assert_eq!(points[1].t, 300);
        assert_eq!(points[1].memory_limit_bytes, 2000);
        assert_eq!(points[1].disk_bytes, 5_000);
        assert!(bucket_samples(&[], 30).is_empty());
    }

    #[test]
    fn ranges_parse_from_the_query() {
        let hour: UsageQuery = serde_json::from_str(r#"{"range":"1h"}"#).unwrap();
        let day: UsageQuery = serde_json::from_str(r#"{"range":"24h"}"#).unwrap();
        let default: UsageQuery = serde_json::from_str("{}").unwrap();
        assert_eq!(hour.range, Range::Hour);
        assert_eq!(day.range, Range::Day);
        assert_eq!(default.range, Range::Hour);
    }

    /// A sampling round records the servers of reachable nodes and skips a
    /// node that does not answer, without failing.
    #[tokio::test]
    async fn sampler_skips_offline_nodes() {
        use axum::{
            Router,
            routing::{get, post},
        };
        use serde_json::json;

        let agent = Router::new()
            .route(
                "/v1/containers/states",
                get(|| async { Json(json!({"states": {"remote-a": "running"}})) }),
            )
            .route(
                "/v1/containers/stats",
                post(|| async {
                    Json(json!({"stats": {"remote-a": {
                        "cpu_percent": 12.5, "memory_bytes": 100, "memory_limit_bytes": 1000
                    }}}))
                }),
            )
            .route(
                "/v1/volumes/sizes",
                get(|| async { Json(json!({"sizes": {"remote-a-data": 42}})) }),
            );
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let alive = listener.local_addr().unwrap();
        tokio::spawn(async move { axum::serve(listener, agent).await.unwrap() });
        // A port nothing listens on.
        let dead = {
            let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
            listener.local_addr().unwrap()
        };

        let db = crate::db::memory().await;
        let key = crate::nodes::secret::SecretKey::generate();
        for (name, addr) in [("alive", alive), ("dead", dead)] {
            sqlx::query("INSERT INTO nodes (name, url, token_encrypted) VALUES ($1, $2, $3)")
                .bind(name)
                .bind(format!("http://{addr}"))
                .bind(key.encrypt("token"))
                .execute(&db)
                .await
                .unwrap();
        }
        sqlx::query("INSERT INTO users (username, email, password_hash) VALUES ('a', 'a@x', 'x')")
            .execute(&db)
            .await
            .unwrap();
        for (container, port, node) in [("remote-a", 25565, 2), ("remote-b", 25565, 3)] {
            sqlx::query(
                "INSERT INTO servers (name, owner_id, created_by, container_name, port, node_id, status)
                 VALUES ('s', 1, 1, $1, $2, $3, 'ready')",
            )
            .bind(container)
            .bind(port)
            .bind(node)
            .execute(&db)
            .await
            .unwrap();
        }
        let runtime =
            crate::nodes::Runtimes::new(db.clone(), crate::containers::Runtime::from_env(), key);
        runtime.reload().await.unwrap();

        let started = std::time::Instant::now();
        sample(&db, &runtime).await.unwrap();
        let rows: Vec<(i64, f64, i64)> =
            sqlx::query_as("SELECT server_id, cpu_percent, disk_bytes FROM server_usage")
                .fetch_all(&db)
                .await
                .unwrap();
        assert_eq!(rows, vec![(1, 12.5, 42)]);
        assert!(runtime.node(2).unwrap().is_online());
        assert!(!runtime.node(3).unwrap().is_online());
        // Later rounds no longer wait for the dead node.
        sample(&db, &runtime).await.unwrap();
        assert!(started.elapsed() < Duration::from_secs(15));
    }
}
