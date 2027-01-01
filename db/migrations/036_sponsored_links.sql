-- Die Markierung verändert weder die Kategorie noch die manuelle Sortierung.
ALTER TABLE links ADD COLUMN IF NOT EXISTS is_sponsored BOOLEAN NOT NULL DEFAULT FALSE;
