BEGIN;

-- A migração 017 atribui o papel de administrador ao proprietário da plataforma
-- quando a conta já está activa e o correio electrónico foi confirmado. Actualiza
-- aqui a atribuição para bases em que essas condições só se cumpriram depois.
DO $owner_admin_reconcile$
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
$owner_admin_reconcile$;

COMMIT;
