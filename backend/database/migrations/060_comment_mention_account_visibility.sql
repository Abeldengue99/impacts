BEGIN;

-- The runtime role must not read users.status directly. Expose only the
-- eligibility boolean needed by comment mention lookup and rendering.
CREATE OR REPLACE FUNCTION impacta.is_comment_mention_target_active(target_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, impacta
SET row_security = off
AS $$
    SELECT EXISTS (
        SELECT 1
          FROM impacta.users u
         WHERE u.id = target_user_id
           AND u.status = 'active'
           AND u.deleted_at IS NULL
    )
$$;

REVOKE ALL ON FUNCTION impacta.is_comment_mention_target_active(UUID)
    FROM PUBLIC, impacta_auth, impacta_media;
GRANT EXECUTE ON FUNCTION impacta.is_comment_mention_target_active(UUID)
    TO impacta_app;

COMMENT ON FUNCTION impacta.is_comment_mention_target_active(UUID) IS
    'Returns only whether an account is eligible to be mentioned; keeps users.status private from the runtime role.';

COMMIT;
