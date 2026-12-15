BEGIN;

-- A função SECURITY DEFINER que resolve ficheiros também verifica se os
-- documentos privados pertencem a uma candidatura. Concede ao proprietário
-- apenas acesso à coluna necessária e só devolve registos a pedidos administrativos.
DO $media_function_access$
DECLARE
    media_function_owner NAME;
    documents_table_owner NAME;
    current_is_superuser BOOLEAN;
BEGIN
    SELECT pg_get_userbyid(p.proowner)::NAME
      INTO media_function_owner
      FROM pg_proc p
     WHERE p.oid = 'impacta.get_media_storage_key(uuid)'::regprocedure;

    SELECT pg_get_userbyid(c.relowner)::NAME
      INTO documents_table_owner
      FROM pg_class c
     WHERE c.oid = 'impacta.user_verification_documents'::regclass;

    SELECT rolsuper INTO current_is_superuser
      FROM pg_roles WHERE rolname = current_user;

    IF media_function_owner IS NULL OR documents_table_owner IS NULL THEN
        RAISE EXCEPTION 'Could not determine media function or verification documents table owner';
    END IF;

    IF has_column_privilege(
           media_function_owner,
           'impacta.user_verification_documents',
           'media_asset_id', 'SELECT'
       )
       AND EXISTS (
           SELECT 1 FROM pg_policies
            WHERE schemaname = 'impacta'
              AND tablename = 'user_verification_documents'
              AND policyname = 'media_storage_key_admin_verification_documents'
              AND roles @> ARRAY[media_function_owner]
       ) THEN
        RETURN;
    END IF;

    IF current_user <> documents_table_owner AND NOT COALESCE(current_is_superuser, FALSE) THEN
        RAISE EXCEPTION
            'Run backend/database/fix-media-storage-document-access.sql as the owner of impacta.user_verification_documents or a superuser, then rerun npm run migrate';
    END IF;

    EXECUTE format(
        'GRANT SELECT (media_asset_id) ON TABLE impacta.user_verification_documents TO %I',
        media_function_owner
    );

    DROP POLICY IF EXISTS media_storage_key_admin_verification_documents
        ON impacta.user_verification_documents;
    EXECUTE format(
        'CREATE POLICY media_storage_key_admin_verification_documents '
        'ON impacta.user_verification_documents FOR SELECT TO %I '
        'USING (impacta.has_privileged_role(''admin''))',
        media_function_owner
    );
END;
$media_function_access$;

COMMIT;
