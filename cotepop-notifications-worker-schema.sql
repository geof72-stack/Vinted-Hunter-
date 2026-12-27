-- CotePop Notifications Worker — à exécuter dans la même D1 que cotepop-auth.
-- Conserve un état de première initialisation par recherche mutualisée et les IDs déjà vus.

CREATE TABLE IF NOT EXISTS cotepop_notification_search_state (
  search_key TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  query TEXT NOT NULL,
  initialized_at INTEGER NOT NULL,
  last_checked_at INTEGER NOT NULL,
  last_result_count INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS cotepop_notification_seen (
  listing_key TEXT PRIMARY KEY,
  search_key TEXT NOT NULL,
  listing_id TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_cotepop_notification_seen_search
  ON cotepop_notification_seen(search_key);

CREATE INDEX IF NOT EXISTS idx_cotepop_notification_seen_created
  ON cotepop_notification_seen(created_at);
