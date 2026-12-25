-- Competitive mode & Elo ratings
ALTER TABLE users ADD COLUMN elo INTEGER NOT NULL DEFAULT 1200;
ALTER TABLE users ADD COLUMN ranked_played INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN ranked_won INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN ranked_lost INTEGER NOT NULL DEFAULT 0;

ALTER TABLE games ADD COLUMN mode TEXT NOT NULL DEFAULT 'casual';
ALTER TABLE games ADD COLUMN forfeit_team INTEGER;

ALTER TABLE game_players ADD COLUMN model_id TEXT;

CREATE TABLE IF NOT EXISTS ai_models (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  elo INTEGER NOT NULL DEFAULT 1200,
  games_played INTEGER NOT NULL DEFAULT 0,
  games_won INTEGER NOT NULL DEFAULT 0,
  games_lost INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS elo_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  entity_type TEXT NOT NULL, -- 'user' | 'ai'
  entity_id TEXT NOT NULL,
  entity_name TEXT NOT NULL,
  seat INTEGER NOT NULL,
  elo_before INTEGER NOT NULL,
  elo_after INTEGER NOT NULL,
  delta INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_elo_history_game ON elo_history(game_id);
CREATE INDEX IF NOT EXISTS idx_elo_history_entity ON elo_history(entity_type, entity_id);
