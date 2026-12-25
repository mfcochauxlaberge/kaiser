-- Users & statistics
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  games_played INTEGER NOT NULL DEFAULT 0,
  games_won INTEGER NOT NULL DEFAULT 0,
  games_lost INTEGER NOT NULL DEFAULT 0,
  total_points INTEGER NOT NULL DEFAULT 0,
  bids_won INTEGER NOT NULL DEFAULT 0,
  bids_made INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

-- Sessions
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

-- Games (ongoing & history)
CREATE TABLE IF NOT EXISTS games (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'waiting', -- 'waiting' | 'playing' | 'finished'
  host_user_id TEXT NOT NULL REFERENCES users(id),
  winning_team INTEGER, -- 0 or 1
  team0_score INTEGER NOT NULL DEFAULT 0,
  team1_score INTEGER NOT NULL DEFAULT 0,
  rounds_played INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  started_at INTEGER,
  finished_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_games_status ON games(status);
CREATE INDEX IF NOT EXISTS idx_games_code ON games(code);

-- Game participants (4 seats)
CREATE TABLE IF NOT EXISTS game_players (
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  seat INTEGER NOT NULL, -- 0, 1, 2, 3 (team = seat % 2)
  user_id TEXT REFERENCES users(id),
  username TEXT NOT NULL,
  is_bot INTEGER NOT NULL DEFAULT 0,
  bot_level TEXT, -- 'bad' | 'good' | 'very_good'
  team INTEGER NOT NULL, -- 0 or 1
  PRIMARY KEY (game_id, seat)
);
CREATE INDEX IF NOT EXISTS idx_game_players_user ON game_players(user_id);

-- Round history
CREATE TABLE IF NOT EXISTS game_rounds (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  round_number INTEGER NOT NULL,
  dealer_seat INTEGER NOT NULL,
  bidder_seat INTEGER NOT NULL,
  bid_amount INTEGER NOT NULL,
  bid_no_trump INTEGER NOT NULL DEFAULT 0,
  trump_suit TEXT, -- 'S' | 'H' | 'C' | 'D' | NULL
  team0_tricks INTEGER NOT NULL,
  team1_tricks INTEGER NOT NULL,
  team0_round_pts INTEGER NOT NULL,
  team1_round_pts INTEGER NOT NULL,
  team0_total INTEGER NOT NULL,
  team1_total INTEGER NOT NULL,
  five_hearts_team INTEGER NOT NULL,
  three_spades_team INTEGER NOT NULL,
  bid_succeeded INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_game_rounds_game ON game_rounds(game_id);
