-- Optional pre-selection of the next card during other players' turns
ALTER TABLE users ADD COLUMN preselect_card INTEGER NOT NULL DEFAULT 1;
