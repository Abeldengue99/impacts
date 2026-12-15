BEGIN;

-- Guarda na conta a lista de materiais marcados para acesso offline.
-- O ficheiro continua no armazenamento privado da Impacta e cada dispositivo
-- mantém a sua própria cópia local para leitura sem ligação.
CREATE TABLE IF NOT EXISTS impacta.user_offline_materials (
    user_id UUID NOT NULL REFERENCES impacta.users(id) ON DELETE CASCADE,
    post_id UUID NOT NULL,
    media_asset_id UUID NOT NULL,
    saved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, media_asset_id),
    CONSTRAINT user_offline_materials_post_media_fk
        FOREIGN KEY (post_id, media_asset_id)
        REFERENCES impacta.post_media(post_id, media_asset_id)
        ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS user_offline_materials_saved_idx
    ON impacta.user_offline_materials (user_id, saved_at DESC);

ALTER TABLE impacta.user_offline_materials ENABLE ROW LEVEL SECURITY;
ALTER TABLE impacta.user_offline_materials FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS user_offline_materials_owner ON impacta.user_offline_materials;
CREATE POLICY user_offline_materials_owner
    ON impacta.user_offline_materials
    FOR ALL TO impacta_app
    USING (user_id = impacta.current_request_user_id())
    WITH CHECK (user_id = impacta.current_request_user_id());

REVOKE ALL ON TABLE impacta.user_offline_materials
    FROM PUBLIC, impacta_auth, impacta_media;
GRANT SELECT, INSERT, DELETE ON TABLE impacta.user_offline_materials TO impacta_app;

COMMENT ON TABLE impacta.user_offline_materials IS
    'Materiais que cada utilizador guardou na biblioteca sincronizada da conta.';

COMMIT;
