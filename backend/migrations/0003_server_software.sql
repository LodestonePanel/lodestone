-- Server software (itzg `TYPE`), e.g. `vanilla` or `paper`. Existing servers
-- were created without one, which the image treats as vanilla.
ALTER TABLE servers ADD COLUMN software TEXT NOT NULL DEFAULT 'vanilla';
