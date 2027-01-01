-- Bestehende Profile und Zeitpläne behalten alle übrigen Einstellungen.
UPDATE profile SET theme = 'dark' WHERE theme IN ('win11', 'glass', 'neon');
UPDATE site_features SET options = options || '{"day_theme":"dark"}'::jsonb
  WHERE options->>'day_theme' IN ('win11', 'glass');
UPDATE site_features SET options = options || '{"night_theme":"dark"}'::jsonb
  WHERE options->>'night_theme' IN ('win11', 'glass');

ALTER TABLE profile DROP CONSTRAINT profile_theme_check;
ALTER TABLE profile ADD CONSTRAINT profile_theme_check
  CHECK (theme IN ('dark', 'midnight', 'sunset', 'light'));
