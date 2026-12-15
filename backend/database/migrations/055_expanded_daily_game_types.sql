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

COMMIT;
