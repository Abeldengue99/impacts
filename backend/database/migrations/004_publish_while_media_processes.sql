-- Publica o texto imediatamente e deixa o anexo em quarentena até a validação terminar.
DROP POLICY IF EXISTS post_media_add_to_own_post ON impacta.post_media;

CREATE POLICY post_media_add_to_own_post ON impacta.post_media
    FOR INSERT TO impacta_app
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM impacta.posts p
            WHERE p.id = post_id
              AND p.author_id = impacta.current_request_user_id()
              AND EXISTS (
                  SELECT 1 FROM impacta.media_assets m
                  WHERE m.id = media_asset_id
                    AND m.uploaded_by = impacta.current_request_user_id()
                    AND (
                        (m.status = 'quarantined' AND m.access_scope = 'private' AND m.requested_scope = 'post')
                        OR (m.status = 'ready' AND (m.access_scope = 'post' OR (m.access_scope = 'public' AND p.visibility = 'public')))
                    )
              )
        )
    );
