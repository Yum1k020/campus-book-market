-- Existing installations only. Transactionally replace any account-only UNIQUE constraint.
BEGIN;
ALTER TABLE users ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_live_account ON users(account) WHERE deleted_at IS NULL;
DO $$ DECLARE item RECORD; BEGIN
 FOR item IN SELECT conname FROM pg_constraint WHERE conrelid='users'::regclass AND contype='u' AND conkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='users'::regclass AND attname='account')]::smallint[] LOOP
 EXECUTE format('ALTER TABLE users DROP CONSTRAINT %I',item.conname);
 END LOOP;
END $$;
COMMIT;
