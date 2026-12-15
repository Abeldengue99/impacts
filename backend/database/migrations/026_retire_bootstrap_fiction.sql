BEGIN;

-- Bases locais antigas podem não ter o indicador público de verificação. Mantém-no
-- separado de email_verified_at e cria-o antes de remover os dados de demonstração.
ALTER TABLE impacta.users
    ADD COLUMN IF NOT EXISTS is_verified BOOLEAN NOT NULL DEFAULT FALSE;

-- Remove apenas publicações criadas pela antiga rotina de dados de demonstração.
-- A data e os assuntos fixos identificam esses registos; gostos e comentários ficam intactos.
WITH bootstrap_account AS (
    SELECT u.id, a.created_at AS bootstrap_at
      FROM impacta.users u
      JOIN impacta.administrative_audit_log a
        ON a.target_id = u.id
       AND a.target_type = 'user'
       AND a.action = 'bootstrap_admin'
       AND a.after_state ->> 'is_verified' = 'true'
     WHERE u.handle = 'abel.dengue'
), generated_posts AS (
    SELECT p.id
      FROM impacta.posts p
      JOIN bootstrap_account b
        ON b.id = p.author_id
       AND b.bootstrap_at = p.created_at
     WHERE p.subject_area IN (
         'Boas-vindas', 'Dúvidas', 'Materiais de estudo', 'Grupos de estudo', 'Apresenta-te'
     )
       AND p.status <> 'deleted'
), retired_posts AS (
    UPDATE impacta.posts p
       SET status = 'deleted', deleted_at = COALESCE(p.deleted_at, NOW())
      FROM generated_posts g
     WHERE p.id = g.id
    RETURNING p.id
)
INSERT INTO impacta.administrative_audit_log
    (actor_user_id, action, target_type, target_id, reason, before_state, after_state)
SELECT NULL, 'bootstrap_content_retired', 'post', retired.id,
       'Retired template content created by the legacy administrator bootstrap.',
       jsonb_build_object('status', 'published'), jsonb_build_object('status', 'deleted')
  FROM retired_posts retired
 WHERE NOT EXISTS (
       SELECT 1 FROM impacta.administrative_audit_log a
        WHERE a.action = 'bootstrap_content_retired'
          AND a.target_type = 'post' AND a.target_id = retired.id
 );

-- A antiga rotina também atribuía o selo público sem análise. Remove apenas esse
-- selo automático quando não existir um registo de concessão legítima.
WITH bootstrap_account AS (
    SELECT u.id
      FROM impacta.users u
     WHERE u.handle = 'abel.dengue'
       AND EXISTS (
           SELECT 1 FROM impacta.administrative_audit_log a
            WHERE a.target_id = u.id
              AND a.target_type = 'user'
              AND a.action = 'bootstrap_admin'
              AND a.after_state ->> 'is_verified' = 'true'
       )
), unreviewed_badge AS (
    UPDATE impacta.users u
       SET is_verified = FALSE
      FROM bootstrap_account b
     WHERE u.id = b.id
       AND u.is_verified = TRUE
       AND NOT EXISTS (
           SELECT 1 FROM impacta.administrative_audit_log a
            WHERE a.target_id = u.id
              AND a.target_type = 'user'
              AND (
                  a.action = 'user_verification_approved'
                  OR a.action LIKE '%seal_granted'
                  OR a.action = 'user_verified'
              )
       )
    RETURNING u.id
)
INSERT INTO impacta.administrative_audit_log
    (actor_user_id, action, target_type, target_id, reason, before_state, after_state)
SELECT NULL, 'bootstrap_badge_retired', 'user', unreviewed.id,
       'Removed the unreviewed verification badge set by the legacy bootstrap.',
       jsonb_build_object('is_verified', TRUE), jsonb_build_object('is_verified', FALSE)
  FROM unreviewed_badge unreviewed
 WHERE NOT EXISTS (
       SELECT 1 FROM impacta.administrative_audit_log a
        WHERE a.action = 'bootstrap_badge_retired'
          AND a.target_type = 'user' AND a.target_id = unreviewed.id
 );

COMMIT;
