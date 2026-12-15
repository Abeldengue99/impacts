BEGIN;

ALTER TABLE impacta.administrative_audit_log
    DROP CONSTRAINT IF EXISTS administrative_audit_log_target_type_check;
ALTER TABLE impacta.administrative_audit_log
    ADD CONSTRAINT administrative_audit_log_target_type_check CHECK (
        target_type IN (
            'user','post','comment','community','report','institution','role','information',
            'announcement','game_question','job','job_application','job_report',
            'suggestion','testimonial'
        )
    );

CREATE TABLE IF NOT EXISTS impacta.user_testimonials (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL UNIQUE REFERENCES impacta.users(id) ON DELETE CASCADE,
    body VARCHAR(700) NOT NULL CHECK (length(btrim(body)) BETWEEN 30 AND 700),
    headline VARCHAR(120) CHECK (headline IS NULL OR length(btrim(headline)) <= 120),
    public_name_consent BOOLEAN NOT NULL DEFAULT FALSE CHECK (public_name_consent IS TRUE),
    status VARCHAR(16) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending','approved','rejected')),
    admin_note VARCHAR(1000) CHECK (admin_note IS NULL OR length(btrim(admin_note)) <= 1000),
    reviewed_by UUID REFERENCES impacta.users(id) ON DELETE SET NULL,
    reviewed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT ck_user_testimonials_review_state CHECK (
        (status = 'pending' AND reviewed_at IS NULL AND reviewed_by IS NULL)
        OR (status IN ('approved','rejected') AND reviewed_at IS NOT NULL)
    )
);

CREATE INDEX IF NOT EXISTS user_testimonials_public_idx
    ON impacta.user_testimonials (reviewed_at DESC, id DESC)
    WHERE status = 'approved' AND public_name_consent IS TRUE;
CREATE INDEX IF NOT EXISTS user_testimonials_queue_idx
    ON impacta.user_testimonials (status, created_at DESC, id DESC);

ALTER TABLE impacta.user_testimonials ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS user_testimonials_read_own_or_admin ON impacta.user_testimonials;
DROP POLICY IF EXISTS user_testimonials_insert_own ON impacta.user_testimonials;
DROP POLICY IF EXISTS user_testimonials_update_own_or_admin ON impacta.user_testimonials;
CREATE POLICY user_testimonials_read_own_or_admin ON impacta.user_testimonials
    FOR SELECT TO impacta_app
    USING (user_id = impacta.current_request_user_id() OR impacta.has_privileged_role('admin'));
CREATE POLICY user_testimonials_insert_own ON impacta.user_testimonials
    FOR INSERT TO impacta_app
    WITH CHECK (
        user_id = impacta.current_request_user_id()
        AND status = 'pending' AND public_name_consent IS TRUE
        AND admin_note IS NULL AND reviewed_by IS NULL AND reviewed_at IS NULL
    );
CREATE POLICY user_testimonials_update_own_or_admin ON impacta.user_testimonials
    FOR UPDATE TO impacta_app
    USING (user_id = impacta.current_request_user_id() OR impacta.has_privileged_role('admin'))
    WITH CHECK (
        impacta.has_privileged_role('admin')
        OR (
            user_id = impacta.current_request_user_id()
            AND status = 'pending' AND public_name_consent IS TRUE
            AND admin_note IS NULL AND reviewed_by IS NULL AND reviewed_at IS NULL
        )
    );

REVOKE ALL ON TABLE impacta.user_testimonials FROM PUBLIC;
GRANT SELECT (id, user_id, body, headline, public_name_consent, status, admin_note,
    reviewed_by, reviewed_at, created_at, updated_at) ON impacta.user_testimonials TO impacta_app;
GRANT INSERT (user_id, body, headline, public_name_consent)
    ON impacta.user_testimonials TO impacta_app;
GRANT UPDATE (body, headline, public_name_consent, status, admin_note, reviewed_by,
    reviewed_at, updated_at) ON impacta.user_testimonials TO impacta_app;
GRANT SELECT (status) ON impacta.users TO impacta_app;

CREATE OR REPLACE FUNCTION impacta.get_public_testimonials(requested_limit INTEGER DEFAULT 8)
RETURNS TABLE (
    id UUID,
    body TEXT,
    headline TEXT,
    author_name TEXT,
    created_at TIMESTAMPTZ
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = impacta, pg_temp
AS $function$
    SELECT testimonial.id,
           testimonial.body::TEXT,
           testimonial.headline::TEXT,
           user_profile.display_name::TEXT,
           testimonial.created_at
      FROM impacta.user_testimonials AS testimonial
      JOIN impacta.users AS user_profile ON user_profile.id = testimonial.user_id
     WHERE testimonial.status = 'approved'
       AND testimonial.public_name_consent IS TRUE
       AND user_profile.status = 'active'
       AND user_profile.deleted_at IS NULL
       AND user_profile.account_paused_at IS NULL
       AND user_profile.deletion_requested_at IS NULL
     ORDER BY testimonial.reviewed_at DESC, testimonial.created_at DESC, testimonial.id DESC
     LIMIT LEAST(GREATEST(COALESCE(requested_limit, 8), 1), 24)
$function$;

REVOKE ALL ON FUNCTION impacta.get_public_testimonials(INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION impacta.get_public_testimonials(INTEGER) TO impacta_app;

COMMENT ON TABLE impacta.user_testimonials IS
    'Um depoimento por conta ativa; só depoimentos aprovados e com consentimento são públicos.';
COMMENT ON COLUMN impacta.user_testimonials.public_name_consent IS
    'Consentimento explícito para mostrar o nome da conta junto do depoimento aprovado.';

COMMIT;
