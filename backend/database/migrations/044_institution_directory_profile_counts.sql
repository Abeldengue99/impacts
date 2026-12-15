BEGIN;

-- Devolve totais agregados de perfis activos por instituição. Inclui contas
-- associadas pelo identificador e nomes personalizados iguais ao nome ou à
-- sigla da instituição; não expõe dados de utilizadores.
CREATE FUNCTION impacta.get_institution_directory_profiles_v2()
RETURNS TABLE (
    institution_id UUID,
    name VARCHAR(255),
    acronym TEXT,
    country_code TEXT,
    city VARCHAR(120),
    region VARCHAR(120),
    category VARCHAR(30),
    is_verified BOOLEAN,
    logo_media_id UUID,
    profile_count BIGINT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $institution_directory_profiles$
    SELECT i.id,
           i.name,
           i.acronym::TEXT,
           i.country_code::TEXT,
           i.city,
           i.region,
           i.category,
           i.is_verified,
           i.logo_media_id,
           COUNT(DISTINCT u.id)::BIGINT
      FROM impacta.institutions AS i
      LEFT JOIN impacta.users AS u
        ON u.status = 'active'
       AND u.deleted_at IS NULL
       AND (
            u.institution_id = i.id
            OR (
                u.institution_id IS NULL
                AND NULLIF(BTRIM(u.custom_institution_name), '') IS NOT NULL
                AND LOWER(REGEXP_REPLACE(BTRIM(u.custom_institution_name), '\s+', ' ', 'g'))
                    IN (
                        LOWER(REGEXP_REPLACE(BTRIM(i.name), '\s+', ' ', 'g')),
                        LOWER(BTRIM(i.acronym))
                    )
            )
       )
     WHERE i.is_active
     GROUP BY i.id, i.name, i.acronym, i.country_code, i.city, i.region,
              i.category, i.is_verified, i.logo_media_id
     ORDER BY COUNT(DISTINCT u.id) DESC, i.name ASC, i.id ASC
$institution_directory_profiles$;

REVOKE ALL ON FUNCTION impacta.get_institution_directory_profiles_v2()
    FROM PUBLIC, impacta_auth, impacta_media;
GRANT EXECUTE ON FUNCTION impacta.get_institution_directory_profiles_v2()
    TO impacta_app;

COMMIT;
