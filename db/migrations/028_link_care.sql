-- Links im Papierkorb behalten Schutz, Kurzlink und Statistik.
ALTER TABLE links ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
CREATE TABLE IF NOT EXISTS category_trash (
  id UUID PRIMARY KEY,
  name VARCHAR(80) NOT NULL,
  position INTEGER NOT NULL,
  link_ids UUID[] NOT NULL,
  deleted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS link_health (
  link_id UUID PRIMARY KEY REFERENCES links(id) ON DELETE CASCADE,
  checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  failures INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL,
  status_code INTEGER,
  notified BOOLEAN NOT NULL DEFAULT false
);
