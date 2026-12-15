-- Executar no pgAdmin ligado a impacta_local como postgres.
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

INSERT INTO public.impacta_schema_migrations (version, checksum)
VALUES ('061_account_lifecycle_follow_visibility.sql', '46b38ee15e74f85565aaa9a3832a74d3c52008389d878ff1e286b0ca5fd1c4b8')
ON CONFLICT (version) DO NOTHING;

DO $migration_registration$
DECLARE recorded_checksum TEXT;
BEGIN
    SELECT btrim(checksum) INTO recorded_checksum
      FROM public.impacta_schema_migrations
     WHERE version = '061_account_lifecycle_follow_visibility.sql';
    IF recorded_checksum IS DISTINCT FROM '46b38ee15e74f85565aaa9a3832a74d3c52008389d878ff1e286b0ca5fd1c4b8' THEN
        RAISE EXCEPTION 'Migration 061 checksum mismatch; no migration was registered.';
    END IF;
END
$migration_registration$;

COMMIT;
