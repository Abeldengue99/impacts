-- Executar no pgAdmin ligado como postgres, na mesma base usada pela API.
-- O papel impacta_migrator nao e dono desta tabela na base local atual.
BEGIN;

DO $offline_library_retention$
BEGIN
    IF EXISTS (
        SELECT 1
          FROM pg_constraint
         WHERE conrelid = to_regclass('impacta.user_offline_materials')
           AND conname = 'user_offline_materials_post_media_fk'
    ) THEN
        ALTER TABLE impacta.user_offline_materials
            DROP CONSTRAINT user_offline_materials_post_media_fk;
    END IF;
END;
$offline_library_retention$;

-- O grant-runtime.sql revoga privilegios globais antes de reaplicar a lista
-- explicita; repoe os acessos minimos usados pela API e preserva o RLS.
GRANT SELECT, INSERT, DELETE ON TABLE impacta.user_offline_materials TO impacta_app;
GRANT SELECT, INSERT ON TABLE impacta.post_material_events TO impacta_app;
GRANT USAGE, SELECT ON SEQUENCE impacta.post_material_events_id_seq TO impacta_app;

DO $migration_check$
DECLARE
    existing_checksum CHAR(64);
BEGIN
    SELECT checksum INTO existing_checksum
      FROM public.impacta_schema_migrations
     WHERE version = '048_keep_offline_library_entries.sql';

    IF FOUND AND BTRIM(existing_checksum) <> '19e2bbfdcc6471bf0a10c5df87d53f2ecfda6aafb8b325254fc25e0a7b2cb5d3' THEN
        RAISE EXCEPTION 'A migracao 048 ja existe com outro checksum. Revise o historico antes de continuar.';
    END IF;
END;
$migration_check$;

INSERT INTO public.impacta_schema_migrations (version, checksum)
VALUES ('048_keep_offline_library_entries.sql', '19e2bbfdcc6471bf0a10c5df87d53f2ecfda6aafb8b325254fc25e0a7b2cb5d3')
ON CONFLICT (version) DO NOTHING;

COMMIT;
