BEGIN;

CREATE TABLE impacta.jobs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    created_by UUID NOT NULL REFERENCES impacta.users(id) ON DELETE RESTRICT,
    employer_name VARCHAR(180) NOT NULL CHECK (length(btrim(employer_name)) BETWEEN 2 AND 180),
    employer_website TEXT,
    employer_location VARCHAR(180),
    employer_verified BOOLEAN NOT NULL DEFAULT FALSE,
    employer_verified_at TIMESTAMPTZ,
    title VARCHAR(180) NOT NULL CHECK (length(btrim(title)) BETWEEN 3 AND 180),
    category VARCHAR(120) NOT NULL CHECK (length(btrim(category)) BETWEEN 2 AND 120),
    job_type VARCHAR(32) NOT NULL CHECK (job_type IN (
        'full_time', 'part_time', 'internship_professional', 'internship_curricular',
        'apprenticeship', 'volunteer'
    )),
    work_mode VARCHAR(16) NOT NULL CHECK (work_mode IN ('onsite', 'hybrid', 'remote')),
    city VARCHAR(120),
    province VARCHAR(120),
    description TEXT NOT NULL CHECK (length(btrim(description)) BETWEEN 30 AND 12000),
    requirements TEXT NOT NULL DEFAULT '' CHECK (length(requirements) <= 8000),
    compensation VARCHAR(180) NOT NULL CHECK (length(btrim(compensation)) BETWEEN 2 AND 180),
    internship_duration VARCHAR(120),
    application_method VARCHAR(12) NOT NULL DEFAULT 'internal' CHECK (application_method IN ('internal', 'external')),
    apply_url TEXT,
    application_deadline DATE NOT NULL,
    status VARCHAR(12) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'paused', 'closed')),
    published_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_jobs_external_url CHECK (
        (application_method = 'internal' AND apply_url IS NULL)
        OR (application_method = 'external' AND apply_url IS NOT NULL)
    ),
    CONSTRAINT ck_jobs_employer_verification CHECK (
        (employer_verified = FALSE AND employer_verified_at IS NULL)
        OR (employer_verified = TRUE AND employer_verified_at IS NOT NULL)
    ),
    CONSTRAINT ck_jobs_published_timestamp CHECK ((status = 'draft') OR published_at IS NOT NULL)
);

CREATE INDEX jobs_public_listing_idx
    ON impacta.jobs (published_at DESC, id DESC)
    WHERE status = 'published';
CREATE INDEX jobs_filter_idx
    ON impacta.jobs (job_type, work_mode, province, published_at DESC)
    WHERE status = 'published';

CREATE TABLE impacta.job_saved (
    job_id UUID NOT NULL REFERENCES impacta.jobs(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES impacta.users(id) ON DELETE CASCADE,
    saved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (job_id, user_id)
);
CREATE INDEX job_saved_user_idx ON impacta.job_saved (user_id, saved_at DESC);

CREATE TABLE impacta.job_applications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    job_id UUID NOT NULL REFERENCES impacta.jobs(id) ON DELETE RESTRICT,
    applicant_id UUID NOT NULL REFERENCES impacta.users(id) ON DELETE RESTRICT,
    application_method VARCHAR(12) NOT NULL CHECK (application_method IN ('internal', 'external')),
    candidate_name VARCHAR(150),
    candidate_email CITEXT,
    candidate_major VARCHAR(200),
    candidate_institution VARCHAR(180),
    cover_letter TEXT CHECK (length(cover_letter) <= 4000),
    resume_media_id UUID REFERENCES impacta.media_assets(id) ON DELETE SET NULL,
    status VARCHAR(16) NOT NULL DEFAULT 'applied'
        CHECK (status IN ('applied', 'under_review', 'interview', 'offer', 'rejected', 'withdrawn')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_job_applications_submission_data CHECK (
        (application_method = 'internal' AND candidate_name IS NOT NULL AND candidate_email IS NOT NULL)
        OR (application_method = 'external' AND candidate_name IS NULL AND candidate_email IS NULL
            AND candidate_major IS NULL AND candidate_institution IS NULL
            AND cover_letter IS NULL AND resume_media_id IS NULL)
    ),
    CONSTRAINT uq_job_applications_job_applicant UNIQUE (job_id, applicant_id)
);
CREATE INDEX job_applications_candidate_idx
    ON impacta.job_applications (applicant_id, created_at DESC);
CREATE INDEX job_applications_job_status_idx
    ON impacta.job_applications (job_id, status, created_at DESC);

CREATE TABLE impacta.job_reports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    job_id UUID NOT NULL REFERENCES impacta.jobs(id) ON DELETE RESTRICT,
    reporter_id UUID NOT NULL REFERENCES impacta.users(id) ON DELETE RESTRICT,
    reason VARCHAR(24) NOT NULL CHECK (reason IN ('fraud', 'inaccurate', 'discriminatory', 'broken_link', 'other')),
    description VARCHAR(2000),
    status VARCHAR(12) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'resolved', 'dismissed')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    reviewed_at TIMESTAMPTZ,
    reviewed_by UUID REFERENCES impacta.users(id) ON DELETE SET NULL,
    CONSTRAINT ck_job_reports_review CHECK (
        (status = 'pending' AND reviewed_at IS NULL AND reviewed_by IS NULL)
        OR (status <> 'pending' AND reviewed_at IS NOT NULL AND reviewed_by IS NOT NULL)
    ),
    CONSTRAINT uq_job_reports_reporter_job UNIQUE (job_id, reporter_id)
);
CREATE INDEX job_reports_pending_idx ON impacta.job_reports (created_at DESC) WHERE status = 'pending';

