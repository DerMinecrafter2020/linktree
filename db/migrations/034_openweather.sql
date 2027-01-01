-- Zugangsdaten getrennt von den auslesbaren Profiloptionen halten.
ALTER TABLE site_features ADD COLUMN IF NOT EXISTS weather_key_encrypted TEXT;
