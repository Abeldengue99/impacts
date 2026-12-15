BEGIN;

-- Ordena as instituições dos perfis activos, incluindo nomes personalizados e
-- tipos de conta que não sejam de estudante. Assim, o feed continua útil antes
-- de os estudantes aderirem à comunidade.
CREATE OR REPLACE FUNCTION impacta.get_top_active_institutions()
RETURNS TABLE (
    institution_id UUID,
    name VARCHAR(255),
    acronym TEXT,
    member_count BIGINT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
    WITH active_members AS (
        SELECT u.institution_id,
               i.name AS institution_name,
               i.acronym::TEXT AS institution_acronym,
               NULLIF(BTRIM(u.custom_institution_name), '') AS custom_name,
               LOWER(BTRIM(COALESCE(i.name, NULLIF(BTRIM(u.custom_institution_name), '')))) AS normalized_name
          FROM impacta.users u
          LEFT JOIN impacta.institutions i ON i.id = u.institution_id AND i.is_active
         WHERE u.status = 'active'
           AND u.deleted_at IS NULL
    ), grouped_institutions AS (
        SELECT (ARRAY_AGG(institution_id ORDER BY institution_id)
                    FILTER (WHERE institution_id IS NOT NULL))[1] AS institution_id,
               COALESCE(MIN(institution_name), MIN(custom_name))::VARCHAR(255) AS name,
               COALESCE(MIN(institution_acronym), '') AS acronym,
               COUNT(*)::BIGINT AS member_count
          FROM active_members
         WHERE normalized_name IS NOT NULL
           AND normalized_name <> ''
         GROUP BY normalized_name
    )
    SELECT institution_id, name, acronym, member_count
      FROM grouped_institutions
     ORDER BY member_count DESC, name ASC
     LIMIT 5
$$;

REVOKE ALL ON FUNCTION impacta.get_top_active_institutions()
    FROM PUBLIC, impacta_auth, impacta_media;
GRANT EXECUTE ON FUNCTION impacta.get_top_active_institutions()
    TO impacta_app;

COMMIT;
