-- Die urspruengliche Pruefung aus 001 kennt nur drei Namen. Alte Profile
-- mit "neon" bleiben gueltig, neu gespeichert werden die sechs aktuellen Designs.
ALTER TABLE profile DROP CONSTRAINT IF EXISTS profile_theme_check;
ALTER TABLE profile ADD CONSTRAINT profile_theme_check
  CHECK (theme IN ('dark', 'neon', 'midnight', 'sunset', 'light', 'win11', 'glass'));
