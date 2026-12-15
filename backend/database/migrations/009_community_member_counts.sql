-- Disponibiliza o total agregado das comunidades visíveis sem expor ao cliente
-- da aplicação a identidade ou os registos de adesão de outros utilizadores.
CREATE FUNCTION impacta.community_active_member_count(target_community_id UUID)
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
       AND impacta.can_view_community(c.id)
       AND cm.status = 'active'
       AND cm.left_at IS NULL
       AND u.status = 'active'
       AND u.deleted_at IS NULL
$$;

COMMENT ON FUNCTION impacta.community_active_member_count(UUID) IS
    'Returns only the active member count for a community visible to the current request user.';

REVOKE ALL ON FUNCTION impacta.community_active_member_count(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION impacta.community_active_member_count(UUID) TO impacta_app;
