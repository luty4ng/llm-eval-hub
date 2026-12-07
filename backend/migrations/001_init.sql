CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    bio TEXT NOT NULL DEFAULT '',
    avatar_hue INTEGER NOT NULL DEFAULT 265,
    is_admin INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS guest_sessions (
    id TEXT PRIMARY KEY,
    token_hash TEXT NOT NULL UNIQUE,
    nickname TEXT NOT NULL,
    avatar_hue INTEGER NOT NULL DEFAULT 220,
    claimed_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_guest_claimed ON guest_sessions(claimed_by_user_id);

CREATE TABLE IF NOT EXISTS mcp_tokens (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_mcp_tokens_user ON mcp_tokens(user_id);

CREATE TABLE IF NOT EXISTS eval_topics (
    id TEXT PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    summary TEXT NOT NULL DEFAULT '',
    prompt TEXT NOT NULL,
    acceptance_criteria TEXT NOT NULL DEFAULT '[]',
    category TEXT NOT NULL DEFAULT 'game_dev',
    tags TEXT NOT NULL DEFAULT '[]',
    author_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    author_guest_id TEXT REFERENCES guest_sessions(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_eval_topics_created ON eval_topics(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_eval_topics_author_user ON eval_topics(author_user_id);
CREATE INDEX IF NOT EXISTS idx_eval_topics_author_guest ON eval_topics(author_guest_id);

CREATE TABLE IF NOT EXISTS eval_instances (
    id TEXT PRIMARY KEY,
    topic_id TEXT NOT NULL REFERENCES eval_topics(id) ON DELETE CASCADE,
    title TEXT NOT NULL DEFAULT '',
    harness TEXT NOT NULL,
    llm_model TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'submitted')),
    tier TEXT NOT NULL DEFAULT 'unranked' CHECK (tier IN ('hang', 'dingji', 'renshangren', 'npc', 'lawanle', 'unranked')),
    tier_rank INTEGER NOT NULL DEFAULT 0,
    tier_note TEXT NOT NULL DEFAULT '',
    tier_updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    tier_updated_at TEXT,
    submit_token_hash TEXT NOT NULL,
    submit_token_plain TEXT NOT NULL,
    duration_ms INTEGER NOT NULL DEFAULT 0,
    input_tokens INTEGER NOT NULL DEFAULT 0,
    output_tokens INTEGER NOT NULL DEFAULT 0,
    cached_tokens INTEGER NOT NULL DEFAULT 0,
    total_tokens INTEGER NOT NULL DEFAULT 0,
    cost_usd REAL,
    artifact_size_bytes INTEGER NOT NULL DEFAULT 0,
    summary TEXT NOT NULL DEFAULT '',
    acceptance_results TEXT NOT NULL DEFAULT '[]',
    acceptance_passed INTEGER NOT NULL DEFAULT 0,
    acceptance_total INTEGER NOT NULL DEFAULT 0,
    trajectory_file TEXT,
    trajectory_steps INTEGER NOT NULL DEFAULT 0,
    source_bundle_id TEXT,
    source_file_count INTEGER NOT NULL DEFAULT 0,
    source_size_bytes INTEGER NOT NULL DEFAULT 0,
    report_bundle_id TEXT,
    report_entry_file TEXT,
    report_size_bytes INTEGER NOT NULL DEFAULT 0,
    author_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    author_guest_id TEXT REFERENCES guest_sessions(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_eval_instances_topic ON eval_instances(topic_id, tier, tier_rank);
CREATE INDEX IF NOT EXISTS idx_eval_instances_author_user ON eval_instances(author_user_id);
CREATE INDEX IF NOT EXISTS idx_eval_instances_author_guest ON eval_instances(author_guest_id);

CREATE TABLE IF NOT EXISTS comments (
    id TEXT PRIMARY KEY,
    topic_id TEXT NOT NULL REFERENCES eval_topics(id) ON DELETE CASCADE,
    instance_id TEXT REFERENCES eval_instances(id) ON DELETE CASCADE,
    target_tier TEXT,
    stance TEXT NOT NULL DEFAULT 'neutral' CHECK (stance IN ('neutral', 'agree', 'overrated', 'underrated')),
    body TEXT NOT NULL,
    author_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    author_guest_id TEXT REFERENCES guest_sessions(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_comments_topic ON comments(topic_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_comments_instance ON comments(instance_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_comments_author_guest ON comments(author_guest_id);
