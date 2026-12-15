BEGIN;

ALTER TABLE impacta.user_preferences
  ADD COLUMN IF NOT EXISTS feed_filters JSONB NOT NULL DEFAULT '{"categories":[]}'::jsonb;

DO $feed_filter_constraint$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'impacta.user_preferences'::regclass
       AND conname = 'ck_user_preferences_feed_filters_object'
  ) THEN
    ALTER TABLE impacta.user_preferences
      ADD CONSTRAINT ck_user_preferences_feed_filters_object
      CHECK (jsonb_typeof(feed_filters) = 'object');
  END IF;
END
$feed_filter_constraint$;

GRANT SELECT (feed_filters) ON impacta.user_preferences TO impacta_app;
GRANT INSERT (user_id, feed_filters) ON impacta.user_preferences TO impacta_app;
GRANT UPDATE (feed_filters) ON impacta.user_preferences TO impacta_app;

COMMIT;
