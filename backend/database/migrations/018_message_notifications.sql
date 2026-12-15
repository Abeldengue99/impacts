CREATE FUNCTION impacta.notify_conversation_message_participants()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
BEGIN
    INSERT INTO impacta.notifications (user_id, actor_id, type, entity_type, entity_id, payload)
    SELECT cp.user_id, NEW.sender_id, 'new_message', 'message', NEW.id,
           jsonb_build_object('conversationId', NEW.conversation_id, 'messageId', NEW.id)
      FROM impacta.conversation_participants cp
     WHERE cp.conversation_id = NEW.conversation_id
       AND cp.user_id <> NEW.sender_id
       AND cp.left_at IS NULL;
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION impacta.notify_conversation_message_participants()
    FROM PUBLIC, impacta_app, impacta_auth, impacta_media;

CREATE TRIGGER messages_notify_participants
AFTER INSERT ON impacta.messages
FOR EACH ROW EXECUTE FUNCTION impacta.notify_conversation_message_participants();
