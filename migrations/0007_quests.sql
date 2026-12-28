-- Unlocked quests per player (humans and AI models)
CREATE TABLE IF NOT EXISTS entity_quests (
  entity_type TEXT NOT NULL, -- 'user' | 'ai'
  entity_id TEXT NOT NULL,
  quest_id TEXT NOT NULL,
  unlocked_at INTEGER NOT NULL,
  game_id TEXT,
  PRIMARY KEY (entity_type, entity_id, quest_id)
);

CREATE INDEX IF NOT EXISTS idx_entity_quests_quest ON entity_quests(quest_id);
CREATE INDEX IF NOT EXISTS idx_entity_quests_entity ON entity_quests(entity_type, entity_id);
