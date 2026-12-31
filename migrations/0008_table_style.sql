-- User & game tabletop style preference ('classic' | 'teal' | 'watercolor' | 'slate' | 'forest')
ALTER TABLE users ADD COLUMN table_style TEXT NOT NULL DEFAULT 'classic';
ALTER TABLE games ADD COLUMN table_style TEXT NOT NULL DEFAULT 'classic';
