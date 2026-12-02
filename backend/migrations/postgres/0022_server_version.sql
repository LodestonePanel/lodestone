-- Version and optional build of the service JAR a server was created from.
ALTER TABLE servers ADD COLUMN version TEXT NOT NULL DEFAULT '';
ALTER TABLE servers ADD COLUMN build TEXT NOT NULL DEFAULT '';
