-- Executar como impacta_migrator depois de npm run migrate.
-- Repetir depois de cada nova migração; os novos privilégios não são automáticos.

DO $$
BEGIN
    EXECUTE format('REVOKE CONNECT, TEMPORARY ON DATABASE %I FROM PUBLIC', current_database());
    EXECUTE format(
        'GRANT CONNECT ON DATABASE %I TO impacta_migrator, impacta_app, impacta_auth, impacta_media',
        current_database()
    );
END;
$$;

REVOKE ALL ON SCHEMA impacta FROM PUBLIC, impacta_app, impacta_auth, impacta_media;
GRANT USAGE ON SCHEMA impacta TO impacta_app, impacta_auth, impacta_media;

REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA impacta
    FROM PUBLIC, impacta_app, impacta_auth, impacta_media;
REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA impacta
    FROM PUBLIC, impacta_app, impacta_auth, impacta_media;
-- O estado interno da conta fica restrito à ligação de autenticação.
REVOKE SELECT (status) ON impacta.users FROM impacta_app;
REVOKE ALL ON FUNCTION impacta.current_request_user_id(),
    impacta.has_privileged_role(VARCHAR),
    impacta.is_active_conversation_participant(UUID),
    impacta.is_conversation_manager(UUID),
    impacta.is_active_community_member(UUID),
    impacta.is_community_manager(UUID),
    impacta.can_follow_user(UUID),
    impacta.can_view_community(UUID),
    impacta.can_view_post(UUID),
    impacta.can_view_profile_social_links_v2(UUID),
    impacta.finalize_due_account_deletions_v2(),
    impacta.get_media_storage_key(UUID),
    impacta.get_top_student_institutions(),
    impacta.get_poll_results(UUID)
FROM impacta_auth, impacta_media;

GRANT EXECUTE ON FUNCTION impacta.is_admin_user_verification_document_asset(UUID)
    TO impacta_app;

-- API normal: o RLS limita as linhas e as escritas ficam restritas por coluna.
GRANT SELECT ON
    impacta.institutions,
    impacta.privileged_role_assignments,
    impacta.user_preferences,
    impacta.user_social_links,
    impacta.user_blocks,
    impacta.institution_verification_requests,
    impacta.user_verification_requests,
    impacta.user_verification_documents,
    impacta.user_two_factor_auth,
    impacta.communities,
    impacta.community_memberships,
    impacta.community_chat_settings,
    impacta.community_chat_messages,
    impacta.community_chat_preferences,
    impacta.community_chat_reactions,
    impacta.posts,
    impacta.post_media,
    impacta.post_material_events,
    impacta.user_offline_materials,
    impacta.hashtags,
    impacta.post_hashtags,
    impacta.post_likes,
    impacta.comments,
    impacta.comment_likes,
    impacta.bookmarks,
    impacta.follows,
    impacta.conversations,
    impacta.conversation_participants,
    impacta.messages,
    impacta.notifications,
    impacta.reports,
    impacta.administrative_audit_log,
    impacta.polls,
    impacta.poll_options,
    impacta.poll_votes
TO impacta_app;
GRANT SELECT, INSERT, UPDATE, DELETE
    ON impacta.user_two_factor_replay_counters TO impacta_app, impacta_auth;
GRANT INSERT (country_code, name, slug, acronym, city, region, category, website_url)
    ON impacta.institutions TO impacta_app;
GRANT UPDATE (is_active, is_verified) ON impacta.institutions TO impacta_app;

GRANT SELECT (
    id, handle, display_name, account_type, institution_id,
    custom_institution_name, custom_institution_province, academic_major,
    academic_year, graduation_year, country_code, province, municipality, city, bio, website_url,
    preferred_language, profile_visibility, avatar_media_id, cover_media_id, is_verified,
    identity_label, profile_details, account_paused_at, deletion_requested_at,
    deletion_scheduled_for, deleted_at, created_at
) ON impacta.users TO impacta_app;
GRANT SELECT (user_id, email_verified_at) ON impacta.user_credentials TO impacta_app;
GRANT SELECT (id, user_id, body, headline, public_name_consent, status, admin_note,
    reviewed_by, reviewed_at, created_at, updated_at) ON impacta.user_testimonials TO impacta_app;
