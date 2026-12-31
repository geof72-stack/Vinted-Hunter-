-- CotePop v2.3 : partage de collections en consultation uniquement.
-- À exécuter une seule fois dans la console SQL de la base D1 utilisée par cotepop-vision.

CREATE TABLE IF NOT EXISTS collection_shares (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  recipient_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  CONSTRAINT collection_shares_no_self CHECK (owner_id <> recipient_id),
  CONSTRAINT collection_shares_unique_pair UNIQUE (owner_id, recipient_id)
);

CREATE INDEX IF NOT EXISTS idx_collection_shares_owner
  ON collection_shares(owner_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_collection_shares_recipient
  ON collection_shares(recipient_id, created_at DESC);
