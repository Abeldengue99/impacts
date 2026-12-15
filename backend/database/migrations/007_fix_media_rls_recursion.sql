-- Evita a recursão das políticas RLS ao confirmar se um ficheiro pertence a
-- uma publicação ou comentário visível. A função pertence a impacta_migrator,
-- proprietário das tabelas, e consulta as relações sem reactivar as políticas.
CREATE OR REPLACE FUNCTION impacta.media_asset_has_visible_post(target_asset_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
    SELECT EXISTS (
        SELECT 1
          FROM impacta.post_media pm
          JOIN impacta.posts p ON p.id = pm.post_id
         WHERE pm.media_asset_id = target_asset_id
           AND impacta.can_view_post(p.id)
    ) OR EXISTS (
        SELECT 1
          FROM impacta.comments c
          JOIN impacta.posts p ON p.id = c.post_id
         WHERE c.media_asset_id = target_asset_id
           AND c.status = 'published'
           AND c.deleted_at IS NULL
           AND impacta.can_view_post(p.id)
    )
$$;

REVOKE ALL ON FUNCTION impacta.media_asset_has_visible_post(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION impacta.media_asset_has_visible_post(UUID) TO impacta_app;

DROP POLICY IF EXISTS media_ready_or_authorized_read ON impacta.media_assets;
CREATE POLICY media_ready_or_authorized_read ON impacta.media_assets
    FOR SELECT TO impacta_app
    USING (
        uploaded_by = impacta.current_request_user_id()
        OR (status = 'ready' AND access_scope = 'public')
        OR (
            status = 'ready'
            AND access_scope = 'conversation'
            AND EXISTS (
                SELECT 1 FROM impacta.messages m
                WHERE m.attachment_asset_id = media_assets.id
                  AND impacta.is_active_conversation_participant(m.conversation_id)
            )
        )
        OR (
            status = 'ready'
            AND access_scope = 'post'
            AND impacta.media_asset_has_visible_post(media_assets.id)
        )
        OR (
            status = 'ready'
            AND access_scope = 'community'
            AND EXISTS (
                SELECT 1 FROM impacta.communities c
                WHERE c.banner_media_id = media_assets.id
                  AND impacta.can_view_community(c.id)
            )
        )
        OR (
            access_scope = 'private'
            AND (impacta.has_privileged_role('moderator') OR impacta.has_privileged_role('admin'))
            AND EXISTS (
                SELECT 1 FROM impacta.institution_verification_requests vr
                WHERE vr.evidence_media_id = media_assets.id
            )
        )
    );

-- Confirma a propriedade dos dois registos fora do contexto RLS do pedido.
-- A política INSERT de post_media não deve consultar posts ou media_assets
-- directamente, pois isso pode reactivar as políticas e causar recursão.
CREATE OR REPLACE FUNCTION impacta.can_attach_media_to_own_post(
    target_post_id UUID,
    target_asset_id UUID
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
    SELECT EXISTS (
        SELECT 1
          FROM impacta.posts p
          JOIN impacta.media_assets m ON m.id = target_asset_id
         WHERE p.id = target_post_id
           AND p.author_id = impacta.current_request_user_id()
           AND m.uploaded_by = impacta.current_request_user_id()
           AND (
               (m.status = 'quarantined' AND m.access_scope = 'private' AND m.requested_scope = 'post')
               OR (m.status = 'ready' AND (
                   m.access_scope = 'post'
                   OR (m.access_scope = 'public' AND p.visibility = 'public')
               ))
           )
    )
$$;

REVOKE ALL ON FUNCTION impacta.can_attach_media_to_own_post(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION impacta.can_attach_media_to_own_post(UUID, UUID) TO impacta_app;

DROP POLICY IF EXISTS post_media_add_to_own_post ON impacta.post_media;
CREATE POLICY post_media_add_to_own_post ON impacta.post_media
    FOR INSERT TO impacta_app
    WITH CHECK (impacta.can_attach_media_to_own_post(post_id, media_asset_id));
