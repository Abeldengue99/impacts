BEGIN;

-- As comunidades privadas aparecem na descoberta, mas as publicações e o chat
-- continuam protegidos pela verificação de adesão activa.
DROP POLICY IF EXISTS communities_visible_to_member_or_public ON impacta.communities;
CREATE POLICY communities_visible_to_member_or_public ON impacta.communities
    FOR SELECT TO impacta_app
    USING (
        (status = 'active' AND deleted_at IS NULL)
        OR created_by = impacta.current_request_user_id()
        OR impacta.is_community_manager(id)
        OR impacta.has_privileged_role('moderator')
        OR impacta.has_privileged_role('admin')
    );

-- O total de membros activos é um dado agregado da descoberta; mostra o número
-- sem revelar a identidade dos membros.
CREATE OR REPLACE FUNCTION impacta.community_active_member_count(target_community_id UUID)
RETURNS BIGINT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
    SELECT COUNT(*)::BIGINT
      FROM impacta.communities c
      JOIN impacta.community_memberships cm ON cm.community_id = c.id
      JOIN impacta.users u ON u.id = cm.user_id
     WHERE c.id = target_community_id
       AND c.status = 'active'
       AND c.deleted_at IS NULL
       AND cm.status = 'active'
       AND cm.left_at IS NULL
       AND u.status = 'active'
       AND u.deleted_at IS NULL
$$;

COMMENT ON FUNCTION impacta.community_active_member_count(UUID) IS
    'Returns only an aggregate active member count for an active community.';

-- Um utilizador sem adesão pode pedir entrada numa comunidade privada, mas não
-- pode criar directamente uma adesão activa.
CREATE POLICY community_memberships_request_private ON impacta.community_memberships
    FOR INSERT TO impacta_app
    WITH CHECK (
        user_id = impacta.current_request_user_id()
        AND role = 'member'
        AND status = 'pending'
        AND invited_by IS NULL
        AND EXISTS (
            SELECT 1 FROM impacta.communities c
            WHERE c.id = community_id
              AND c.status = 'active'
              AND c.deleted_at IS NULL
              AND c.visibility = 'private'
        )
    );

-- Os gestores da comunidade podem aprovar ou rejeitar pedidos. Cada candidato
-- pode gerir o próprio pedido; as transições permitidas são verificadas abaixo.
DROP POLICY IF EXISTS community_memberships_change_notifications ON impacta.community_memberships;
CREATE POLICY community_memberships_change_notifications ON impacta.community_memberships
    FOR UPDATE TO impacta_app
    USING (
        user_id = impacta.current_request_user_id()
        OR impacta.is_community_manager(community_id)
    )
    WITH CHECK (
        user_id = impacta.current_request_user_id()
        OR impacta.is_community_manager(community_id)
    );

CREATE OR REPLACE FUNCTION impacta.enforce_community_membership_transition()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
DECLARE
    manager_allowed BOOLEAN;
BEGIN
    manager_allowed := impacta.is_community_manager(OLD.community_id);

    IF NEW.role IS DISTINCT FROM OLD.role AND NOT manager_allowed THEN
        RAISE EXCEPTION 'Membership roles require a manager action' USING ERRCODE = '42501';
    END IF;

    IF NEW.status IS DISTINCT FROM OLD.status AND NOT manager_allowed
       AND NOT (
           OLD.user_id = impacta.current_request_user_id()
           AND OLD.status IN ('pending','active') AND NEW.status = 'left'
       ) AND NOT (
           OLD.user_id = impacta.current_request_user_id()
           AND OLD.status = 'left' AND NEW.status IN ('pending','active')
           AND NEW.role = 'member' AND NEW.left_at IS NULL
           AND EXISTS (
               SELECT 1 FROM impacta.communities c
               WHERE c.id = OLD.community_id
                 AND c.status = 'active' AND c.deleted_at IS NULL
                 AND (
                     (NEW.status = 'pending' AND c.visibility = 'private')
                     OR (NEW.status = 'active' AND c.visibility = 'public')
                 )
           )
       ) AND NOT (
           OLD.user_id = impacta.current_request_user_id()
           AND OLD.status = 'pending' AND NEW.status = 'active'
           AND NEW.left_at IS NULL
           AND EXISTS (
               SELECT 1 FROM impacta.communities c
               WHERE c.id = OLD.community_id
                 AND c.status = 'active' AND c.deleted_at IS NULL
                 AND c.visibility = 'public'
           )
       ) THEN
        RAISE EXCEPTION 'Invalid membership status transition' USING ERRCODE = '42501';
    END IF;

    IF NEW.left_at IS DISTINCT FROM OLD.left_at AND NOT manager_allowed THEN
        IF OLD.user_id = impacta.current_request_user_id()
           AND OLD.status IN ('pending','active') AND NEW.status = 'left'
           AND NEW.left_at IS NOT NULL THEN
            NEW.left_at := CURRENT_TIMESTAMP;
        ELSIF OLD.user_id = impacta.current_request_user_id()
              AND OLD.status = 'left' AND NEW.status IN ('pending','active')
              AND NEW.left_at IS NULL AND NEW.role = 'member'
              AND EXISTS (
                  SELECT 1 FROM impacta.communities c
                  WHERE c.id = OLD.community_id
                    AND c.status = 'active' AND c.deleted_at IS NULL
                    AND ((NEW.status = 'pending' AND c.visibility = 'private')
                         OR (NEW.status = 'active' AND c.visibility = 'public'))
              ) THEN
            NULL;
        ELSE
            RAISE EXCEPTION 'Only a community manager can change membership leave time' USING ERRCODE = '42501';
        END IF;
    ELSIF OLD.status IN ('pending','active') AND NEW.status = 'left' AND NOT manager_allowed THEN
        NEW.left_at := CURRENT_TIMESTAMP;
    END IF;

    RETURN NEW;
END;
$$;

COMMIT;
