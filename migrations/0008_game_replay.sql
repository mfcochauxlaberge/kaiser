-- Store full move-by-move replay payload for finished games
ALTER TABLE games ADD COLUMN replay_json TEXT;
