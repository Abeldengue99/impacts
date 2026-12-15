BEGIN;

CREATE OR REPLACE FUNCTION impacta.notify_new_follower()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
BEGIN
    INSERT INTO impacta.notifications (user_id, actor_id, type, entity_type, entity_id, payload)
    VALUES (
        NEW.followed_id,
        NEW.follower_id,
        'follow',
        'user',
        NEW.follower_id,
        jsonb_build_object('followedUserId', NEW.followed_id)
    );
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION impacta.notify_new_follower()
    FROM PUBLIC, impacta_app, impacta_auth, impacta_media;

DROP TRIGGER IF EXISTS follows_notify_new_follower ON impacta.follows;
CREATE TRIGGER follows_notify_new_follower
AFTER INSERT ON impacta.follows
FOR EACH ROW EXECUTE FUNCTION impacta.notify_new_follower();

CREATE OR REPLACE FUNCTION impacta.notify_comment_activity()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
BEGIN
    WITH recipients AS (
        SELECT p.author_id AS user_id, FALSE AS is_reply
          FROM impacta.posts p
         WHERE p.id = NEW.post_id
        UNION ALL
        SELECT parent.author_id, TRUE
          FROM impacta.comments parent
         WHERE parent.id = NEW.parent_comment_id
    ), unique_recipients AS (
        SELECT user_id, bool_or(is_reply) AS is_reply
          FROM recipients
         WHERE user_id IS NOT NULL
           AND user_id <> NEW.author_id
         GROUP BY user_id
    )
    INSERT INTO impacta.notifications (user_id, actor_id, type, entity_type, entity_id, payload)
    SELECT user_id,
           NEW.author_id,
           'comment',
           'comment',
           NEW.id,
           jsonb_build_object(
               'postId', NEW.post_id,
               'commentId', NEW.id,
               'isReply', is_reply
           )
      FROM unique_recipients;

    WITH mentioned_handles AS (
        SELECT DISTINCT lower(captures[2]) AS handle
          FROM regexp_matches(
                   COALESCE(NEW.content, ''),
                   '(^|[^[:alnum:]_.])@([[:alnum:]_.]{3,30})',
                   'g'
               ) AS mention_matches(captures)
    )
    INSERT INTO impacta.notifications (user_id, actor_id, type, entity_type, entity_id, payload)
    SELECT mentioned.id,
           NEW.author_id,
           'mention',
           'comment',
           NEW.id,
           jsonb_build_object(
               'postId', NEW.post_id,
               'commentId', NEW.id
           )
      FROM mentioned_handles
      JOIN impacta.users mentioned ON lower(mentioned.handle) = mentioned_handles.handle
     WHERE mentioned.id <> NEW.author_id
       AND mentioned.status = 'active';

    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION impacta.notify_comment_activity()
    FROM PUBLIC, impacta_app, impacta_auth, impacta_media;

DROP TRIGGER IF EXISTS comments_notify_social_activity ON impacta.comments;
CREATE TRIGGER comments_notify_social_activity
AFTER INSERT ON impacta.comments
FOR EACH ROW
WHEN (NEW.status = 'published' AND NEW.deleted_at IS NULL)
EXECUTE FUNCTION impacta.notify_comment_activity();

CREATE OR REPLACE FUNCTION impacta.notify_post_like()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
BEGIN
    INSERT INTO impacta.notifications (user_id, actor_id, type, entity_type, entity_id, payload)
    SELECT p.author_id,
           NEW.user_id,
           'like',
           'post',
           NEW.post_id,
           jsonb_build_object('postId', NEW.post_id)
      FROM impacta.posts p
     WHERE p.id = NEW.post_id
       AND p.author_id <> NEW.user_id;
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION impacta.notify_post_like()
    FROM PUBLIC, impacta_app, impacta_auth, impacta_media;

DROP TRIGGER IF EXISTS post_likes_notify_author ON impacta.post_likes;
CREATE TRIGGER post_likes_notify_author
AFTER INSERT ON impacta.post_likes
FOR EACH ROW EXECUTE FUNCTION impacta.notify_post_like();

CREATE OR REPLACE FUNCTION impacta.notify_comment_like()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
BEGIN
    INSERT INTO impacta.notifications (user_id, actor_id, type, entity_type, entity_id, payload)
    SELECT comment.author_id,
           NEW.user_id,
           'like',
           'comment',
           NEW.comment_id,
           jsonb_build_object('commentId', NEW.comment_id, 'postId', comment.post_id)
      FROM impacta.comments comment
     WHERE comment.id = NEW.comment_id
       AND comment.author_id <> NEW.user_id
       AND comment.status = 'published'
       AND comment.deleted_at IS NULL;
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION impacta.notify_comment_like()
    FROM PUBLIC, impacta_app, impacta_auth, impacta_media;

DROP TRIGGER IF EXISTS comment_likes_notify_author ON impacta.comment_likes;
CREATE TRIGGER comment_likes_notify_author
AFTER INSERT ON impacta.comment_likes
FOR EACH ROW EXECUTE FUNCTION impacta.notify_comment_like();

COMMIT;
