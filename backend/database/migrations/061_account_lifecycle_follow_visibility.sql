BEGIN;

CREATE OR REPLACE FUNCTION impacta.can_follow_user(target_user_id UUID)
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
           AND u.profile_visibility = 'public'
           AND u.account_paused_at IS NULL
           AND u.deletion_requested_at IS NULL
    )
$$;

REVOKE ALL ON FUNCTION impacta.can_follow_user(UUID)
    FROM PUBLIC, impacta_auth, impacta_media;
GRANT EXECUTE ON FUNCTION impacta.can_follow_user(UUID) TO impacta_app;

COMMENT ON FUNCTION impacta.can_follow_user(UUID) IS
    'Allows following and public social-graph visibility only for active, public profiles that are not paused or pending deletion.';

COMMIT;
