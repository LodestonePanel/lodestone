-- Profile pictures live in S3-compatible object storage (Garage in dev); only
-- their object keys are kept here. Servers themselves are never stored in S3.
ALTER TABLE users ADD COLUMN avatar_key TEXT NOT NULL DEFAULT '';
ALTER TABLE servers ADD COLUMN avatar_key TEXT NOT NULL DEFAULT '';