CREATE TRIGGER jobs_touch_updated_at
BEFORE UPDATE ON impacta.jobs
FOR EACH ROW EXECUTE FUNCTION impacta.touch_updated_at();
CREATE TRIGGER job_applications_touch_updated_at
BEFORE UPDATE ON impacta.job_applications
FOR EACH ROW EXECUTE FUNCTION impacta.touch_updated_at();

ALTER TABLE impacta.jobs ENABLE ROW LEVEL SECURITY;
CREATE POLICY jobs_read_published_or_admin ON impacta.jobs
    FOR SELECT TO impacta_app
    USING (
        (status = 'published' AND (application_deadline IS NULL OR application_deadline >= CURRENT_DATE))
        OR impacta.has_privileged_role('admin')
        OR EXISTS (
            SELECT 1 FROM impacta.job_applications a
             WHERE a.job_id = jobs.id AND a.applicant_id = impacta.current_request_user_id()
        )
        OR EXISTS (
            SELECT 1 FROM impacta.job_saved s
             WHERE s.job_id = jobs.id AND s.user_id = impacta.current_request_user_id()
        )
    );
CREATE POLICY jobs_create_admin ON impacta.jobs
    FOR INSERT TO impacta_app
    WITH CHECK (created_by = impacta.current_request_user_id() AND impacta.has_privileged_role('admin'));
CREATE POLICY jobs_update_admin ON impacta.jobs
    FOR UPDATE TO impacta_app
    USING (impacta.has_privileged_role('admin'))
    WITH CHECK (impacta.has_privileged_role('admin'));

ALTER TABLE impacta.job_saved ENABLE ROW LEVEL SECURITY;
CREATE POLICY job_saved_read_self ON impacta.job_saved
    FOR SELECT TO impacta_app
    USING (user_id = impacta.current_request_user_id());
CREATE POLICY job_saved_create_self ON impacta.job_saved
    FOR INSERT TO impacta_app
    WITH CHECK (
        user_id = impacta.current_request_user_id()
        AND EXISTS (
            SELECT 1 FROM impacta.jobs j
            WHERE j.id = job_id AND j.status = 'published'
              AND (j.application_deadline IS NULL OR j.application_deadline >= CURRENT_DATE)
        )
    );
CREATE POLICY job_saved_remove_self ON impacta.job_saved
    FOR DELETE TO impacta_app
    USING (user_id = impacta.current_request_user_id());

ALTER TABLE impacta.job_applications ENABLE ROW LEVEL SECURITY;
CREATE POLICY job_applications_read_candidate_or_admin ON impacta.job_applications
    FOR SELECT TO impacta_app
    USING (applicant_id = impacta.current_request_user_id() OR impacta.has_privileged_role('admin'));
CREATE POLICY job_applications_create_candidate ON impacta.job_applications
    FOR INSERT TO impacta_app
    WITH CHECK (
        applicant_id = impacta.current_request_user_id()
        AND status = 'applied'
        AND EXISTS (
            SELECT 1 FROM impacta.jobs j
            WHERE j.id = job_id AND j.status = 'published'
              AND (j.application_deadline IS NULL OR j.application_deadline >= CURRENT_DATE)
              AND j.application_method = job_applications.application_method
        )
        AND (application_method <> 'internal' OR resume_media_id IS NULL OR EXISTS (
            SELECT 1 FROM impacta.media_assets m
            WHERE m.id = resume_media_id AND m.uploaded_by = applicant_id
              AND m.status = 'ready' AND m.access_scope = 'private'
              AND m.requested_scope = 'private' AND m.mime_type = 'application/pdf'
              AND m.size_bytes <= 5242880
        ))
    );
