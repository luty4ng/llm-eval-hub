CREATE TABLE IF NOT EXISTS tier_change_logs (
    id TEXT PRIMARY KEY,
    topic_id TEXT NOT NULL REFERENCES eval_topics(id) ON DELETE CASCADE,
    instance_id TEXT NOT NULL REFERENCES eval_instances(id) ON DELETE CASCADE,
    instance_label TEXT NOT NULL,
    from_tier TEXT NOT NULL,
    to_tier TEXT NOT NULL,
    from_rank INTEGER NOT NULL DEFAULT 0,
    to_rank INTEGER NOT NULL DEFAULT 0,
    reason TEXT NOT NULL DEFAULT '',
    operator_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tier_change_logs_topic_created
    ON tier_change_logs(topic_id, created_at DESC);
