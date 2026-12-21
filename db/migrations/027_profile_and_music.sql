-- Optionale Profil- und Musikfunktionen. Das Hintergrundbild wird nur bei Bedarf geladen.
CREATE TABLE IF NOT EXISTS site_features (
  id SMALLINT PRIMARY KEY CHECK (id = 1),
  options JSONB NOT NULL DEFAULT '{}',
  wallpaper BYTEA,
  wallpaper_version UUID
);
INSERT INTO site_features (id) VALUES (1) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS song_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title VARCHAR(120) NOT NULL,
  artist VARCHAR(100) NOT NULL DEFAULT '',
  state TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'accepted', 'rejected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  decided_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS song_requests_by_state ON song_requests (state, created_at DESC);

CREATE TABLE IF NOT EXISTS discord_delivery (
  id BIGSERIAL PRIMARY KEY,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  title VARCHAR(255) NOT NULL,
  artist VARCHAR(255) NOT NULL,
  state TEXT NOT NULL,
  attempt INTEGER NOT NULL,
  detail VARCHAR(120),
  retry_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS discord_delivery_time ON discord_delivery (sent_at DESC);
CREATE TABLE IF NOT EXISTS discord_live (
  id SMALLINT PRIMARY KEY CHECK (id = 1),
  destination TEXT NOT NULL,
  message_id VARCHAR(24) NOT NULL
);
