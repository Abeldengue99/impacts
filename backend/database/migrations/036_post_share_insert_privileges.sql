BEGIN;

-- Autoriza a API a criar o registo completo de um repost no perfil.
-- As políticas RLS continuam a validar a autoria e o acesso à comunidade.
GRANT INSERT (
    author_id,
    shared_post_id,
    community_id,
    post_type,
    content,
    subject_area,
    language,
    visibility,
    status
) ON impacta.posts TO impacta_app;

COMMIT;
