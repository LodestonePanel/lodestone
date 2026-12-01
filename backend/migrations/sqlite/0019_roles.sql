-- Custom roles with freely assignable panel permissions.
--
-- `users.role` ('user' | 'admin', see 0014_rbac) becomes a reference to a
-- row in `roles`. Two built-in roles keep the previous meaning:
--   1 = admin: always holds every permission (the stored list is ignored);
--              cannot be renamed, edited or deleted.
--   2 = user:  the default for new accounts; starts without panel
--              permissions; its permissions may be edited, it cannot be
--              deleted or renamed.
-- `permissions` is a JSON array of permission keys such as "users.view"
-- (catalogue in src/roles.rs). The PostgreSQL migration of the same version
-- creates the same schema.
CREATE TABLE roles (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    builtin     INTEGER NOT NULL DEFAULT 0,
    permissions TEXT NOT NULL DEFAULT '[]',
    created_at  INTEGER NOT NULL DEFAULT (CAST(strftime('%s', 'now') AS INTEGER))
);

CREATE UNIQUE INDEX idx_roles_name ON roles(LOWER(name));

INSERT INTO roles (id, name, description, builtin, permissions) VALUES
    (1, 'admin', 'Full access to every part of the panel.', 1, '[]'),
    (2, 'user', 'Uses the servers they own or were added to.', 1, '[]');

-- SQLite cannot add a NOT NULL column with a foreign key while foreign keys
-- are enforced, and rebuilding `users` would cascade into its dependants.
-- The triggers below give `role_id` the same guarantees a foreign key would.
ALTER TABLE users ADD COLUMN role_id INTEGER NOT NULL DEFAULT 2;
UPDATE users SET role_id = CASE role WHEN 'admin' THEN 1 ELSE 2 END;
ALTER TABLE users DROP COLUMN role;

CREATE INDEX idx_users_role_id ON users(role_id);

CREATE TRIGGER users_role_exists_insert
BEFORE INSERT ON users
WHEN NOT EXISTS (SELECT 1 FROM roles WHERE id = NEW.role_id)
BEGIN
    SELECT RAISE(ABORT, 'FOREIGN KEY constraint failed: users.role_id');
END;

CREATE TRIGGER users_role_exists_update
BEFORE UPDATE OF role_id ON users
WHEN NOT EXISTS (SELECT 1 FROM roles WHERE id = NEW.role_id)
BEGIN
    SELECT RAISE(ABORT, 'FOREIGN KEY constraint failed: users.role_id');
END;

CREATE TRIGGER roles_in_use_delete
BEFORE DELETE ON roles
WHEN EXISTS (SELECT 1 FROM users WHERE role_id = OLD.id)
BEGIN
    SELECT RAISE(ABORT, 'FOREIGN KEY constraint failed: users.role_id');
END;
