BEGIN;

-- Mantém o acesso às provas de comentários e instituições e permite à equipa
-- administrativa abrir documentos privados anexados a candidaturas ao selo.
-- Algumas bases geridas manualmente não executaram 005_comment_media.sql. Cria
-- também aqui a coluna opcional necessária para manter a compatibilidade.
ALTER TABLE impacta.comments
    ADD COLUMN IF NOT EXISTS media_asset_id UUID
    REFERENCES impacta.media_assets(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS comments_media_asset_idx
    ON impacta.comments(media_asset_id) WHERE media_asset_id IS NOT NULL;

GRANT SELECT (media_asset_id), INSERT (media_asset_id), UPDATE (media_asset_id)
    ON impacta.comments TO impacta_app;

CREATE OR REPLACE FUNCTION impacta.get_media_storage_key(target_asset_id UUID)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
    SELECT m.storage_key
      FROM impacta.media_assets m
     WHERE m.id = target_asset_id
       AND m.status = 'ready'
       AND (
           m.uploaded_by = impacta.current_request_user_id()
           OR m.access_scope = 'public'
           OR (m.access_scope = 'conversation' AND EXISTS (
               SELECT 1 FROM impacta.messages msg
                WHERE msg.attachment_asset_id = m.id
                  AND impacta.is_active_conversation_participant(msg.conversation_id)
           ))
           OR (m.access_scope = 'post' AND (
               EXISTS (
                   SELECT 1 FROM impacta.post_media pm JOIN impacta.posts p ON p.id = pm.post_id
                    WHERE pm.media_asset_id = m.id AND impacta.can_view_post(p.id)
               )
               OR EXISTS (
                   SELECT 1 FROM impacta.comments c JOIN impacta.posts p ON p.id = c.post_id
                    WHERE c.media_asset_id = m.id AND c.status = 'published'
                      AND c.deleted_at IS NULL AND impacta.can_view_post(p.id)
               )
           ))
           OR (m.access_scope = 'community' AND EXISTS (
               SELECT 1 FROM impacta.communities c
                WHERE c.banner_media_id = m.id AND impacta.can_view_community(c.id)
           ))
           OR (m.access_scope = 'private' AND (
               ((impacta.has_privileged_role('moderator') OR impacta.has_privileged_role('admin'))
                AND EXISTS (
                    SELECT 1 FROM impacta.institution_verification_requests vr
                     WHERE vr.evidence_media_id = m.id
                ))
               OR (impacta.has_privileged_role('admin') AND EXISTS (
                    SELECT 1 FROM impacta.user_verification_documents vd
                     WHERE vd.media_asset_id = m.id
               ))
           ))
       )
$$;

COMMIT;
