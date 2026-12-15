BEGIN;

ALTER TABLE impacta.users
    ADD COLUMN IF NOT EXISTS profile_details JSONB NOT NULL DEFAULT '{}'::jsonb,
    ADD COLUMN IF NOT EXISTS account_paused_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS deletion_requested_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS deletion_scheduled_for TIMESTAMPTZ;

DO $profile_lifecycle_constraints$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = 'impacta.users'::regclass
           AND conname = 'ck_users_profile_details_object'
    ) THEN
        ALTER TABLE impacta.users
            ADD CONSTRAINT ck_users_profile_details_object
            CHECK (jsonb_typeof(profile_details) = 'object');
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = 'impacta.users'::regclass
           AND conname = 'ck_users_deletion_schedule'
    ) THEN
        ALTER TABLE impacta.users
            ADD CONSTRAINT ck_users_deletion_schedule
            CHECK ((deletion_requested_at IS NULL) = (deletion_scheduled_for IS NULL)
                   AND (deletion_scheduled_for IS NULL OR deletion_scheduled_for >= deletion_requested_at));
    END IF;
END;
$profile_lifecycle_constraints$;

ALTER TABLE impacta.user_social_links
    DROP CONSTRAINT IF EXISTS user_social_links_platform_check;
ALTER TABLE impacta.user_social_links
    ADD CONSTRAINT user_social_links_platform_check
    CHECK (platform IN ('linkedin','github','instagram','website','whatsapp'));

CREATE OR REPLACE FUNCTION impacta.can_view_active_profile(target_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
    SELECT COALESCE((
        SELECT u.status = 'active' AND u.deleted_at IS NULL
               AND (u.profile_visibility = 'public'
                    OR u.id = impacta.current_request_user_id())
               AND (u.id = impacta.current_request_user_id()
                    OR (u.account_paused_at IS NULL AND u.deletion_requested_at IS NULL))
          FROM impacta.users u
         WHERE u.id = target_user_id
    ), FALSE)
$$;

CREATE OR REPLACE FUNCTION impacta.can_view_profile_social_links_v2(target_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
    SELECT COALESCE((
        SELECT u.id = impacta.current_request_user_id()
               OR (u.status = 'active' AND u.deleted_at IS NULL
                   AND u.profile_visibility = 'public'
                   AND u.account_paused_at IS NULL
                   AND u.deletion_requested_at IS NULL
                   AND COALESCE(p.show_social_links, FALSE))
          FROM impacta.users u
          LEFT JOIN impacta.user_preferences p ON p.user_id = u.id
         WHERE u.id = target_user_id
    ), FALSE)
$$;

DROP POLICY IF EXISTS user_social_links_owner ON impacta.user_social_links;
CREATE POLICY user_social_links_owner ON impacta.user_social_links
    USING (impacta.can_view_profile_social_links_v2(user_id))
    WITH CHECK (user_id = impacta.current_request_user_id());

CREATE OR REPLACE FUNCTION impacta.finalize_due_account_deletions_v2()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
DECLARE
    account_row RECORD;
    finalized_count INTEGER := 0;
BEGIN
    FOR account_row IN
        SELECT u.id
          FROM impacta.users u
         WHERE u.status = 'active'
           AND u.deletion_scheduled_for IS NOT NULL
           AND u.deletion_scheduled_for <= NOW()
         FOR UPDATE SKIP LOCKED
    LOOP
        DELETE FROM impacta.user_social_links WHERE user_id = account_row.id;
        DELETE FROM impacta.user_preferences WHERE user_id = account_row.id;
        DELETE FROM impacta.user_two_factor_auth WHERE user_id = account_row.id;
        DELETE FROM impacta.user_credentials WHERE user_id = account_row.id;
        UPDATE impacta.user_sessions
           SET revoked_at = COALESCE(revoked_at, NOW())
         WHERE user_id = account_row.id;

        UPDATE impacta.users
           SET status = 'deleted',
               deleted_at = NOW(),
               handle = 'removido.' || SUBSTRING(REPLACE(id::TEXT, '-', '') FROM 1 FOR 20),
               display_name = 'Conta eliminada',
               account_type = 'creator',
               institution_id = NULL,
               custom_institution_name = NULL,
               custom_institution_province = NULL,
               academic_major = NULL,
               academic_year = NULL,
               graduation_year = NULL,
               country_code = NULL,
               province = NULL,
               city = NULL,
               bio = NULL,
               website_url = NULL,
               profile_details = '{}'::jsonb,
               identity_label = NULL,
               avatar_media_id = NULL,
               cover_media_id = NULL,
               profile_visibility = 'private',
               account_paused_at = NULL,
               deletion_requested_at = NULL,
               deletion_scheduled_for = NULL
         WHERE id = account_row.id;

        finalized_count := finalized_count + 1;
    END LOOP;
    RETURN finalized_count;
END;
$$;

REVOKE ALL ON FUNCTION impacta.can_view_profile_social_links_v2(UUID),
    impacta.finalize_due_account_deletions_v2()
FROM PUBLIC, impacta_auth, impacta_media;
GRANT EXECUTE ON FUNCTION impacta.can_view_profile_social_links_v2(UUID)
    TO impacta_app;
GRANT EXECUTE ON FUNCTION impacta.finalize_due_account_deletions_v2()
    TO impacta_app;

GRANT SELECT (profile_details, account_paused_at, deletion_requested_at,
              deletion_scheduled_for)
    ON impacta.users TO impacta_app;
GRANT UPDATE (profile_details, account_paused_at, deletion_requested_at,
              deletion_scheduled_for)
    ON impacta.users TO impacta_app;

COMMIT;
