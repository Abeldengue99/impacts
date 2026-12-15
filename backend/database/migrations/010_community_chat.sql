BEGIN;

-- O chat da comunidade fica separado das conversas directas e dos grupos privados.
CREATE TABLE impacta.community_chat_settings (
    community_id UUID PRIMARY KEY REFERENCES impacta.communities(id) ON DELETE CASCADE,
    created_by UUID REFERENCES impacta.users(id) ON DELETE SET NULL,
    chat_open BOOLEAN NOT NULL DEFAULT TRUE,
    closed_by UUID REFERENCES impacta.users(id) ON DELETE SET NULL,
    closed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE impacta.community_chat_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    community_id UUID NOT NULL REFERENCES impacta.community_chat_settings(community_id) ON DELETE CASCADE,
    sender_id UUID NOT NULL REFERENCES impacta.users(id) ON DELETE RESTRICT,
    body VARCHAR(10000),
    attachment_asset_id UUID REFERENCES impacta.media_assets(id) ON DELETE RESTRICT,
    reply_to_message_id UUID,
    is_pinned BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    edited_at TIMESTAMPTZ,
    deleted_at TIMESTAMPTZ,
    CONSTRAINT uq_community_chat_message_community_id UNIQUE (community_id, id),
    CONSTRAINT fk_community_chat_reply_same_chat
        FOREIGN KEY (community_id, reply_to_message_id)
        REFERENCES impacta.community_chat_messages(community_id, id),
    CONSTRAINT ck_community_chat_message_content CHECK (
        (body IS NOT NULL AND length(btrim(body)) BETWEEN 1 AND 10000)
        OR attachment_asset_id IS NOT NULL
    )
);

CREATE INDEX community_chat_messages_order_idx
    ON impacta.community_chat_messages(community_id, created_at DESC, id DESC)
    WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX community_chat_one_pin_idx
    ON impacta.community_chat_messages(community_id)
    WHERE is_pinned AND deleted_at IS NULL;

