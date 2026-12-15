BEGIN;

CREATE TABLE IF NOT EXISTS impacta.platform_announcements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title VARCHAR(160) NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 160),
    body VARCHAR(3000) NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 3000),
    details TEXT NOT NULL DEFAULT '' CHECK (length(details) <= 12000),
    image_url TEXT NOT NULL DEFAULT '' CHECK (length(image_url) <= 2048),
    cta_label VARCHAR(80) NOT NULL DEFAULT '' CHECK (length(cta_label) <= 80),
    cta_url TEXT NOT NULL DEFAULT '' CHECK (length(cta_url) <= 2048),
    status VARCHAR(16) NOT NULL DEFAULT 'draft'
        CHECK (status IN ('draft', 'published', 'archived')),
    starts_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ends_at TIMESTAMPTZ,
    sort_order INTEGER NOT NULL DEFAULT 0 CHECK (sort_order BETWEEN -10000 AND 10000),
    created_by UUID REFERENCES impacta.users(id) ON DELETE SET NULL,
    updated_by UUID REFERENCES impacta.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT platform_announcements_schedule_check
        CHECK (ends_at IS NULL OR ends_at > starts_at),
    CONSTRAINT platform_announcements_cta_pair_check
        CHECK ((cta_label = '') = (cta_url = ''))
);

CREATE INDEX IF NOT EXISTS platform_announcements_live_idx
    ON impacta.platform_announcements (sort_order, starts_at, created_at DESC)
    WHERE status = 'published';

ALTER TABLE impacta.platform_announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE impacta.platform_announcements FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS platform_announcements_read_live ON impacta.platform_announcements;
CREATE POLICY platform_announcements_read_live
    ON impacta.platform_announcements
    FOR SELECT TO impacta_app
    USING (
        (status = 'published' AND starts_at <= NOW() AND (ends_at IS NULL OR ends_at > NOW()))
        OR impacta.has_privileged_role('admin')
    );

DROP POLICY IF EXISTS platform_announcements_admin_insert ON impacta.platform_announcements;
CREATE POLICY platform_announcements_admin_insert
    ON impacta.platform_announcements
    FOR INSERT TO impacta_app
    WITH CHECK (impacta.has_privileged_role('admin'));

DROP POLICY IF EXISTS platform_announcements_admin_update ON impacta.platform_announcements;
CREATE POLICY platform_announcements_admin_update
    ON impacta.platform_announcements
    FOR UPDATE TO impacta_app
    USING (impacta.has_privileged_role('admin'))
    WITH CHECK (impacta.has_privileged_role('admin'));

DROP POLICY IF EXISTS platform_announcements_admin_delete ON impacta.platform_announcements;
CREATE POLICY platform_announcements_admin_delete
    ON impacta.platform_announcements
    FOR DELETE TO impacta_app
    USING (impacta.has_privileged_role('admin'));

GRANT SELECT (
    id, title, body, details, image_url, cta_label, cta_url, status,
    starts_at, ends_at, sort_order, created_by, updated_by, created_at, updated_at
) ON impacta.platform_announcements TO impacta_app;
GRANT INSERT (
    title, body, details, image_url, cta_label, cta_url, status,
    starts_at, ends_at, sort_order, created_by, updated_by
) ON impacta.platform_announcements TO impacta_app;
GRANT UPDATE (
    title, body, details, image_url, cta_label, cta_url, status,
    starts_at, ends_at, sort_order, updated_by, updated_at
) ON impacta.platform_announcements TO impacta_app;
GRANT DELETE ON impacta.platform_announcements TO impacta_app;

COMMIT;
