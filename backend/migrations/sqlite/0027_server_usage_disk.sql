-- Disk usage of each server's data volume, sampled alongside CPU and memory
-- (see src/usage.rs), for the Usage graphs.
ALTER TABLE server_usage ADD COLUMN disk_bytes INTEGER NOT NULL DEFAULT 0;