GRANT INSERT (user_id, body, headline, public_name_consent)
    ON impacta.user_testimonials TO impacta_app;
GRANT UPDATE (body, headline, public_name_consent, status, admin_note, reviewed_by,
    reviewed_at, updated_at) ON impacta.user_testimonials TO impacta_app;
GRANT SELECT (
    id, uploaded_by, storage_provider, original_filename, mime_type, size_bytes,
    sha256, status, requested_scope, access_scope, scanned_at, created_at, deleted_at
) ON impacta.media_assets TO impacta_app;

GRANT UPDATE (
    handle, display_name, account_type, institution_id,
    custom_institution_name, custom_institution_province, academic_major,
    academic_year, graduation_year, country_code, province, municipality, city, bio, website_url,
    preferred_language, profile_visibility, identity_label, profile_details,
    account_paused_at, deletion_requested_at, deletion_scheduled_for,
    avatar_media_id, cover_media_id
) ON impacta.users TO impacta_app;

GRANT EXECUTE ON FUNCTION impacta.can_view_profile_social_links_v2(UUID),
    impacta.finalize_due_account_deletions_v2()
    TO impacta_app;

GRANT INSERT (user_id, email_notifications, push_notifications, show_social_links)
    ON impacta.user_preferences TO impacta_app;
GRANT UPDATE (email_notifications, push_notifications, show_social_links)
    ON impacta.user_preferences TO impacta_app;
GRANT INSERT (user_id, platform, url) ON impacta.user_social_links TO impacta_app;
GRANT UPDATE (url) ON impacta.user_social_links TO impacta_app;
GRANT DELETE ON impacta.user_social_links TO impacta_app;
GRANT INSERT (blocker_id, blocked_id) ON impacta.user_blocks TO impacta_app;
GRANT DELETE ON impacta.user_blocks TO impacta_app;
GRANT SELECT, INSERT, DELETE ON impacta.hidden_feed_users TO impacta_app;

GRANT INSERT (user_id, institution_id, account_type, evidence_media_id)
    ON impacta.institution_verification_requests TO impacta_app;
GRANT UPDATE (status, reviewed_by, reviewed_at, review_note)
    ON impacta.institution_verification_requests TO impacta_app;
GRANT INSERT (user_id, professional_url) ON impacta.user_verification_requests TO impacta_app;
GRANT UPDATE (status, reviewed_by, reviewed_at, review_note) ON impacta.user_verification_requests TO impacta_app;
GRANT INSERT (request_id, media_asset_id, document_type) ON impacta.user_verification_documents TO impacta_app;
GRANT INSERT (user_id, pending_secret_ciphertext, pending_secret_iv,
              pending_secret_auth_tag, pending_expires_at)
    ON impacta.user_two_factor_auth TO impacta_app;
GRANT UPDATE (pending_secret_ciphertext, pending_secret_iv, pending_secret_auth_tag,
              pending_expires_at, secret_ciphertext, secret_iv, secret_auth_tag,
              recovery_code_hashes, enabled_at, last_totp_counter,
              failed_attempts, locked_until, updated_at)
    ON impacta.user_two_factor_auth TO impacta_app;

GRANT INSERT (name, slug, description, institution_id, created_by, category, visibility,
              icon_emoji, banner_media_id)
    ON impacta.communities TO impacta_app;
GRANT UPDATE (name, description, category, visibility, icon_emoji, banner_media_id)
    ON impacta.communities TO impacta_app;
GRANT UPDATE (status) ON impacta.communities TO impacta_app;
GRANT INSERT (community_id, user_id, role, status, invited_by, notifications)
    ON impacta.community_memberships TO impacta_app;
GRANT UPDATE (notifications, status, left_at)
    ON impacta.community_memberships TO impacta_app;
GRANT INSERT (community_id, created_by)
    ON impacta.community_chat_settings TO impacta_app;
GRANT UPDATE (chat_open, closed_by, closed_at)
    ON impacta.community_chat_settings TO impacta_app;
GRANT INSERT (community_id, sender_id, body, attachment_asset_id, reply_to_message_id)
    ON impacta.community_chat_messages TO impacta_app;
GRANT UPDATE (body, edited_at, deleted_at, is_pinned)
    ON impacta.community_chat_messages TO impacta_app;
