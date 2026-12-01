-- Optional per-service resource limits. Zero keeps the container runtime's
-- default for that resource; existing services are unchanged.
ALTER TABLE servers ADD COLUMN memory_mb INTEGER NOT NULL DEFAULT 0;
ALTER TABLE servers ADD COLUMN cpu_cores INTEGER NOT NULL DEFAULT 0;
ALTER TABLE servers ADD COLUMN pids_limit INTEGER NOT NULL DEFAULT 0;
