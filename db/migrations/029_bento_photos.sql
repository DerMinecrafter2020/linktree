-- Kleine, browserseitig verkleinerte Bilder fuer Foto- und Projektkacheln.
ALTER TABLE links ADD COLUMN IF NOT EXISTS tile_photo TEXT;
