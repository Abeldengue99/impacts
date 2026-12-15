BEGIN;

-- O papel usado pela API não pode ler users.status directamente. Reutiliza a
-- função protegida que verifica perfis activos ao validar a inclusão de uma
-- hashtag, permitindo criar publicações com hashtags sob as políticas RLS.
GRANT EXECUTE ON FUNCTION impacta.can_view_active_profile(UUID) TO impacta_app;

DROP POLICY IF EXISTS hashtags_create ON impacta.hashtags;
CREATE POLICY hashtags_create ON impacta.hashtags
    FOR INSERT TO impacta_app
    WITH CHECK (
        impacta.can_view_active_profile(impacta.current_request_user_id())
    );

COMMIT;
