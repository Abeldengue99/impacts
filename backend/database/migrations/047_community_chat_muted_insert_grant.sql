BEGIN;

-- The preferences upsert explicitly supplies muted when a member silences chat.
GRANT INSERT (community_id, user_id, muted)
    ON impacta.community_chat_preferences TO impacta_app;

COMMIT;
