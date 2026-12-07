ALTER TABLE users ADD COLUMN is_founder INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN avatar_file TEXT;

-- Promote the earliest admin to founder if no founder exists yet
UPDATE users
SET is_founder = 1
WHERE id = (
    SELECT id FROM users
    WHERE is_admin = 1
    ORDER BY created_at ASC
    LIMIT 1
)
AND NOT EXISTS (SELECT 1 FROM users WHERE is_founder = 1);
