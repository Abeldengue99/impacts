BEGIN;

CREATE OR REPLACE FUNCTION impacta.get_top_student_institutions()
RETURNS TABLE (
    institution_id UUID,
    name VARCHAR(255),
    acronym TEXT,
    student_count BIGINT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
    SELECT i.id,
           i.name,
           i.acronym::TEXT,
           COUNT(u.id)::BIGINT
      FROM impacta.institutions AS i
      JOIN impacta.users AS u ON u.institution_id = i.id
     WHERE i.is_active
       AND u.account_type = 'student'
       AND u.status = 'active'
       AND u.deleted_at IS NULL
     GROUP BY i.id, i.name, i.acronym
     ORDER BY COUNT(u.id) DESC, i.name ASC, i.id ASC
     LIMIT 5
$$;

REVOKE ALL ON FUNCTION impacta.get_top_student_institutions()
    FROM PUBLIC, impacta_auth, impacta_media;
GRANT EXECUTE ON FUNCTION impacta.get_top_student_institutions()
    TO impacta_app;

COMMIT;
