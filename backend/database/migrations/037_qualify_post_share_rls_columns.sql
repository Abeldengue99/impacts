BEGIN;

-- Corrige uma referência ambígua: na política antiga, shared_post_id era
-- associado à tabela interna "shared", impedindo a validação do repost.
DROP POLICY IF EXISTS post_share_events_create_visible_post
    ON impacta.post_share_events;

CREATE POLICY post_share_events_create_visible_post
    ON impacta.post_share_events
    FOR INSERT TO impacta_app
    WITH CHECK (
        post_share_events.user_id = impacta.current_request_user_id()
        AND impacta.can_view_post(post_share_events.post_id)
        AND (
            (
                post_share_events.target <> 'profile'
                AND post_share_events.shared_post_id IS NULL
            )
            OR (
                post_share_events.target = 'profile'
                AND EXISTS (
                    SELECT 1
                      FROM impacta.posts AS shared
                     WHERE shared.id = post_share_events.shared_post_id
                       AND shared.author_id = impacta.current_request_user_id()
                       AND shared.shared_post_id = post_share_events.post_id
                )
            )
        )
    );

COMMIT;
