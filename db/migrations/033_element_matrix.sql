-- Element / Matrix Now-Playing-Anbindung (Client-Server-API mit m.replace-Aktualisierung)
-- Access-Token wird ausschliesslich AES-256-GCM-verschluesselt (lib/crypto.encrypt) gespeichert.
CREATE TABLE IF NOT EXISTS element_settings (
  id                     SMALLINT PRIMARY KEY CHECK (id = 1),
  enabled                BOOLEAN NOT NULL DEFAULT false,
  homeserver_url         VARCHAR(500),
  room_id                VARCHAR(255),
  access_token_encrypted TEXT,
  live_enabled           BOOLEAN NOT NULL DEFAULT true,
  show_recent            BOOLEAN NOT NULL DEFAULT false,
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO element_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- Urspruengliche Event-ID fuer Matrix-Bearbeitungen (m.replace muss immer auf das Original zeigen)
CREATE TABLE IF NOT EXISTS element_live (
  id          SMALLINT PRIMARY KEY CHECK (id = 1),
  destination TEXT NOT NULL,
  event_id    VARCHAR(255) NOT NULL
);

CREATE TABLE IF NOT EXISTS element_delivery (
  id       BIGSERIAL PRIMARY KEY,
  sent_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  title    VARCHAR(255) NOT NULL,
  artist   VARCHAR(255) NOT NULL,
  state    TEXT NOT NULL,
  attempt  INTEGER NOT NULL,
  detail   VARCHAR(120),
  retry_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS element_delivery_time ON element_delivery (sent_at DESC);
