-- Servers can show either their initial or the Granite logo.
ALTER TABLE servers ADD COLUMN icon TEXT NOT NULL DEFAULT 'letter';
