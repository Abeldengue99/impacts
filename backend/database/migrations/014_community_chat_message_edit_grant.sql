BEGIN;

GRANT UPDATE (body, edited_at)
    ON impacta.community_chat_messages TO impacta_app;

COMMIT;
