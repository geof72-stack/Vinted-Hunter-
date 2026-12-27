-- CotePop 2.3 — stockage des recherches actives pour les notifications
-- À exécuter une seule fois dans la base D1 déjà utilisée par cotepop-auth.

CREATE TABLE IF NOT EXISTS cotepop_active_searches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  search_id TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (user_id, search_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_cotepop_active_searches_user
  ON cotepop_active_searches(user_id);

CREATE TRIGGER IF NOT EXISTS cotepop_max_three_active_searches
BEFORE INSERT ON cotepop_active_searches
WHEN (
  SELECT COUNT(*)
  FROM cotepop_active_searches
  WHERE user_id = NEW.user_id
    AND search_id <> NEW.search_id
) >= 3
BEGIN
  SELECT RAISE(ABORT, 'MAX_ACTIVE_SEARCHES');
END;

-- Un abonnement par appareil ; un compte peut en avoir plusieurs.
CREATE TABLE IF NOT EXISTS cotepop_push_subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  endpoint TEXT NOT NULL UNIQUE,
  subscription_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_cotepop_push_subscriptions_user
  ON cotepop_push_subscriptions(user_id);
