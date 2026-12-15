BEGIN;

-- Mantém o selo público separado da confirmação do correio electrónico.
-- O servidor controla este indicador; as permissões da API ficam limitadas abaixo.
ALTER TABLE impacta.users
    ADD COLUMN IF NOT EXISTS is_verified BOOLEAN NOT NULL DEFAULT FALSE;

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
          FROM impacta.users u
         WHERE u.id = target_user_id
    ), FALSE)
$$;

CREATE OR REPLACE FUNCTION impacta.get_admin_user_status(target_user_id UUID)
RETURNS VARCHAR(32)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
BEGIN
    IF NOT impacta.has_privileged_role('admin') THEN
        RAISE EXCEPTION 'Only administrators can read account status'
            USING ERRCODE = '42501';
    END IF;

    RETURN (SELECT u.status::VARCHAR(32) FROM impacta.users u WHERE u.id = target_user_id);
END;
$$;

CREATE OR REPLACE FUNCTION impacta.get_admin_user_status_counts()
RETURNS TABLE(active_users INTEGER, pending_users INTEGER, restricted_users INTEGER)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
BEGIN
    IF NOT impacta.has_privileged_role('admin') THEN
        RAISE EXCEPTION 'Only administrators can read account status counts'
            USING ERRCODE = '42501';
    END IF;

    RETURN QUERY
    SELECT COUNT(*) FILTER (WHERE u.status = 'active' AND u.deleted_at IS NULL)::INTEGER,
           COUNT(*) FILTER (WHERE u.status = 'pending_verification' AND u.deleted_at IS NULL)::INTEGER,
           COUNT(*) FILTER (WHERE u.status IN ('suspended','disabled') AND u.deleted_at IS NULL)::INTEGER
      FROM impacta.users u;
END;
$$;

CREATE OR REPLACE FUNCTION impacta.set_admin_user_status(target_user_id UUID, target_status VARCHAR(16))
RETURNS VARCHAR(16)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
DECLARE
    current_status VARCHAR(16);
BEGIN
    IF NOT impacta.has_privileged_role('admin') THEN
        RAISE EXCEPTION 'Only administrators can change account status'
            USING ERRCODE = '42501';
    END IF;
    IF target_status NOT IN ('active','suspended','disabled') THEN
        RAISE EXCEPTION 'Unsupported account status' USING ERRCODE = '22023';
    END IF;
    IF target_user_id = impacta.current_request_user_id() THEN
        RAISE EXCEPTION 'Administrators cannot change their own account status'
            USING ERRCODE = '42501';
    END IF;

    SELECT u.status INTO current_status
      FROM impacta.users u
     WHERE u.id = target_user_id AND u.deleted_at IS NULL
     FOR UPDATE;
    IF NOT FOUND THEN RETURN NULL; END IF;
    IF current_status IN ('deleted','pending_verification') THEN
        RAISE EXCEPTION 'This account cannot change to the selected status'
            USING ERRCODE = '23514';
    END IF;
    IF target_status = 'active' AND NOT EXISTS (
        SELECT 1 FROM impacta.user_credentials c
         WHERE c.user_id = target_user_id AND c.email_verified_at IS NOT NULL
    ) THEN
        RAISE EXCEPTION 'Email verification is required before reactivation'
            USING ERRCODE = '23514';
    END IF;

    UPDATE impacta.users
       SET status = target_status, suspended_until = NULL
     WHERE id = target_user_id;
    RETURN target_status;
END;
$$;

REVOKE ALL ON FUNCTION impacta.can_view_active_profile(UUID),
    impacta.get_admin_user_status(UUID),
    impacta.get_admin_user_status_counts(),
    impacta.set_admin_user_status(UUID, VARCHAR)
FROM PUBLIC, impacta_app, impacta_auth, impacta_media;
GRANT EXECUTE ON FUNCTION impacta.can_view_active_profile(UUID) TO impacta_app;
GRANT EXECUTE ON FUNCTION impacta.get_admin_user_status(UUID),
    impacta.get_admin_user_status_counts(),
    impacta.set_admin_user_status(UUID, VARCHAR)
TO impacta_app;

REVOKE SELECT (status) ON impacta.users FROM impacta_app;
REVOKE UPDATE (status, suspended_until) ON impacta.users FROM impacta_app;
GRANT SELECT (is_verified) ON impacta.users TO impacta_app;

COMMIT;