CREATE TABLE impacta.community_chat_preferences (
    community_id UUID NOT NULL REFERENCES impacta.community_chat_settings(community_id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES impacta.users(id) ON DELETE CASCADE,
    muted BOOLEAN NOT NULL DEFAULT FALSE,
    last_read_at TIMESTAMPTZ,
    PRIMARY KEY (community_id, user_id)
);

CREATE TABLE impacta.community_chat_reactions (
    community_id UUID NOT NULL,
    message_id UUID NOT NULL,
    user_id UUID NOT NULL REFERENCES impacta.users(id) ON DELETE CASCADE,
    emoji VARCHAR(8) NOT NULL CHECK (emoji IN ('👍','❤️','😂','👏','💡')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (message_id, user_id, emoji),
    FOREIGN KEY (community_id, message_id)
        REFERENCES impacta.community_chat_messages(community_id, id) ON DELETE CASCADE
);
CREATE INDEX community_chat_reactions_message_idx
    ON impacta.community_chat_reactions(community_id, message_id);

CREATE FUNCTION impacta.enforce_community_chat_pin()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
BEGIN
    IF NEW.is_pinned IS DISTINCT FROM OLD.is_pinned
       AND NOT impacta.is_community_manager(OLD.community_id) THEN
        RAISE EXCEPTION 'Only a community manager can pin chat messages' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION impacta.enforce_community_chat_pin() FROM PUBLIC;
CREATE TRIGGER community_chat_pin_guard
BEFORE UPDATE OF is_pinned ON impacta.community_chat_messages
FOR EACH ROW EXECUTE FUNCTION impacta.enforce_community_chat_pin();

CREATE FUNCTION impacta.get_community_chat_media_file(target_community_id UUID, target_asset_id UUID)
RETURNS TABLE(storage_key TEXT, mime_type VARCHAR(120), original_filename VARCHAR(255), size_bytes BIGINT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
    SELECT media.storage_key, media.mime_type, media.original_filename, media.size_bytes
      FROM impacta.media_assets media
     WHERE media.id = target_asset_id
       AND media.status = 'ready'
       AND media.deleted_at IS NULL
       AND media.requested_scope = 'post'
       AND media.access_scope = 'post'
       AND EXISTS (
           SELECT 1
             FROM impacta.community_chat_messages message
            WHERE message.community_id = target_community_id
              AND message.attachment_asset_id = media.id
              AND message.deleted_at IS NULL
       )
       AND (
           impacta.is_active_community_member(target_community_id)
           OR impacta.is_community_manager(target_community_id)
       )
$$;
REVOKE ALL ON FUNCTION impacta.get_community_chat_media_file(UUID, UUID) FROM PUBLIC;

ALTER TABLE impacta.community_chat_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY community_chat_settings_read_members ON impacta.community_chat_settings
    FOR SELECT TO impacta_app
    USING (
        impacta.is_active_community_member(community_id)
        OR impacta.is_community_manager(community_id)
    );
CREATE POLICY community_chat_settings_create_members ON impacta.community_chat_settings
    FOR INSERT TO impacta_app
    WITH CHECK (
        created_by = impacta.current_request_user_id()
        AND (
            impacta.is_active_community_member(community_id)
            OR impacta.is_community_manager(community_id)
        )
    );
CREATE POLICY community_chat_settings_manage ON impacta.community_chat_settings
    FOR UPDATE TO impacta_app
    USING (impacta.is_community_manager(community_id))
    WITH CHECK (impacta.is_community_manager(community_id));

ALTER TABLE impacta.community_chat_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY community_chat_messages_read_members ON impacta.community_chat_messages
    FOR SELECT TO impacta_app
    USING (
        impacta.is_active_community_member(community_id)
        OR impacta.is_community_manager(community_id)
    );
CREATE POLICY community_chat_messages_send_members ON impacta.community_chat_messages
    FOR INSERT TO impacta_app
    WITH CHECK (
        sender_id = impacta.current_request_user_id()
        AND (
            impacta.is_active_community_member(community_id)
            OR impacta.is_community_manager(community_id)
        )
        AND EXISTS (
            SELECT 1 FROM impacta.community_chat_settings settings
             WHERE settings.community_id = community_chat_messages.community_id
               AND (settings.chat_open OR impacta.is_community_manager(community_id))
        )
        AND (
            attachment_asset_id IS NULL
            OR EXISTS (
                SELECT 1 FROM impacta.media_assets media
                 WHERE media.id = attachment_asset_id
                   AND media.uploaded_by = impacta.current_request_user_id()
                   AND media.status = 'ready'
                   AND media.requested_scope = 'post'
                   AND media.access_scope = 'post'
            )
        )
    );
CREATE POLICY community_chat_messages_edit_own ON impacta.community_chat_messages
    FOR UPDATE TO impacta_app
    USING (
        sender_id = impacta.current_request_user_id()
        AND impacta.is_active_community_member(community_id)
    )
    WITH CHECK (
        sender_id = impacta.current_request_user_id()
        AND impacta.is_active_community_member(community_id)
    );
CREATE POLICY community_chat_messages_moderate ON impacta.community_chat_messages
    FOR UPDATE TO impacta_app
    USING (impacta.is_community_manager(community_id))
    WITH CHECK (impacta.is_community_manager(community_id));

ALTER TABLE impacta.community_chat_preferences ENABLE ROW LEVEL SECURITY;
CREATE POLICY community_chat_preferences_owner ON impacta.community_chat_preferences
    FOR ALL TO impacta_app
    USING (
        user_id = impacta.current_request_user_id()
        AND impacta.is_active_community_member(community_id)
    )
    WITH CHECK (
        user_id = impacta.current_request_user_id()
        AND impacta.is_active_community_member(community_id)
    );

ALTER TABLE impacta.community_chat_reactions ENABLE ROW LEVEL SECURITY;
CREATE POLICY community_chat_reactions_read_members ON impacta.community_chat_reactions
    FOR SELECT TO impacta_app
    USING (
        impacta.is_active_community_member(community_id)
        OR impacta.is_community_manager(community_id)
    );
CREATE POLICY community_chat_reactions_create_self ON impacta.community_chat_reactions
    FOR INSERT TO impacta_app
    WITH CHECK (
        user_id = impacta.current_request_user_id()
        AND (
            impacta.is_active_community_member(community_id)
            OR impacta.is_community_manager(community_id)
        )
        AND EXISTS (
            SELECT 1 FROM impacta.community_chat_messages message
             WHERE message.community_id = community_chat_reactions.community_id
               AND message.id = community_chat_reactions.message_id
               AND message.deleted_at IS NULL
        )
    );
CREATE POLICY community_chat_reactions_remove_self_or_manager ON impacta.community_chat_reactions
    FOR DELETE TO impacta_app
    USING (
        user_id = impacta.current_request_user_id()
        OR impacta.is_community_manager(community_id)
    );

-- Esta regra adicional mostra aos membros da comunidade apenas os anexos
-- validados que já foram enviados para o chat dessa comunidade.
CREATE POLICY media_ready_community_chat_attachments ON impacta.media_assets
    FOR SELECT TO impacta_app
    USING (
        status = 'ready'
        AND access_scope = 'post'
        AND EXISTS (
            SELECT 1 FROM impacta.community_chat_messages message
             WHERE message.attachment_asset_id = media_assets.id
               AND message.deleted_at IS NULL
               AND (
                   impacta.is_active_community_member(message.community_id)
                   OR impacta.is_community_manager(message.community_id)
               )
        )
    );

GRANT SELECT ON impacta.community_chat_settings,
    impacta.community_chat_messages,
    impacta.community_chat_preferences,
    impacta.community_chat_reactions TO impacta_app;
GRANT INSERT (community_id, created_by)
    ON impacta.community_chat_settings TO impacta_app;
GRANT UPDATE (chat_open, closed_by, closed_at)
    ON impacta.community_chat_settings TO impacta_app;
GRANT INSERT (community_id, sender_id, body, attachment_asset_id, reply_to_message_id)
    ON impacta.community_chat_messages TO impacta_app;
GRANT UPDATE (body, deleted_at, is_pinned)
    ON impacta.community_chat_messages TO impacta_app;
GRANT INSERT (community_id, user_id)
    ON impacta.community_chat_preferences TO impacta_app;
GRANT UPDATE (muted, last_read_at)
    ON impacta.community_chat_preferences TO impacta_app;
GRANT INSERT (community_id, message_id, user_id, emoji)
    ON impacta.community_chat_reactions TO impacta_app;
GRANT DELETE ON impacta.community_chat_reactions TO impacta_app;
GRANT EXECUTE ON FUNCTION impacta.get_community_chat_media_file(UUID, UUID) TO impacta_app;

COMMENT ON TABLE impacta.community_chat_messages IS
    'Community-scoped group chat messages; direct and private conversations use the separate conversations table.';

COMMIT;
