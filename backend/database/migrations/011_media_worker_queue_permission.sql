BEGIN;

-- O processo de validação ordena a fila de ficheiros em quarentena por created_at.
GRANT SELECT (created_at) ON impacta.media_assets TO impacta_media;

COMMIT;
