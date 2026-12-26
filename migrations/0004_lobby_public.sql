-- Add public/private flag for waiting lobbies (1 = private by default, 0 = public)
ALTER TABLE games ADD COLUMN is_private INTEGER NOT NULL DEFAULT 1;
