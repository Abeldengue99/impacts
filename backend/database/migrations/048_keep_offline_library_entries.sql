BEGIN;

-- A relacao com a publicacao serve para validar a gravacao inicial. Depois de
-- guardado, o registo pertence a biblioteca da conta ate remocao explicita.
-- Bases antigas podem ja nao ter esta constraint, por isso evita DDL nesse caso.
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

COMMIT;
