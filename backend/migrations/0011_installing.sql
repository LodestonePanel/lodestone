-- A Minecraft container is "running" while it downloads the server jar and
-- generates the world. Track that first-start phase separately so the panel
-- can show "Installing" instead of "Running".
ALTER TABLE servers ADD COLUMN installing INTEGER NOT NULL DEFAULT 0;