GRANT INSERT (community_id, user_id)
    ON impacta.community_chat_preferences TO impacta_app;
GRANT UPDATE (muted, last_read_at)
    ON impacta.community_chat_preferences TO impacta_app;
GRANT INSERT (community_id, message_id, user_id, emoji)
    ON impacta.community_chat_reactions TO impacta_app;
GRANT DELETE ON impacta.community_chat_reactions TO impacta_app;

GRANT INSERT (author_id, shared_post_id, community_id, post_type, content, subject_area, language, visibility, status)
    ON impacta.posts TO impacta_app;
GRANT UPDATE (community_id, post_type, content, subject_area, language, visibility, status)
    ON impacta.posts TO impacta_app;
GRANT INSERT (post_id, media_asset_id, sort_order, alt_text) ON impacta.post_media TO impacta_app;
GRANT DELETE ON impacta.post_media TO impacta_app;
GRANT SELECT, INSERT ON impacta.post_material_events TO impacta_app;
GRANT USAGE, SELECT ON SEQUENCE impacta.post_material_events_id_seq TO impacta_app;
GRANT SELECT, INSERT, DELETE ON impacta.user_offline_materials TO impacta_app;
GRANT INSERT (tag) ON impacta.hashtags TO impacta_app;
GRANT INSERT (post_id, hashtag_id) ON impacta.post_hashtags TO impacta_app;
GRANT DELETE ON impacta.post_hashtags TO impacta_app;
GRANT INSERT (post_id, user_id) ON impacta.post_likes TO impacta_app;
GRANT DELETE ON impacta.post_likes TO impacta_app;
GRANT INSERT (post_id, author_id, parent_comment_id, content, media_asset_id) ON impacta.comments TO impacta_app;
GRANT SELECT, INSERT ON impacta.post_share_events TO impacta_app;
GRANT UPDATE (content, status) ON impacta.comments TO impacta_app;
GRANT INSERT (comment_id, user_id) ON impacta.comment_likes TO impacta_app;
GRANT DELETE ON impacta.comment_likes TO impacta_app;
GRANT INSERT (user_id, post_id, folder_name) ON impacta.bookmarks TO impacta_app;
GRANT UPDATE (folder_name) ON impacta.bookmarks TO impacta_app;
GRANT DELETE ON impacta.bookmarks TO impacta_app;
GRANT INSERT (follower_id, followed_id) ON impacta.follows TO impacta_app;
GRANT DELETE ON impacta.follows TO impacta_app;

GRANT INSERT (kind, title, created_by) ON impacta.conversations TO impacta_app;
GRANT UPDATE (title, deleted_at) ON impacta.conversations TO impacta_app;
GRANT INSERT (conversation_id, user_id, role) ON impacta.conversation_participants TO impacta_app;
GRANT UPDATE (last_read_at, left_at) ON impacta.conversation_participants TO impacta_app;
GRANT INSERT (conversation_id, sender_id, body, attachment_asset_id, reply_to_message_id)
    ON impacta.messages TO impacta_app;
GRANT UPDATE (body, deleted_at) ON impacta.messages TO impacta_app;
GRANT UPDATE (read_at) ON impacta.notifications TO impacta_app;

GRANT INSERT (reporter_id, post_id, comment_id, reported_user_id, community_id, reason, description)
    ON impacta.reports TO impacta_app;
GRANT UPDATE (status, assigned_to, resolution_note, reviewed_at)
    ON impacta.reports TO impacta_app;
GRANT INSERT (actor_user_id, action, target_type, target_id, reason,
              before_state, after_state, request_id)
    ON impacta.administrative_audit_log TO impacta_app;

GRANT INSERT (post_id, question, allow_multiple, expires_at) ON impacta.polls TO impacta_app;
GRANT UPDATE (question, allow_multiple, expires_at) ON impacta.polls TO impacta_app;
GRANT DELETE ON impacta.polls TO impacta_app;
GRANT INSERT (poll_id, label, sort_order) ON impacta.poll_options TO impacta_app;
GRANT UPDATE (label, sort_order) ON impacta.poll_options TO impacta_app;
GRANT DELETE ON impacta.poll_options TO impacta_app;
GRANT INSERT (poll_id, option_id, user_id) ON impacta.poll_votes TO impacta_app;

