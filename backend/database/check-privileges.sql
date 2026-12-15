-- Verificação de segurança executada na integração contínua depois de grant-runtime.sql.
DO $$
BEGIN
    IF has_table_privilege('impacta_app', 'impacta.user_credentials', 'SELECT') THEN
        RAISE EXCEPTION 'impacta_app nao pode ler credenciais';
    END IF;
    IF has_column_privilege('impacta_app', 'impacta.users', 'status', 'SELECT') THEN
        RAISE EXCEPTION 'impacta_app nao pode ler o estado interno da conta';
    END IF;
    IF has_column_privilege('impacta_app', 'impacta.users', 'status', 'UPDATE') THEN
        RAISE EXCEPTION 'impacta_app nao pode alterar o estado interno da conta';
    END IF;
    IF has_column_privilege('impacta_app', 'impacta.users', 'is_verified', 'UPDATE') THEN
        RAISE EXCEPTION 'impacta_app nao pode atribuir o selo verificado';
    END IF;
    IF NOT has_column_privilege('impacta_app', 'impacta.users', 'is_verified', 'SELECT') THEN
        RAISE EXCEPTION 'a API precisa de ler o selo verificado do perfil';
    END IF;
    IF NOT has_column_privilege('impacta_app', 'impacta.users', 'custom_institution_name', 'SELECT') THEN
        RAISE EXCEPTION 'a API precisa de ler a instituição personalizada do perfil';
    END IF;
    IF NOT has_column_privilege('impacta_app', 'impacta.users', 'custom_institution_name', 'UPDATE') THEN
        RAISE EXCEPTION 'a API precisa de guardar a instituição personalizada do perfil';
    END IF;
    IF NOT has_column_privilege('impacta_app', 'impacta.users', 'custom_institution_province', 'SELECT') THEN
        RAISE EXCEPTION 'a API precisa de ler a província da instituição personalizada';
    END IF;
    IF NOT has_column_privilege('impacta_app', 'impacta.users', 'custom_institution_province', 'UPDATE') THEN
        RAISE EXCEPTION 'a API precisa de guardar a província da instituição personalizada';
    END IF;
    IF NOT has_function_privilege('impacta_app', 'impacta.set_user_verification_status(uuid, boolean)', 'EXECUTE') THEN
        RAISE EXCEPTION 'a API precisa da função administrativa protegida para gerir selos';
    END IF;
    IF NOT has_table_privilege('impacta_app', 'impacta.user_two_factor_replay_counters', 'UPDATE') THEN
        RAISE EXCEPTION 'a API precisa de actualizar o contador TOTP do utilizador autenticado';
    END IF;
    IF NOT has_table_privilege('impacta_auth', 'impacta.user_two_factor_replay_counters', 'UPDATE') THEN
        RAISE EXCEPTION 'o serviço de autenticação precisa de actualizar o contador TOTP';
    END IF;
    IF NOT has_column_privilege('impacta_app', 'impacta.comments', 'media_asset_id', 'INSERT') THEN
        RAISE EXCEPTION 'a API precisa de inserir o anexo opcional nos comentarios';
    END IF;
    IF has_column_privilege('impacta_app', 'impacta.media_assets', 'storage_key', 'SELECT') THEN
        RAISE EXCEPTION 'impacta_app nao pode ler chaves de armazenamento directamente';
    END IF;
    IF has_table_privilege('impacta_app', 'impacta.posts', 'DELETE') THEN
        RAISE EXCEPTION 'publicacoes devem usar remocao logica';
    END IF;
    IF has_table_privilege('impacta_app', 'impacta.privileged_role_assignments', 'UPDATE') THEN
        RAISE EXCEPTION 'impacta_app nao pode promover utilizadores';
    END IF;
    IF NOT has_column_privilege('impacta_media', 'impacta.media_assets', 'storage_key', 'SELECT') THEN
        RAISE EXCEPTION 'o worker de ficheiros precisa de ler a chave em quarentena';
    END IF;
    IF has_column_privilege('impacta_media', 'impacta.media_assets', 'storage_key', 'UPDATE') THEN
        RAISE EXCEPTION 'o worker nao pode alterar a chave de armazenamento';
    END IF;
    IF has_column_privilege('impacta_media', 'impacta.media_assets', 'status', 'UPDATE') THEN
        RAISE EXCEPTION 'o worker deve publicar o resultado apenas pela função protegida';
    END IF;
    IF NOT has_function_privilege('impacta_media', 'impacta.finish_media_scan(uuid, character varying, bigint, bytea, character varying)', 'EXECUTE') THEN
        RAISE EXCEPTION 'o worker precisa da função protegida para concluir a análise';
    END IF;
    IF NOT has_function_privilege('impacta_app', 'impacta.get_poll_results(uuid)', 'EXECUTE') THEN
        RAISE EXCEPTION 'a API precisa do acesso agregado aos resultados das sondagens';
    END IF;
    IF NOT has_table_privilege('impacta_app', 'impacta.user_offline_materials', 'SELECT')
       OR NOT has_table_privilege('impacta_app', 'impacta.user_offline_materials', 'INSERT')
       OR NOT has_table_privilege('impacta_app', 'impacta.user_offline_materials', 'DELETE') THEN
        RAISE EXCEPTION 'a API precisa de ler, guardar e remover materiais da biblioteca offline';
    END IF;
    IF has_table_privilege('impacta_app', 'impacta.user_offline_materials', 'UPDATE') THEN
        RAISE EXCEPTION 'a API nao deve alterar entradas ja guardadas na biblioteca offline';
    END IF;
    IF NOT has_table_privilege('impacta_app', 'impacta.post_material_events', 'SELECT')
       OR NOT has_table_privilege('impacta_app', 'impacta.post_material_events', 'INSERT')
       OR NOT has_sequence_privilege('impacta_app', 'impacta.post_material_events_id_seq', 'USAGE') THEN
        RAISE EXCEPTION 'a API precisa de guardar e consultar eventos de leitura offline';
    END IF;
    IF has_table_privilege('impacta_auth', 'impacta.user_offline_materials', 'SELECT,INSERT,UPDATE,DELETE')
       OR has_table_privilege('impacta_media', 'impacta.user_offline_materials', 'SELECT,INSERT,UPDATE,DELETE') THEN
        RAISE EXCEPTION 'a biblioteca offline deve permanecer restrita a impacta_app';
    END IF;
    IF (SELECT relrowsecurity FROM pg_class WHERE oid = 'impacta.users'::regclass) IS DISTINCT FROM TRUE THEN
        RAISE EXCEPTION 'RLS tem de estar activo em users';
    END IF;
    IF (SELECT relrowsecurity FROM pg_class WHERE oid = 'impacta.messages'::regclass) IS DISTINCT FROM TRUE THEN
        RAISE EXCEPTION 'RLS tem de estar activo em messages';
    END IF;
END;
$$;
