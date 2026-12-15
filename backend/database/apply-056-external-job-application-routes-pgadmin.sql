-- Executar no pgAdmin ligado a impacta_local como postgres.
-- Limita candidaturas internas a vagas da Impactaao e adiciona contacto directo para outras entidades.
BEGIN;

ALTER TABLE impacta.jobs
    ADD COLUMN IF NOT EXISTS apply_email VARCHAR(254);
ALTER TABLE impacta.jobs
    ALTER COLUMN application_method SET DEFAULT 'external';

ALTER TABLE impacta.jobs
    DROP CONSTRAINT IF EXISTS ck_jobs_external_url;
ALTER TABLE impacta.jobs
    DROP CONSTRAINT IF EXISTS ck_jobs_application_route;
ALTER TABLE impacta.jobs
    DROP CONSTRAINT IF EXISTS ck_jobs_application_email;
ALTER TABLE impacta.jobs
    DROP CONSTRAINT IF EXISTS ck_jobs_internal_application_owner;

UPDATE impacta.jobs
   SET apply_email = COALESCE(
           apply_email,
           lower(substring(description FROM '([[:alnum:]._%+-]+@[[:alnum:].-]+\.[[:alpha:]]{2,})')),
           lower(substring(requirements FROM '([[:alnum:]._%+-]+@[[:alnum:].-]+\.[[:alpha:]]{2,})'))
       ),
       apply_url = COALESCE(
           apply_url,
           CASE WHEN employer_website ~* '^https://' THEN employer_website END
       ),
       application_method = 'external',
       status = CASE
           WHEN status = 'published'
            AND COALESCE(apply_url, CASE WHEN employer_website ~* '^https://' THEN employer_website END) IS NULL
            AND COALESCE(
                apply_email,
                lower(substring(description FROM '([[:alnum:]._%+-]+@[[:alnum:].-]+\.[[:alpha:]]{2,})')),
                lower(substring(requirements FROM '([[:alnum:]._%+-]+@[[:alnum:].-]+\.[[:alpha:]]{2,})'))
            ) IS NULL
           THEN 'paused'
           ELSE status
       END
 WHERE application_method = 'internal'
   AND lower(btrim(employer_name)) <> 'impactaao';

ALTER TABLE impacta.jobs
    ADD CONSTRAINT ck_jobs_application_route CHECK (
        (application_method = 'internal' AND lower(btrim(employer_name)) = 'impactaao'
            AND apply_url IS NULL AND apply_email IS NULL)
        OR application_method = 'external'
    );
ALTER TABLE impacta.jobs
    ADD CONSTRAINT ck_jobs_application_email CHECK (
        apply_email IS NULL OR (
            length(apply_email) BETWEEN 6 AND 254
            AND apply_email = lower(btrim(apply_email))
            AND apply_email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
        )
    );

DROP POLICY IF EXISTS job_applications_create_candidate ON impacta.job_applications;
CREATE POLICY job_applications_create_candidate ON impacta.job_applications
    FOR INSERT TO impacta_app
    WITH CHECK (
        applicant_id = impacta.current_request_user_id()
        AND status = 'applied'
        AND application_method = 'internal'
        AND EXISTS (
            SELECT 1 FROM impacta.jobs j
            WHERE j.id = job_id AND j.status = 'published'
              AND (j.application_deadline IS NULL OR j.application_deadline >= CURRENT_DATE)
              AND j.application_method = 'internal'
              AND lower(btrim(j.employer_name)) = 'impactaao'
        )
        AND (resume_media_id IS NULL OR EXISTS (
            SELECT 1 FROM impacta.media_assets m
            WHERE m.id = resume_media_id AND m.uploaded_by = applicant_id
              AND m.status = 'ready' AND m.access_scope = 'private'
              AND m.requested_scope = 'private' AND m.mime_type = 'application/pdf'
              AND m.size_bytes <= 5242880
        ))
    );

GRANT INSERT (apply_email) ON impacta.jobs TO impacta_app;
COMMENT ON COLUMN impacta.jobs.apply_email IS
    'Email of the recruiting entity for direct external applications; internal applications are reserved for Impactaao.';

INSERT INTO public.impacta_schema_migrations (version, checksum)
VALUES ('056_external_job_application_routes.sql', '285173972b10abee6f6e529d8cf4689dca4aeb531c9b100d0e39bfc975c585a2')
ON CONFLICT (version) DO NOTHING;
DO $migration_registration$
DECLARE recorded_checksum text;
BEGIN
  SELECT btrim(checksum) INTO recorded_checksum
    FROM public.impacta_schema_migrations
   WHERE version = '056_external_job_application_routes.sql';
  IF recorded_checksum IS DISTINCT FROM '285173972b10abee6f6e529d8cf4689dca4aeb531c9b100d0e39bfc975c585a2' THEN
    RAISE EXCEPTION 'Migration 056 checksum mismatch; no migration was registered.';
  END IF;
END
$migration_registration$;
COMMIT;
