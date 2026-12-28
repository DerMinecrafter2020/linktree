-- Ein optionales Ziel pro Installation, getrennt vom exportierten Admin-Datensatz.
CREATE TABLE IF NOT EXISTS s3_backup_settings (
  id SMALLINT PRIMARY KEY CHECK (id = 1),
  revision UUID NOT NULL DEFAULT gen_random_uuid(),
  enabled BOOLEAN NOT NULL,
  bucket TEXT NOT NULL,
  region TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  prefix TEXT NOT NULL,
  path_style BOOLEAN NOT NULL,
  credentials_encrypted TEXT NOT NULL,
  last_attempt TIMESTAMPTZ,
  last_success TIMESTAMPTZ,
  last_key TEXT,
  last_error TEXT
);
