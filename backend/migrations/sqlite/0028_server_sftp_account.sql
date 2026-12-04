-- SFTP now signs in with a panel account. `sftp_username` and `sftp_user_id`
-- remember which account's username and password (see src/sftp.rs) the
-- container was built with, so the panel can show the login and re-create the
-- container when the password changes.
ALTER TABLE servers ADD COLUMN sftp_username TEXT NOT NULL DEFAULT '';
ALTER TABLE servers ADD COLUMN sftp_user_id INTEGER;
