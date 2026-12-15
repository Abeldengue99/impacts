BEGIN;

-- Preferências duradouras para deixar de mostrar publicações de determinados perfis.
CREATE TABLE IF NOT EXISTS impacta.hidden_feed_users (
    user_id         UUID NOT NULL REFERENCES impacta.users(id) ON DELETE CASCADE,
    hidden_user_id  UUID NOT NULL REFERENCES impacta.users(id) ON DELETE CASCADE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, hidden_user_id),
    CONSTRAINT ck_hidden_feed_users_not_self CHECK (user_id <> hidden_user_id)
);

-- Se a tabela já existir fora do histórico, só a adopta quando a estrutura
-- corresponde exactamente ao armazenamento esperado para esta preferência.
DO $validate_hidden_feed_users$
DECLARE
    column_count INTEGER;
    table_owner_oid OID;
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_class c
         WHERE c.oid = 'impacta.hidden_feed_users'::regclass AND c.relkind = 'r'
    ) THEN
        RAISE EXCEPTION 'impacta.hidden_feed_users existe, mas não é uma tabela normal.';
    END IF;

    SELECT COUNT(*) INTO column_count
      FROM pg_attribute a
     WHERE a.attrelid = 'impacta.hidden_feed_users'::regclass
       AND a.attnum > 0 AND NOT a.attisdropped
       AND ((a.attname = 'user_id' AND a.atttypid = 'uuid'::regtype AND a.attnotnull)
         OR (a.attname = 'hidden_user_id' AND a.atttypid = 'uuid'::regtype AND a.attnotnull)
         OR (a.attname = 'created_at' AND a.atttypid = 'timestamptz'::regtype AND a.attnotnull));
    IF column_count <> 3 OR (
        SELECT COUNT(*) FROM pg_attribute a
         WHERE a.attrelid = 'impacta.hidden_feed_users'::regclass
           AND a.attnum > 0 AND NOT a.attisdropped
    ) <> 3 THEN
        RAISE EXCEPTION 'A estrutura existente de impacta.hidden_feed_users não corresponde à migração 035.';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = 'impacta.hidden_feed_users'::regclass
           AND conname = 'hidden_feed_users_pkey' AND contype = 'p'
           AND conkey = ARRAY[
               (SELECT attnum FROM pg_attribute
                 WHERE attrelid = 'impacta.hidden_feed_users'::regclass AND attname = 'user_id'),
               (SELECT attnum FROM pg_attribute
                 WHERE attrelid = 'impacta.hidden_feed_users'::regclass AND attname = 'hidden_user_id')
           ]::SMALLINT[]
    ) OR NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = 'impacta.hidden_feed_users'::regclass
           AND conname = 'ck_hidden_feed_users_not_self' AND contype = 'c'
           AND pg_get_constraintdef(oid) LIKE '%user_id%hidden_user_id%'
    ) OR NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = 'impacta.hidden_feed_users'::regclass
           AND conname = 'hidden_feed_users_user_id_fkey' AND contype = 'f'
           AND confrelid = 'impacta.users'::regclass AND confdeltype = 'c'
           AND conkey = ARRAY[(SELECT attnum FROM pg_attribute
                 WHERE attrelid = 'impacta.hidden_feed_users'::regclass AND attname = 'user_id')]::SMALLINT[]
    ) OR NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = 'impacta.hidden_feed_users'::regclass
           AND conname = 'hidden_feed_users_hidden_user_id_fkey' AND contype = 'f'
           AND confrelid = 'impacta.users'::regclass AND confdeltype = 'c'
           AND conkey = ARRAY[(SELECT attnum FROM pg_attribute
                 WHERE attrelid = 'impacta.hidden_feed_users'::regclass AND attname = 'hidden_user_id')]::SMALLINT[]
    ) THEN
        RAISE EXCEPTION 'As chaves e restrições de impacta.hidden_feed_users não correspondem à migração 035.';
    END IF;

    SELECT relowner INTO table_owner_oid
      FROM pg_class
     WHERE oid = 'impacta.hidden_feed_users'::regclass;

    IF table_owner_oid = (SELECT oid FROM pg_roles WHERE rolname = current_user) THEN
        EXECUTE 'CREATE INDEX IF NOT EXISTS hidden_feed_users_target_idx ON impacta.hidden_feed_users(hidden_user_id, user_id)';
        EXECUTE 'ALTER TABLE impacta.hidden_feed_users ENABLE ROW LEVEL SECURITY';
        EXECUTE 'DROP POLICY IF EXISTS hidden_feed_users_owner ON impacta.hidden_feed_users';
        EXECUTE $policy$
            CREATE POLICY hidden_feed_users_owner ON impacta.hidden_feed_users
                FOR ALL TO impacta_app
                USING (user_id = impacta.current_request_user_id())
                WITH CHECK (user_id = impacta.current_request_user_id())
        $policy$;
        EXECUTE 'REVOKE ALL ON TABLE impacta.hidden_feed_users FROM PUBLIC, impacta_auth, impacta_media';
        EXECUTE 'GRANT SELECT, INSERT, DELETE ON TABLE impacta.hidden_feed_users TO impacta_app';
        EXECUTE $comment$
            COMMENT ON TABLE impacta.hidden_feed_users IS
                'Perfis que o utilizador escolheu ocultar do próprio feed; a preferência permanece entre sessões.'
        $comment$;
    ELSE
        -- Uma tabela preexistente de outro proprietário só é reutilizada se
        -- já tiver exactamente os controlos de acesso desta migração.
        IF NOT EXISTS (
            SELECT 1 FROM pg_class
             WHERE oid = 'impacta.hidden_feed_users'::regclass AND relrowsecurity
        ) OR NOT EXISTS (
            SELECT 1 FROM pg_policies
             WHERE schemaname = 'impacta' AND tablename = 'hidden_feed_users'
               AND policyname = 'hidden_feed_users_owner' AND cmd = 'ALL'
               AND roles @> ARRAY['impacta_app']::NAME[]
               AND regexp_replace(qual, '\s+', '', 'g') = '(user_id=current_request_user_id())'
               AND regexp_replace(with_check, '\s+', '', 'g') = '(user_id=current_request_user_id())'
        ) OR to_regclass('impacta.hidden_feed_users_target_idx') IS NULL
          OR NOT has_table_privilege('impacta_app', 'impacta.hidden_feed_users', 'SELECT')
          OR NOT has_table_privilege('impacta_app', 'impacta.hidden_feed_users', 'INSERT')
          OR NOT has_table_privilege('impacta_app', 'impacta.hidden_feed_users', 'DELETE')
          OR obj_description('impacta.hidden_feed_users'::regclass, 'pg_class') IS DISTINCT FROM
             'Perfis que o utilizador escolheu ocultar do próprio feed; a preferência permanece entre sessões.' THEN
            RAISE EXCEPTION 'A tabela preexistente impacta.hidden_feed_users não pertence ao migrador e não passou a validação de segurança; nenhum acesso foi alterado.';
        END IF;
    END IF;
END;
$validate_hidden_feed_users$;

COMMIT;
