-- Database-style services: how the server is exposed and how to connect.
--
-- `exposure` is `public` (host port on every interface, the old behaviour) or
-- `private` (host port bound to 127.0.0.1 only). `network_alias` is the name
-- other servers use to reach this one on the shared `lodestone` container
-- network; empty for servers created before that network existed.
-- `connection` is JSON with the scheme, user, password and database name of a
-- database template, or empty for every other server.
ALTER TABLE servers ADD COLUMN exposure TEXT NOT NULL DEFAULT 'public';
ALTER TABLE servers ADD COLUMN network_alias TEXT NOT NULL DEFAULT '';
ALTER TABLE servers ADD COLUMN connection TEXT NOT NULL DEFAULT '';
