-- A service can be a Minecraft server, a container from a custom image, or a
-- blank project whose workload is described by its own compose.yaml file.
-- Existing rows stay Minecraft servers.
ALTER TABLE servers ADD COLUMN kind TEXT NOT NULL DEFAULT 'minecraft';

-- Docker-image services store the image to run here. Minecraft services leave
-- it empty and use the API's configured image.
ALTER TABLE servers ADD COLUMN image TEXT NOT NULL DEFAULT '';
