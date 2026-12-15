BEGIN;

DO $share_notification$
DECLARE
    existing_function OID := to_regprocedure('impacta.notify_post_author_of_share()');
    existing_source TEXT;
    is_security_definer BOOLEAN;
    function_settings TEXT[];
    trigger_is_ready BOOLEAN;
BEGIN
    IF existing_function IS NOT NULL THEN
        SELECT proc.prosrc, proc.prosecdef, proc.proconfig
          INTO existing_source, is_security_definer, function_settings
          FROM pg_proc AS proc
         WHERE proc.oid = existing_function;

        IF NOT is_security_definer
           OR NOT COALESCE(function_settings @> ARRAY['search_path=pg_catalog, impacta'], FALSE)
           OR position('INSERT INTO impacta.notifications' IN existing_source) = 0
           OR position('NEW.user_id' IN existing_source) = 0
           OR position('post.author_id <> NEW.user_id' IN existing_source) = 0
           OR position('post_shared' IN existing_source) = 0 THEN
            RAISE EXCEPTION 'A função de notificação de partilhas já existe com uma definição diferente. Revise-a como proprietário antes de aplicar a migração.';
        END IF;

        SELECT EXISTS (
            SELECT 1
              FROM pg_trigger
             WHERE tgrelid = 'impacta.post_share_events'::regclass
               AND tgname = 'post_share_events_notify_author'
               AND tgfoid = existing_function
               AND NOT tgisinternal
               AND tgenabled <> 'D'
        ) INTO trigger_is_ready;

        IF NOT trigger_is_ready THEN
            RAISE EXCEPTION 'A função de notificação de partilhas está pronta, mas o gatilho não. Execute a migração como proprietário de post_share_events.';
        END IF;

        RETURN;
    END IF;

    EXECUTE $create_function$
        CREATE FUNCTION impacta.notify_post_author_of_share()
        RETURNS TRIGGER
        LANGUAGE plpgsql
        SECURITY DEFINER
        SET search_path = pg_catalog, impacta
        AS $function$
        BEGIN
            INSERT INTO impacta.notifications (user_id, actor_id, type, entity_type, entity_id, payload)
            SELECT post.author_id,
                   NEW.user_id,
                   'post_shared',
                   'post',
                   post.id,
                   jsonb_build_object(
                       'postId', post.id,
                       'shareTarget', NEW.target,
                       'sharedPostId', NEW.shared_post_id
                   )
              FROM impacta.posts AS post
             WHERE post.id = NEW.post_id
               AND post.author_id <> NEW.user_id
               AND post.status = 'published'
               AND post.deleted_at IS NULL;

            RETURN NEW;
        END;
        $function$
    $create_function$;

    REVOKE ALL ON FUNCTION impacta.notify_post_author_of_share()
        FROM PUBLIC, impacta_app, impacta_auth, impacta_media;

    CREATE TRIGGER post_share_events_notify_author
    AFTER INSERT ON impacta.post_share_events
    FOR EACH ROW EXECUTE FUNCTION impacta.notify_post_author_of_share();
END;
$share_notification$;

COMMIT;