GRANT INSERT (uploaded_by, storage_provider, storage_key, original_filename, mime_type,
              size_bytes, sha256, requested_scope)
    ON impacta.media_assets TO impacta_app;

-- Funções de autorização e resultados agregados. Sem EXECUTE público.
GRANT EXECUTE ON FUNCTION impacta.current_request_user_id() TO impacta_app;
GRANT EXECUTE ON FUNCTION impacta.has_privileged_role(VARCHAR) TO impacta_app;
GRANT EXECUTE ON FUNCTION impacta.is_active_conversation_participant(UUID) TO impacta_app;
GRANT EXECUTE ON FUNCTION impacta.is_conversation_manager(UUID) TO impacta_app;
GRANT EXECUTE ON FUNCTION impacta.is_active_community_member(UUID) TO impacta_app;
GRANT EXECUTE ON FUNCTION impacta.is_community_manager(UUID) TO impacta_app;
GRANT EXECUTE ON FUNCTION impacta.get_community_chat_media_file(UUID, UUID) TO impacta_app;
GRANT EXECUTE ON FUNCTION impacta.can_follow_user(UUID) TO impacta_app;
GRANT EXECUTE ON FUNCTION impacta.can_view_community(UUID) TO impacta_app;
GRANT EXECUTE ON FUNCTION impacta.can_view_post(UUID) TO impacta_app;
GRANT EXECUTE ON FUNCTION impacta.get_media_storage_key(UUID) TO impacta_app;
GRANT EXECUTE ON FUNCTION impacta.get_top_student_institutions() TO impacta_app;
GRANT EXECUTE ON FUNCTION impacta.get_poll_results(UUID) TO impacta_app;
GRANT EXECUTE ON FUNCTION impacta.get_public_testimonials(INTEGER) TO impacta_app;

-- Autenticação: credenciais e tokens só existem neste conjunto de ligações.
GRANT SELECT (id, status, suspended_until, deleted_at) ON impacta.users TO impacta_auth;
GRANT INSERT (handle, display_name, account_type, institution_id, academic_major,
              academic_year, graduation_year, country_code, province, municipality, city, bio, website_url,
              preferred_language, profile_visibility)
    ON impacta.users TO impacta_auth;
GRANT UPDATE (status, suspended_until, deleted_at) ON impacta.users TO impacta_auth;
GRANT SELECT, DELETE
    ON impacta.user_credentials, impacta.auth_tokens, impacta.user_sessions
    TO impacta_auth;
GRANT INSERT (user_id, email, password_hash) ON impacta.user_credentials TO impacta_auth;
GRANT UPDATE (email, password_hash, email_verified_at, password_changed_at)
    ON impacta.user_credentials TO impacta_auth;
GRANT SELECT, INSERT, UPDATE ON impacta.user_two_factor_auth TO impacta_auth;
GRANT SELECT, INSERT, UPDATE, DELETE ON impacta.user_two_factor_challenges TO impacta_auth;
GRANT INSERT (user_id, purpose, token_hash, expires_at, request_ip)
    ON impacta.auth_tokens TO impacta_auth;
GRANT UPDATE (used_at) ON impacta.auth_tokens TO impacta_auth;
GRANT INSERT (user_id, refresh_token_hash, rotated_from_id, ip_address,
              user_agent, device_name, expires_at)
    ON impacta.user_sessions TO impacta_auth;
GRANT UPDATE (refresh_token_hash, rotated_from_id, last_used_at, expires_at, revoked_at)
    ON impacta.user_sessions TO impacta_auth;

-- Validação de ficheiros: só consulta envios em quarentena e não altera a chave armazenada.
GRANT SELECT (id, uploaded_by, storage_provider, storage_key, original_filename,
              mime_type, size_bytes, sha256, requested_scope, access_scope,
              scanned_at, deleted_at, status, created_at)
    ON impacta.media_assets TO impacta_media;
-- Rótulo de identidade do perfil: visível e editável pela API autenticada.
GRANT SELECT (identity_label) ON impacta.users TO impacta_app;
GRANT UPDATE (identity_label) ON impacta.users TO impacta_app;
