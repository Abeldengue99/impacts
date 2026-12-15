BEGIN;

-- O painel administrativo pode gerir o estado das contas sem expor credenciais.
DROP POLICY IF EXISTS users_admin_manage_status ON impacta.users;
CREATE POLICY users_admin_manage_status
    ON impacta.users
    FOR UPDATE TO impacta_app
    USING (impacta.has_privileged_role('admin'))
    WITH CHECK (impacta.has_privileged_role('admin'));

DROP POLICY IF EXISTS communities_admin_manage_status ON impacta.communities;
CREATE POLICY communities_admin_manage_status
    ON impacta.communities
    FOR UPDATE TO impacta_app
    USING (impacta.has_privileged_role('admin'))
    WITH CHECK (impacta.has_privileged_role('admin'));

DROP POLICY IF EXISTS community_memberships_admin_read ON impacta.community_memberships;
CREATE POLICY community_memberships_admin_read
    ON impacta.community_memberships
    FOR SELECT TO impacta_app
    USING (impacta.has_privileged_role('admin'));

DROP POLICY IF EXISTS institutions_admin_manage ON impacta.institutions;
CREATE POLICY institutions_admin_manage
    ON impacta.institutions
    FOR UPDATE TO impacta_app
    USING (impacta.has_privileged_role('admin'))
    WITH CHECK (impacta.has_privileged_role('admin'));

GRANT UPDATE (status, suspended_until) ON impacta.users TO impacta_app;
GRANT UPDATE (status) ON impacta.communities TO impacta_app;
GRANT UPDATE (is_active, is_verified) ON impacta.institutions TO impacta_app;

-- Os administradores só podem consultar a data de confirmação do correio
-- electrónico, nunca o endereço, o hash da palavra-passe ou os tokens de recuperação.
DROP POLICY IF EXISTS user_credentials_admin_verification_read ON impacta.user_credentials;
CREATE POLICY user_credentials_admin_verification_read
    ON impacta.user_credentials
    FOR SELECT TO impacta_app
    USING (impacta.has_privileged_role('admin'));
GRANT SELECT (user_id, email_verified_at) ON impacta.user_credentials TO impacta_app;

-- Atribui acesso administrativo ao proprietário designado da plataforma apenas
-- depois de a conta existir, estar activa e ter o correio electrónico confirmado.
DO $owner_admin$
DECLARE
    owner_id UUID;
BEGIN
    SELECT u.id INTO owner_id
      FROM impacta.users u
     WHERE u.handle = 'abel.dengue'
       AND u.status = 'active'
       AND u.deleted_at IS NULL
       AND EXISTS (
           SELECT 1 FROM impacta.user_credentials c
            WHERE c.user_id = u.id AND c.email_verified_at IS NOT NULL
       )
     LIMIT 1;

    IF owner_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM impacta.privileged_role_assignments r
         WHERE r.user_id = owner_id AND r.role = 'admin' AND r.revoked_at IS NULL
    ) THEN
        INSERT INTO impacta.privileged_role_assignments (user_id, role, granted_by)
        VALUES (owner_id, 'admin', owner_id);
    END IF;
END;
$owner_admin$;

COMMIT;
