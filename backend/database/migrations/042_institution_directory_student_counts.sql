BEGIN;

-- Reutiliza a função quando o esquema foi carregado pelo schema.sql, que pode
-- tê-la criado com outro proprietário. Em bases novas, cria-a e limita a execução
-- à função da API; nunca devolve dados individuais dos estudantes.
DO $migration$
BEGIN
    IF to_regprocedure('impacta.get_institution_directory()') IS NULL THEN
        EXECUTE $create_function$
            CREATE FUNCTION impacta.get_institution_directory()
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
                student_count BIGINT
            )
            LANGUAGE sql
            STABLE
            SECURITY DEFINER
            SET search_path = pg_catalog, impacta
            AS $institution_directory$
                SELECT i.id,
                       i.name,
                       i.acronym::TEXT,
                       i.country_code::TEXT,
                       i.city,
                       i.region,
                       i.category,
                       i.is_verified,
                       i.logo_media_id,
                       COUNT(u.id)::BIGINT
                  FROM impacta.institutions AS i
                  LEFT JOIN impacta.users AS u
                    ON u.institution_id = i.id
                   AND u.account_type = 'student'
                   AND u.status = 'active'
                   AND u.deleted_at IS NULL
                 WHERE i.is_active
                 GROUP BY i.id, i.name, i.acronym, i.country_code, i.city, i.region,
                          i.category, i.is_verified, i.logo_media_id
                 ORDER BY COUNT(u.id) DESC, i.name ASC, i.id ASC
            $institution_directory$
        $create_function$;

        EXECUTE 'REVOKE ALL ON FUNCTION impacta.get_institution_directory() FROM PUBLIC, impacta_auth, impacta_media';
        EXECUTE 'GRANT EXECUTE ON FUNCTION impacta.get_institution_directory() TO impacta_app';
    ELSIF NOT has_function_privilege('impacta_app', 'impacta.get_institution_directory()', 'EXECUTE') THEN
        RAISE EXCEPTION 'A função existente impacta.get_institution_directory() não concede execução à API.';
    END IF;
END
$migration$;

COMMIT;