CREATE POLICY job_applications_candidate_withdraw ON impacta.job_applications
    FOR UPDATE TO impacta_app
    USING (applicant_id = impacta.current_request_user_id())
    WITH CHECK (applicant_id = impacta.current_request_user_id() AND status = 'withdrawn');
CREATE POLICY job_applications_update_admin ON impacta.job_applications
    FOR UPDATE TO impacta_app
    USING (impacta.has_privileged_role('admin'))
    WITH CHECK (impacta.has_privileged_role('admin'));

ALTER TABLE impacta.job_reports ENABLE ROW LEVEL SECURITY;
CREATE POLICY job_reports_read_admin ON impacta.job_reports
    FOR SELECT TO impacta_app
    USING (impacta.has_privileged_role('admin'));
CREATE POLICY job_reports_create_self ON impacta.job_reports
    FOR INSERT TO impacta_app
    WITH CHECK (
        reporter_id = impacta.current_request_user_id()
        AND status = 'pending' AND reviewed_at IS NULL AND reviewed_by IS NULL
        AND EXISTS (SELECT 1 FROM impacta.jobs j WHERE j.id = job_id AND j.status = 'published')
    );
CREATE POLICY job_reports_review_admin ON impacta.job_reports
    FOR UPDATE TO impacta_app
    USING (impacta.has_privileged_role('admin'))
    WITH CHECK (impacta.has_privileged_role('admin'));

GRANT SELECT ON impacta.jobs TO impacta_app;
GRANT INSERT (created_by, employer_name, employer_website, employer_location, employer_verified,
    employer_verified_at, title, category, job_type, work_mode, city, province, description,
    requirements, compensation, internship_duration, application_method, apply_url,
    application_deadline, status, published_at) ON impacta.jobs TO impacta_app;
GRANT UPDATE (status) ON impacta.jobs TO impacta_app;

GRANT SELECT ON impacta.job_saved TO impacta_app;
GRANT INSERT (job_id, user_id) ON impacta.job_saved TO impacta_app;
GRANT DELETE ON impacta.job_saved TO impacta_app;

GRANT SELECT ON impacta.job_applications TO impacta_app;
GRANT INSERT (job_id, applicant_id, application_method, candidate_name, candidate_email,
    candidate_major, candidate_institution, cover_letter, resume_media_id, status)
    ON impacta.job_applications TO impacta_app;
GRANT UPDATE (status) ON impacta.job_applications TO impacta_app;

GRANT SELECT ON impacta.job_reports TO impacta_app;
GRANT INSERT (job_id, reporter_id, reason, description, status) ON impacta.job_reports TO impacta_app;
GRANT UPDATE (status, reviewed_at, reviewed_by) ON impacta.job_reports TO impacta_app;

CREATE FUNCTION impacta.get_job_application_resume(target_application_id UUID)
RETURNS TABLE (storage_key TEXT, original_filename VARCHAR(255), mime_type VARCHAR(120))
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
    SELECT m.storage_key, m.original_filename, m.mime_type
      FROM impacta.job_applications ja
      JOIN impacta.media_assets m ON m.id = ja.resume_media_id
     WHERE ja.id = target_application_id
       AND ja.application_method = 'internal'
       AND m.status = 'ready' AND m.access_scope = 'private'
       AND impacta.has_privileged_role('admin')
$$;
REVOKE ALL ON FUNCTION impacta.get_job_application_resume(UUID)
    FROM PUBLIC, impacta_auth, impacta_media;
GRANT EXECUTE ON FUNCTION impacta.get_job_application_resume(UUID) TO impacta_app;

COMMENT ON TABLE impacta.jobs IS 'Vagas e estágios aprovados pela administração, com publicação autenticada e prazo explícito.';
COMMENT ON TABLE impacta.job_applications IS 'Candidaturas privadas: apenas a pessoa candidata e a administração podem consultar os dados submetidos.';
COMMENT ON TABLE impacta.job_reports IS 'Denúncias privadas de vagas para análise administrativa.';

COMMIT;
