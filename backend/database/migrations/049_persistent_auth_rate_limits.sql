BEGIN;

-- Keep authentication throttles shared by all API processes and restarts.
-- Store an HMAC of the client subject, never the raw IP address or email.
-- Some existing installations created this table as postgres; accept that only
-- when its shape and least-privilege runtime grants are already correct.
DO $auth_rate_limit_setup$
DECLARE
    rate_table OID := to_regclass('impacta.auth_rate_limits');
    rate_owner OID;
    has_expected_columns BOOLEAN;
    has_expected_primary_key BOOLEAN;
BEGIN
    IF rate_table IS NULL THEN
        EXECUTE $create_table$
            CREATE TABLE impacta.auth_rate_limits (
                bucket              VARCHAR(48) NOT NULL,
                subject_hash        BYTEA NOT NULL CHECK (octet_length(subject_hash) = 32),
                window_started_at   TIMESTAMPTZ NOT NULL,
                attempts            INTEGER NOT NULL CHECK (attempts >= 1),
                updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                PRIMARY KEY (bucket, subject_hash)
            )
        $create_table$;
        rate_table := to_regclass('impacta.auth_rate_limits');
    END IF;

    SELECT c.relowner INTO rate_owner
      FROM pg_class c
     WHERE c.oid = rate_table AND c.relkind = 'r';
    IF rate_owner IS NULL THEN
        RAISE EXCEPTION 'impacta.auth_rate_limits exists but is not a regular table';
    END IF;

    SELECT ARRAY(
        SELECT a.attname::TEXT FROM pg_attribute a
         WHERE a.attrelid = rate_table AND a.attnum > 0 AND NOT a.attisdropped
         ORDER BY a.attnum
    ) = ARRAY['bucket', 'subject_hash', 'window_started_at', 'attempts', 'updated_at']
      INTO has_expected_columns;
    SELECT EXISTS (
        SELECT 1 FROM pg_constraint p
         WHERE p.conrelid = rate_table AND p.contype = 'p'
           AND p.conkey = ARRAY[
               (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = rate_table AND a.attname = 'bucket'),
               (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = rate_table AND a.attname = 'subject_hash')
           ]::SMALLINT[]
    ) INTO has_expected_primary_key;
    IF NOT has_expected_columns OR NOT has_expected_primary_key THEN
        RAISE EXCEPTION 'impacta.auth_rate_limits has an unexpected schema; review it before migration';
    END IF;

    IF rate_owner = (SELECT oid FROM pg_roles WHERE rolname = current_user) THEN
        EXECUTE 'CREATE INDEX IF NOT EXISTS auth_rate_limits_window_started_idx ON impacta.auth_rate_limits (window_started_at)';
        EXECUTE 'REVOKE ALL ON impacta.auth_rate_limits FROM PUBLIC, impacta_app, impacta_media';
        EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON impacta.auth_rate_limits TO impacta_auth';
    ELSE
        IF NOT has_table_privilege('impacta_auth', rate_table, 'SELECT,INSERT,UPDATE,DELETE')
           OR has_table_privilege('impacta_app', rate_table, 'SELECT,INSERT,UPDATE,DELETE')
           OR has_table_privilege('impacta_media', rate_table, 'SELECT,INSERT,UPDATE,DELETE')
           OR EXISTS (
               SELECT 1
                 FROM pg_class c
                 CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl, acldefault('r', c.relowner))) acl
                WHERE c.oid = rate_table AND acl.grantee = 0
                  AND acl.privilege_type IN ('SELECT', 'INSERT', 'UPDATE', 'DELETE')
           ) OR EXISTS (
               SELECT 1
                 FROM pg_class c
                 CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl, acldefault('r', c.relowner))) acl
                WHERE c.oid = rate_table
                  AND acl.grantee NOT IN (rate_owner, (SELECT oid FROM pg_roles WHERE rolname = 'impacta_auth'))
           ) THEN
            RAISE EXCEPTION 'impacta.auth_rate_limits is owned by another role and its runtime grants are not sufficiently restricted';
        END IF;
    END IF;
END;
$auth_rate_limit_setup$;

COMMIT;
