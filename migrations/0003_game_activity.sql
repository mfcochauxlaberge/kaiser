-- Track last activity timestamp on games for 1-hour inactivity cleanup
ALTER TABLE games ADD COLUMN last_activity_at INTEGER;

UPDATE games
SET last_activity_at = COALESCE(finished_at, started_at, created_at)
WHERE last_activity_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_games_status_activity ON games(status, last_activity_at);
