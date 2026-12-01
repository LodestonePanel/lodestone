-- Remember which service template (see src/services.rs) a server was created
-- from. Template files can be renamed, edited or deleted later, so the
-- template's display name and the collection it was picked from are copied
-- at creation time; `service_key` is '' for servers created without one.
ALTER TABLE servers ADD COLUMN service_key TEXT NOT NULL DEFAULT '';
ALTER TABLE servers ADD COLUMN service_name TEXT NOT NULL DEFAULT '';
ALTER TABLE servers ADD COLUMN service_collection TEXT NOT NULL DEFAULT '';

-- Best-effort backfill: since 0018 the `server_created` activity entry of a
-- server created from a template reads "<name> (from service <key>)".
UPDATE servers
   SET service_key = (
       SELECT substr(a.detail,
                     instr(a.detail, ' (from service ') + 15,
                     length(a.detail) - instr(a.detail, ' (from service ') - 15)
         FROM server_activity a
        WHERE a.server_id = servers.id
          AND a.kind = 'server_created'
          AND a.detail LIKE '% (from service %)'
        ORDER BY a.id
        LIMIT 1)
 WHERE EXISTS (
       SELECT 1 FROM server_activity a
        WHERE a.server_id = servers.id
          AND a.kind = 'server_created'
          AND a.detail LIKE '% (from service %)');

-- Discard anything that is not a valid service key (e.g. a server name that
-- itself contained the marker).
UPDATE servers
   SET service_key = ''
 WHERE service_key GLOB '*[^a-z0-9_-]*' OR length(service_key) > 64;
