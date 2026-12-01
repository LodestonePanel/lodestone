-- Remember which service template a server was created from (same schema and
-- backfill as migrations/sqlite/0020_server_service.sql, which explains it).
ALTER TABLE servers ADD COLUMN service_key TEXT NOT NULL DEFAULT '';
ALTER TABLE servers ADD COLUMN service_name TEXT NOT NULL DEFAULT '';
ALTER TABLE servers ADD COLUMN service_collection TEXT NOT NULL DEFAULT '';

UPDATE servers s
   SET service_key = created.key
  FROM (SELECT DISTINCT ON (server_id)
               server_id,
               substring(detail FROM ' \(from service ([a-z0-9_-]{1,64})\)$') AS key
          FROM server_activity
         WHERE kind = 'server_created'
         ORDER BY server_id, id) AS created
 WHERE created.server_id = s.id
   AND created.key IS NOT NULL;
