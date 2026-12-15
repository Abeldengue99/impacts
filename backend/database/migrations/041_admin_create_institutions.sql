BEGIN;

-- Permite a criação de instituições apenas a administradores autenticados.
DROP POLICY IF EXISTS institutions_admin_create ON impacta.institutions;
CREATE POLICY institutions_admin_create
    ON impacta.institutions
    FOR INSERT TO impacta_app
    WITH CHECK (impacta.has_privileged_role('admin'));

-- Limita a escrita às informações fornecidas pelo formulário administrativo.
GRANT INSERT (country_code, name, slug, acronym, city, region, category, website_url)
    ON impacta.institutions TO impacta_app;

COMMIT;
