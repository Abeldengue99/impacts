BEGIN;

CREATE TABLE impacta.user_verification_requests (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id         UUID NOT NULL REFERENCES impacta.users(id) ON DELETE RESTRICT,
    status          VARCHAR(16) NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending','approved','rejected','withdrawn')),
    professional_url VARCHAR(500),
    submitted_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    reviewed_by     UUID REFERENCES impacta.users(id) ON DELETE SET NULL,
    reviewed_at     TIMESTAMPTZ,
    review_note     VARCHAR(1000),
    CONSTRAINT ck_user_verification_review CHECK (
        (status IN ('approved','rejected') AND reviewed_at IS NOT NULL)
        OR (status IN ('pending','withdrawn') AND reviewed_at IS NULL)
    ),
    CONSTRAINT ck_user_verification_url CHECK (
        professional_url IS NULL OR professional_url ~* '^https?://'
    )
);

CREATE UNIQUE INDEX user_verification_one_pending_idx
    ON impacta.user_verification_requests(user_id) WHERE status = 'pending';
CREATE INDEX user_verification_queue_idx
    ON impacta.user_verification_requests(submitted_at, id) WHERE status = 'pending';
CREATE INDEX user_verification_owner_idx
    ON impacta.user_verification_requests(user_id, submitted_at DESC, id DESC);

CREATE TABLE impacta.user_verification_documents (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    request_id      UUID NOT NULL REFERENCES impacta.user_verification_requests(id) ON DELETE CASCADE,
    media_asset_id  UUID NOT NULL REFERENCES impacta.media_assets(id) ON DELETE RESTRICT,
    document_type   VARCHAR(20) NOT NULL
                    CHECK (document_type IN ('identity','cv','certificate')),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (request_id, media_asset_id)
);
CREATE INDEX user_verification_documents_request_idx
    ON impacta.user_verification_documents(request_id, document_type);

ALTER TABLE impacta.user_verification_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY user_verification_request_read_owner_admin
    ON impacta.user_verification_requests FOR SELECT TO impacta_app
    USING (user_id = impacta.current_request_user_id() OR impacta.has_privileged_role('admin'));
CREATE POLICY user_verification_request_submit_self
    ON impacta.user_verification_requests FOR INSERT TO impacta_app
    WITH CHECK (
        user_id = impacta.current_request_user_id()
        AND status = 'pending' AND reviewed_by IS NULL AND reviewed_at IS NULL
        AND NOT EXISTS (
            SELECT 1 FROM impacta.users u WHERE u.id = user_id AND u.is_verified
        )
    );
CREATE POLICY user_verification_request_review_admin
    ON impacta.user_verification_requests FOR UPDATE TO impacta_app
    USING (impacta.has_privileged_role('admin'))
    WITH CHECK (impacta.has_privileged_role('admin'));

ALTER TABLE impacta.user_verification_documents ENABLE ROW LEVEL SECURITY;
CREATE POLICY user_verification_documents_read_owner_admin
    ON impacta.user_verification_documents FOR SELECT TO impacta_app
    USING (
        EXISTS (
            SELECT 1 FROM impacta.user_verification_requests r
             WHERE r.id = request_id
               AND (r.user_id = impacta.current_request_user_id() OR impacta.has_privileged_role('admin'))
        )
    );
CREATE POLICY user_verification_documents_submit_self
    ON impacta.user_verification_documents FOR INSERT TO impacta_app
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM impacta.user_verification_requests r
             WHERE r.id = request_id AND r.user_id = impacta.current_request_user_id()
               AND r.status = 'pending'
        )
        AND EXISTS (
            SELECT 1 FROM impacta.media_assets m
             WHERE m.id = media_asset_id AND m.uploaded_by = impacta.current_request_user_id()
               AND m.status = 'ready' AND m.access_scope = 'private'
        )
    );

-- Os anexos ficam privados; a equipa administrativa só os pode abrir depois de estarem ligados a uma candidatura.
DROP POLICY IF EXISTS media_ready_or_authorized_read ON impacta.media_assets;
CREATE POLICY media_ready_or_authorized_read ON impacta.media_assets
    FOR SELECT TO impacta_app
    USING (
        uploaded_by = impacta.current_request_user_id()
        OR (status = 'ready' AND access_scope = 'public')
        OR (
            status = 'ready' AND access_scope = 'conversation'
            AND EXISTS (
                SELECT 1 FROM impacta.messages m
                 WHERE m.attachment_asset_id = media_assets.id
                   AND impacta.is_active_conversation_participant(m.conversation_id)
            )
        )
        OR (
            status = 'ready' AND access_scope = 'post'
            AND EXISTS (
                SELECT 1 FROM impacta.post_media pm JOIN impacta.posts p ON p.id = pm.post_id
                 WHERE pm.media_asset_id = media_assets.id AND impacta.can_view_post(p.id)
            )
        )
        OR (
            status = 'ready' AND access_scope = 'community'
            AND EXISTS (
                SELECT 1 FROM impacta.communities c
                 WHERE c.banner_media_id = media_assets.id AND impacta.can_view_community(c.id)
            )
        )
        OR (
            access_scope = 'private'
            AND (
                ((impacta.has_privileged_role('moderator') OR impacta.has_privileged_role('admin'))
                 AND EXISTS (SELECT 1 FROM impacta.institution_verification_requests vr WHERE vr.evidence_media_id = media_assets.id))
                OR (impacta.has_privileged_role('admin')
                    AND EXISTS (SELECT 1 FROM impacta.user_verification_documents vd WHERE vd.media_asset_id = media_assets.id))
            )
        )
    );

