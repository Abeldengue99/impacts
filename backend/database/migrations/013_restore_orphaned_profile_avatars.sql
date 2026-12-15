BEGIN;

WITH ranked_avatars AS (
    SELECT media.uploaded_by,
           media.id AS media_id,
           ROW_NUMBER() OVER (
               PARTITION BY media.uploaded_by
               ORDER BY media.created_at DESC, media.id DESC
           ) AS position
      FROM impacta.media_assets media
     WHERE media.status = 'ready'
       AND media.requested_scope = 'public'
       AND media.access_scope = 'public'
       AND media.deleted_at IS NULL
       AND media.mime_type LIKE 'image/%'
)
UPDATE impacta.users AS profile
   SET avatar_media_id = avatar.media_id
  FROM ranked_avatars AS avatar
 WHERE profile.id = avatar.uploaded_by
   AND profile.status = 'active'
   AND profile.avatar_media_id IS NULL
   AND avatar.position = 1;

COMMIT;
