BEGIN;

DO $material_events$
BEGIN
    IF to_regclass('impacta.post_material_events') IS NULL THEN
        CREATE TABLE impacta.post_material_events (
            id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
            post_id UUID NOT NULL REFERENCES impacta.posts(id) ON DELETE CASCADE,
            media_asset_id UUID NOT NULL REFERENCES impacta.media_assets(id) ON DELETE RESTRICT,
            user_id UUID NOT NULL REFERENCES impacta.users(id) ON DELETE CASCADE,
            event_type VARCHAR(12) NOT NULL CHECK (event_type IN ('read', 'download', 'offline')),
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE INDEX post_material_events_count_idx
            ON impacta.post_material_events(post_id, event_type, created_at DESC);
        CREATE UNIQUE INDEX post_material_events_unique_reader_idx
            ON impacta.post_material_events(post_id, media_asset_id, user_id, event_type)
            WHERE event_type IN ('read', 'offline');

        ALTER TABLE impacta.post_material_events ENABLE ROW LEVEL SECURITY;
        CREATE POLICY post_material_events_read_visible
            ON impacta.post_material_events
            FOR SELECT TO impacta_app
            USING (impacta.can_view_post(post_id));
        CREATE POLICY post_material_events_insert_visible
            ON impacta.post_material_events
            FOR INSERT TO impacta_app
            WITH CHECK (
                user_id = impacta.current_request_user_id()
                AND impacta.can_view_post(post_id)
                AND EXISTS (
                    SELECT 1
                      FROM impacta.post_media pm
                      JOIN impacta.media_assets media ON media.id = pm.media_asset_id
                     WHERE pm.post_id = post_material_events.post_id
                       AND pm.media_asset_id = post_material_events.media_asset_id
                       AND media.status = 'ready'
                       AND media.mime_type IN ('application/pdf', 'application/epub+zip')
                )
            );

        GRANT SELECT, INSERT ON impacta.post_material_events TO impacta_app;
        GRANT USAGE, SELECT ON SEQUENCE impacta.post_material_events_id_seq TO impacta_app;
    ELSE
        IF NOT EXISTS (
            SELECT 1 FROM pg_attribute
             WHERE attrelid = to_regclass('impacta.post_material_events')
               AND attname = 'media_asset_id' AND attnum > 0 AND NOT attisdropped
        ) OR NOT EXISTS (
            SELECT 1 FROM pg_attribute
             WHERE attrelid = to_regclass('impacta.post_material_events')
               AND attname = 'event_type' AND attnum > 0 AND NOT attisdropped
        ) OR NOT EXISTS (
            SELECT 1 FROM pg_class
             WHERE oid = to_regclass('impacta.post_material_events_count_idx')
        ) OR NOT EXISTS (
            SELECT 1 FROM pg_class
             WHERE oid = to_regclass('impacta.post_material_events_unique_reader_idx')
        ) OR NOT EXISTS (
            SELECT 1 FROM pg_policies
             WHERE schemaname = 'impacta' AND tablename = 'post_material_events'
               AND policyname = 'post_material_events_read_visible'
        ) OR NOT EXISTS (
            SELECT 1 FROM pg_policies
             WHERE schemaname = 'impacta' AND tablename = 'post_material_events'
               AND policyname = 'post_material_events_insert_visible'
        ) OR NOT EXISTS (
            SELECT 1 FROM pg_class
             WHERE oid = to_regclass('impacta.post_material_events') AND relrowsecurity
        ) OR NOT has_table_privilege('impacta_app', 'impacta.post_material_events', 'SELECT')
          OR NOT has_table_privilege('impacta_app', 'impacta.post_material_events', 'INSERT')
          OR NOT has_sequence_privilege('impacta_app', 'impacta.post_material_events_id_seq', 'USAGE')
        THEN
            RAISE EXCEPTION 'A tabela de eventos de materiais já existe, mas não corresponde à estrutura esperada. Revise-a como proprietario antes de aplicar a migration.';
        END IF;
    END IF;
END;
$material_events$;

COMMIT;
