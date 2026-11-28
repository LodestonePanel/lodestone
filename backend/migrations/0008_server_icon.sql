-- Servers can show either their initial or the Lodestone logo.
ALTER TABLE servers ADD COLUMN icon TEXT NOT NULL DEFAULT 'letter';
