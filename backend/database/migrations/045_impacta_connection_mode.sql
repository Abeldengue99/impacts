BEGIN;

ALTER TABLE impacta.user_preferences
    ADD COLUMN IF NOT EXISTS connection_mode VARCHAR(20) NOT NULL DEFAULT 'automatic';

DO $connection_mode_constraint$
BEGIN
    IF NOT EXISTS (
        SELECT 1
          FROM pg_constraint
         WHERE conrelid = 'impacta.user_preferences'::regclass
           AND conname = 'ck_user_preferences_connection_mode'
    ) THEN
        ALTER TABLE impacta.user_preferences
            ADD CONSTRAINT ck_user_preferences_connection_mode
            CHECK (connection_mode IN ('automatic', 'save_data', 'full_quality'));
    END IF;
END
$connection_mode_constraint$;

GRANT SELECT (connection_mode) ON impacta.user_preferences TO impacta_app;
GRANT INSERT (connection_mode) ON impacta.user_preferences TO impacta_app;
GRANT UPDATE (connection_mode) ON impacta.user_preferences TO impacta_app;

COMMIT;
