-- Executar no pgAdmin ligado a impacta_local como postgres.
-- Amplia os tipos aceites em tentativas diarias; nao altera resultados existentes.
BEGIN;

ALTER TABLE impacta.game_attempts
    DROP CONSTRAINT IF EXISTS game_attempts_game_type_check;
ALTER TABLE impacta.game_attempts
    ADD CONSTRAINT game_attempts_game_type_check CHECK (
        game_type IN ('quiz', 'logic', 'sumbreak', 'zip', 'patches', 'sudoku', 'tango', 'queens')
    );

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = 'impacta.game_attempts'::regclass
           AND conname = 'game_attempts_game_type_check' AND contype = 'c'
    ) THEN
        RAISE EXCEPTION 'Daily game types constraint was not installed.';
    END IF;
END
$$;

COMMENT ON COLUMN impacta.game_attempts.game_type IS
    'Daily game key: quiz, logic, sumbreak, zip, patches, sudoku, tango or queens.';

INSERT INTO public.impacta_schema_migrations (version, checksum)
VALUES ('055_expanded_daily_game_types.sql', 'fdd6ffeca226bbb28ecdecb5b5c0a1cfef8384caaccf272024dadd4e55a935c8')
ON CONFLICT (version) DO NOTHING;
DO $migration_registration$
DECLARE recorded_checksum text;
BEGIN
  SELECT btrim(checksum) INTO recorded_checksum
    FROM public.impacta_schema_migrations
   WHERE version = '055_expanded_daily_game_types.sql';
  IF recorded_checksum IS DISTINCT FROM 'fdd6ffeca226bbb28ecdecb5b5c0a1cfef8384caaccf272024dadd4e55a935c8' THEN
    RAISE EXCEPTION 'Migration 055 checksum mismatch; no migration was registered.';
  END IF;
END
$migration_registration$;
COMMIT;
