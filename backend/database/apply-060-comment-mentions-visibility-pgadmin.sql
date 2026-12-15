-- Executar no pgAdmin ligado a impacta_local como postgres.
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

INSERT INTO public.impacta_schema_migrations (version, checksum)
VALUES ('060_comment_mention_account_visibility.sql', '07f99dc227bff3c46771a35a462d6a4c6880009fcc62858e5dc083e967233a24')
ON CONFLICT (version) DO NOTHING;

DO $migration_registration$
DECLARE recorded_checksum TEXT;
BEGIN
    SELECT btrim(checksum) INTO recorded_checksum
      FROM public.impacta_schema_migrations
     WHERE version = '060_comment_mention_account_visibility.sql';
    IF recorded_checksum IS DISTINCT FROM '07f99dc227bff3c46771a35a462d6a4c6880009fcc62858e5dc083e967233a24' THEN
        RAISE EXCEPTION 'Migration 060 checksum mismatch; no migration was registered.';
    END IF;
END
$migration_registration$;

COMMIT;
