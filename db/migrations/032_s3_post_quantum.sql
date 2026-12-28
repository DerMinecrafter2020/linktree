-- NULL bedeutet das bestehende S3-Format. Private Schlüssel bleiben offline.
ALTER TABLE s3_backup_settings ADD COLUMN IF NOT EXISTS pq_public_key TEXT;
