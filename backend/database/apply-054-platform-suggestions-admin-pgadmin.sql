-- Executar no pgAdmin ligado a impacta_local como postgres.
-- Regista a mesma migração 054 usada pelo migrador da aplicação.
BEGIN;
ALTER TABLE impacta.administrative_audit_log
    DROP CONSTRAINT IF EXISTS administrative_audit_log_target_type_check;
ALTER TABLE impacta.administrative_audit_log
    ADD CONSTRAINT administrative_audit_log_target_type_check CHECK (
        target_type IN (
            'user','post','comment','community','report','institution','role',
            'announcement','game_question','job','job_application','job_report','suggestion'
        )
    );

CREATE TABLE IF NOT EXISTS impacta.platform_suggestions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES impacta.users(id) ON DELETE CASCADE,
    category VARCHAR(24) NOT NULL CHECK (category IN ('feature','improvement','bug','education','other')),
    title VARCHAR(160) NOT NULL CHECK (length(btrim(title)) BETWEEN 5 AND 160),
    description VARCHAR(3000) NOT NULL CHECK (length(btrim(description)) BETWEEN 20 AND 3000),
    status VARCHAR(16) NOT NULL DEFAULT 'new'
        CHECK (status IN ('new','in_review','accepted','rejected','implemented')),
    admin_note VARCHAR(2000) CHECK (admin_note IS NULL OR length(btrim(admin_note)) <= 2000),
    reviewed_by UUID REFERENCES impacta.users(id) ON DELETE SET NULL,
    reviewed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT ck_platform_suggestions_review_state CHECK (
        (status = 'new' AND reviewed_at IS NULL)
        OR (status <> 'new' AND reviewed_at IS NOT NULL)
    )
);

CREATE INDEX IF NOT EXISTS platform_suggestions_queue_idx
    ON impacta.platform_suggestions (status, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS platform_suggestions_user_idx
    ON impacta.platform_suggestions (user_id, created_at DESC, id DESC);

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = 'impacta.platform_suggestions'::regclass
           AND conname = 'platform_suggestions_pkey' AND contype = 'p'
    ) OR NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = 'impacta.platform_suggestions'::regclass
           AND conname = 'platform_suggestions_user_id_fkey' AND contype = 'f'
    ) OR NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = 'impacta.platform_suggestions'::regclass
           AND conname = 'ck_platform_suggestions_review_state' AND contype = 'c'
    ) THEN
        RAISE EXCEPTION 'Existing platform suggestions table does not match migration 054; no data was changed.';
    END IF;
END
$$;

ALTER TABLE impacta.platform_suggestions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_suggestions_read_own_or_admin ON impacta.platform_suggestions;
DROP POLICY IF EXISTS platform_suggestions_create_own ON impacta.platform_suggestions;
DROP POLICY IF EXISTS platform_suggestions_update_admin ON impacta.platform_suggestions;
CREATE POLICY platform_suggestions_read_own_or_admin ON impacta.platform_suggestions
    FOR SELECT TO impacta_app
    USING (user_id = impacta.current_request_user_id() OR impacta.has_privileged_role('admin'));
CREATE POLICY platform_suggestions_create_own ON impacta.platform_suggestions
    FOR INSERT TO impacta_app
    WITH CHECK (
        user_id = impacta.current_request_user_id()
        AND status = 'new' AND reviewed_by IS NULL AND reviewed_at IS NULL AND admin_note IS NULL
    );
CREATE POLICY platform_suggestions_update_admin ON impacta.platform_suggestions
    FOR UPDATE TO impacta_app
    USING (impacta.has_privileged_role('admin'))
    WITH CHECK (impacta.has_privileged_role('admin'));

REVOKE ALL ON TABLE impacta.platform_suggestions FROM PUBLIC;
GRANT SELECT (id, user_id, category, title, description, status, admin_note, reviewed_by,
    reviewed_at, created_at, updated_at) ON impacta.platform_suggestions TO impacta_app;
GRANT INSERT (user_id, category, title, description) ON impacta.platform_suggestions TO impacta_app;
GRANT UPDATE (status, admin_note, reviewed_by, reviewed_at, updated_at)
    ON impacta.platform_suggestions TO impacta_app;

COMMENT ON TABLE impacta.platform_suggestions IS
    'Sugestões submetidas por utilizadores e fila de análise da administração.';
COMMENT ON COLUMN impacta.platform_suggestions.admin_note IS
    'Resposta visível ao autor da sugestão.';

INSERT INTO public.impacta_schema_migrations (version, checksum)
VALUES ('054_platform_suggestions_admin_audit.sql', '98ee947e2b64615c47e49d75ead13fdce9e22f6cf10736f449fe2d26e6d6b52d')
ON CONFLICT (version) DO NOTHING;
DO $migration_registration$
DECLARE recorded_checksum text;
BEGIN
  SELECT btrim(checksum) INTO recorded_checksum
    FROM public.impacta_schema_migrations
   WHERE version = '054_platform_suggestions_admin_audit.sql';
  IF recorded_checksum IS DISTINCT FROM '98ee947e2b64615c47e49d75ead13fdce9e22f6cf10736f449fe2d26e6d6b52d' THEN
    RAISE EXCEPTION 'Migration 054 checksum mismatch; no migration was registered.';
  END IF;
END
$migration_registration$;
COMMIT;
