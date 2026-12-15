BEGIN;

CREATE FUNCTION impacta.finish_media_scan(
    target_asset_id UUID,
    final_status VARCHAR(16),
    final_size_bytes BIGINT DEFAULT NULL,
    final_sha256 BYTEA DEFAULT NULL,
    final_mime_type VARCHAR(120) DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
DECLARE
    changed_rows INTEGER;
BEGIN
    IF SESSION_USER <> 'impacta_media' THEN
        RAISE EXCEPTION 'Only the media scanner can finish a media scan' USING ERRCODE = '42501';
    END IF;
    IF final_status NOT IN ('ready', 'rejected') THEN
        RAISE EXCEPTION 'Invalid final media status' USING ERRCODE = '22023';
    END IF;

    UPDATE impacta.media_assets
       SET status = final_status,
           access_scope = CASE WHEN final_status = 'ready' THEN requested_scope ELSE 'private' END,
           scanned_at = NOW(),
           size_bytes = COALESCE(final_size_bytes, size_bytes),
           sha256 = COALESCE(final_sha256, sha256),
           mime_type = COALESCE(final_mime_type, mime_type)
     WHERE id = target_asset_id
       AND status = 'quarantined'
       AND (final_status = 'rejected' OR deleted_at IS NULL);

    GET DIAGNOSTICS changed_rows = ROW_COUNT;
    RETURN changed_rows = 1;
END;
$$;
REVOKE ALL ON FUNCTION impacta.finish_media_scan(UUID, VARCHAR, BIGINT, BYTEA, VARCHAR) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION impacta.finish_media_scan(UUID, VARCHAR, BIGINT, BYTEA, VARCHAR) TO impacta_media;

-- O processo de validação só pode concluir a análise dos ficheiros através da função protegida acima.
REVOKE UPDATE (status, access_scope, scanned_at, mime_type, size_bytes, sha256)
    ON impacta.media_assets FROM impacta_media;

COMMIT;
