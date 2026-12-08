ALTER TABLE users ADD COLUMN github_id INTEGER;
ALTER TABLE users ADD COLUMN github_login TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_github_id
    ON users(github_id)
    WHERE github_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS site_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    github_oauth_enabled INTEGER NOT NULL DEFAULT 0,
    github_allow_registration INTEGER NOT NULL DEFAULT 1,
    github_client_id TEXT NOT NULL DEFAULT '',
    github_client_secret TEXT NOT NULL DEFAULT '',
    github_callback_url TEXT NOT NULL DEFAULT '',
    github_allowed_org TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL DEFAULT ''
);

INSERT OR IGNORE INTO site_settings (id, updated_at)
VALUES (1, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'));
