-- User & game card appearance preference ('classic' | 'hockey')
ALTER TABLE users ADD COLUMN appearance TEXT NOT NULL DEFAULT 'classic';
ALTER TABLE games ADD COLUMN appearance TEXT NOT NULL DEFAULT 'classic';
