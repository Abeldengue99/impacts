BEGIN;

-- Uma política SELECT de media_assets consultava directamente a tabela
-- user_verification_documents. A política INSERT dessa tabela verifica
-- media_assets, criando um ciclo RLS nas candidaturas ao selo. Esta função
-- consulta a relação como proprietária da tabela e só devolve resultado a administradores.
CREATE OR REPLACE FUNCTION impacta.is_admin_user_verification_document_asset(target_asset_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
    SELECT impacta.has_privileged_role('admin')
       AND EXISTS (
           SELECT 1
             FROM impacta.user_verification_documents vd
            WHERE vd.media_asset_id = target_asset_id
       )
$$;

REVOKE ALL ON FUNCTION impacta.is_admin_user_verification_document_asset(UUID)
    FROM PUBLIC, impacta_app, impacta_auth, impacta_media;
GRANT EXECUTE ON FUNCTION impacta.is_admin_user_verification_document_asset(UUID)
    TO impacta_app;

DROP POLICY IF EXISTS media_ready_or_authorized_read ON impacta.media_assets;
CREATE POLICY media_ready_or_authorized_read ON impacta.media_assets
    FOR SELECT TO impacta_app
    USING (
        uploaded_by = impacta.current_request_user_id()
        OR (status = 'ready' AND access_scope = 'public')
        OR (
            status = 'ready' AND access_scope = 'conversation'
            AND EXISTS (
                SELECT 1 FROM impacta.messages m
                 WHERE m.attachment_asset_id = media_assets.id
                   AND impacta.is_active_conversation_participant(m.conversation_id)
            )
        )
        OR (
            status = 'ready' AND access_scope = 'post'
            AND EXISTS (
                SELECT 1 FROM impacta.post_media pm JOIN impacta.posts p ON p.id = pm.post_id
                 WHERE pm.media_asset_id = media_assets.id AND impacta.can_view_post(p.id)
            )
        )
        OR (
            status = 'ready' AND access_scope = 'community'
            AND EXISTS (
                SELECT 1 FROM impacta.communities c
                 WHERE c.banner_media_id = media_assets.id AND impacta.can_view_community(c.id)
            )
        )
        OR (
            access_scope = 'private'
            AND (
                ((impacta.has_privileged_role('moderator') OR impacta.has_privileged_role('admin'))
                 AND EXISTS (
                     SELECT 1 FROM impacta.institution_verification_requests vr
                      WHERE vr.evidence_media_id = media_assets.id
                 ))
                OR impacta.is_admin_user_verification_document_asset(media_assets.id)
            )
        )
    );

COMMIT;
