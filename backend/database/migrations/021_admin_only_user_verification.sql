BEGIN;

CREATE FUNCTION impacta.set_user_verification_status(target_user_id UUID, target_verified BOOLEAN)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
DECLARE
    changed BOOLEAN := FALSE;
BEGIN
    IF NOT impacta.has_privileged_role('admin') THEN
        RAISE EXCEPTION 'Only administrators can change user verification status'
            USING ERRCODE = '42501';
    END IF;

    UPDATE impacta.users
       SET is_verified = target_verified
     WHERE id = target_user_id
     RETURNING TRUE INTO changed;

    RETURN COALESCE(changed, FALSE);
END;
$$;
REVOKE ALL ON FUNCTION impacta.set_user_verification_status(UUID, BOOLEAN)
    FROM PUBLIC, impacta_app, impacta_auth, impacta_media;
GRANT EXECUTE ON FUNCTION impacta.set_user_verification_status(UUID, BOOLEAN)
    TO impacta_app;

-- A API pode consultar o estado público do selo, mas só a função protegida o pode alterar.
REVOKE UPDATE (is_verified) ON impacta.users FROM impacta_app;

COMMIT;