CREATE OR REPLACE FUNCTION impacta.get_media_storage_key(target_asset_id UUID)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
    SELECT m.storage_key
      FROM impacta.media_assets m
     WHERE m.id = target_asset_id AND m.status = 'ready'
       AND (
           m.uploaded_by = impacta.current_request_user_id()
           OR m.access_scope = 'public'
           OR (m.access_scope = 'conversation' AND EXISTS (
               SELECT 1 FROM impacta.messages msg
                WHERE msg.attachment_asset_id = m.id
                  AND impacta.is_active_conversation_participant(msg.conversation_id)
           ))
           OR (m.access_scope = 'post' AND EXISTS (
               SELECT 1 FROM impacta.post_media pm JOIN impacta.posts p ON p.id = pm.post_id
                WHERE pm.media_asset_id = m.id AND impacta.can_view_post(p.id)
           ))
           OR (m.access_scope = 'community' AND EXISTS (
               SELECT 1 FROM impacta.communities c
                WHERE c.banner_media_id = m.id AND impacta.can_view_community(c.id)
           ))
           OR (m.access_scope = 'private' AND (
               ((impacta.has_privileged_role('moderator') OR impacta.has_privileged_role('admin'))
                AND EXISTS (SELECT 1 FROM impacta.institution_verification_requests vr WHERE vr.evidence_media_id = m.id))
               OR (impacta.has_privileged_role('admin')
                   AND EXISTS (SELECT 1 FROM impacta.user_verification_documents vd WHERE vd.media_asset_id = m.id))
           ))
       )
$$;

ALTER TABLE impacta.notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE impacta.notifications ADD CONSTRAINT notifications_type_check CHECK (
    type IN ('like','comment','follow','mention','community_invite','post_shared','new_message',
             'system','achievement','report_update','verification_update')
);

CREATE FUNCTION impacta.notify_user_verification_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
BEGIN
    INSERT INTO impacta.notifications (user_id, actor_id, type, entity_type, entity_id, payload)
    VALUES (
        NEW.id,
        impacta.current_request_user_id(),
        'verification_update', 'user', NEW.id,
        jsonb_build_object('status', CASE WHEN NEW.is_verified THEN 'approved' ELSE 'revoked' END)
    );
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION impacta.notify_user_verification_change() FROM PUBLIC, impacta_app, impacta_auth, impacta_media;
CREATE TRIGGER users_notify_verification_change
AFTER UPDATE OF is_verified ON impacta.users
FOR EACH ROW WHEN (OLD.is_verified IS DISTINCT FROM NEW.is_verified)
EXECUTE FUNCTION impacta.notify_user_verification_change();

CREATE FUNCTION impacta.notify_user_verification_rejection()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
BEGIN
    IF NEW.status = 'rejected' AND OLD.status IS DISTINCT FROM NEW.status THEN
        INSERT INTO impacta.notifications (user_id, actor_id, type, entity_type, entity_id, payload)
        VALUES (NEW.user_id, NEW.reviewed_by, 'verification_update', 'user', NEW.user_id,
                jsonb_build_object('status', 'rejected', 'note', COALESCE(NEW.review_note, '')));
    END IF;
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION impacta.notify_user_verification_rejection() FROM PUBLIC, impacta_app, impacta_auth, impacta_media;
CREATE TRIGGER user_verification_requests_notify_rejection
AFTER UPDATE OF status ON impacta.user_verification_requests
FOR EACH ROW EXECUTE FUNCTION impacta.notify_user_verification_rejection();

GRANT SELECT, INSERT ON impacta.user_verification_requests TO impacta_app;
GRANT UPDATE (status, reviewed_by, reviewed_at, review_note) ON impacta.user_verification_requests TO impacta_app;
GRANT SELECT, INSERT ON impacta.user_verification_documents TO impacta_app;
GRANT UPDATE (is_verified) ON impacta.users TO impacta_app;
GRANT EXECUTE ON FUNCTION impacta.notify_user_verification_change() TO impacta_app;
GRANT EXECUTE ON FUNCTION impacta.notify_user_verification_rejection() TO impacta_app;

COMMIT;
