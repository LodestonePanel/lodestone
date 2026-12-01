-- Role-based access control. Every account is either a regular `user` or an
-- `admin`. Administrators create services and manage the panel; regular users
-- only use services they have access to.
ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user'
    CHECK (role IN ('user', 'admin'));
-- The first account to sign up becomes the administrator. Backfill existing
-- accounts so the earliest one is admin and the rest are regular users.
UPDATE users SET role = 'admin' WHERE id = (SELECT MIN(id) FROM users);
UPDATE users SET role = 'user' WHERE role <> 'admin';
