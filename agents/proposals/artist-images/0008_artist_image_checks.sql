-- 0003 already created image_url. Also support earlier installations without it.
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE v2.artists
    ADD COLUMN IF NOT EXISTS image_url text,
    ADD COLUMN IF NOT EXISTS image_checked_at timestamptz;
COMMIT;
