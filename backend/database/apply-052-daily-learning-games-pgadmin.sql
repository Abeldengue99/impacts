-- Executar no pgAdmin ligado a impacta_local como postgres.
-- Aplica a migracao 052 e regista o checksum esperado pelo migrador da aplicacao.
BEGIN;
CREATE TABLE IF NOT EXISTS impacta.game_preferences (
    user_id UUID PRIMARY KEY REFERENCES impacta.users(id) ON DELETE CASCADE,
    leaderboard_opt_in BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS impacta.game_attempts (
    user_id UUID NOT NULL REFERENCES impacta.users(id) ON DELETE CASCADE,
    game_date DATE NOT NULL,
    game_type VARCHAR(12) NOT NULL CHECK (game_type IN ('quiz', 'logic')),
    started_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    completed_at TIMESTAMPTZ,
    question_count SMALLINT NOT NULL CHECK (question_count BETWEEN 1 AND 10),
    answers JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(answers) = 'array'),
    score SMALLINT CHECK (score BETWEEN 0 AND 1000),
    correct_count SMALLINT CHECK (correct_count BETWEEN 0 AND question_count),
    duration_ms INTEGER CHECK (duration_ms BETWEEN 0 AND 86400000),
    PRIMARY KEY (user_id, game_date, game_type),
    CONSTRAINT ck_game_attempt_completion CHECK (
        (completed_at IS NULL AND score IS NULL AND correct_count IS NULL AND duration_ms IS NULL)
        OR
        (completed_at IS NOT NULL AND score IS NOT NULL AND correct_count IS NOT NULL
         AND duration_ms IS NOT NULL AND completed_at >= started_at)
    )
);

CREATE INDEX IF NOT EXISTS game_attempts_daily_leaderboard_idx
    ON impacta.game_attempts (game_date DESC, game_type, score DESC, duration_ms ASC)
    WHERE completed_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS game_attempts_player_history_idx
    ON impacta.game_attempts (user_id, game_type, game_date DESC)
    WHERE completed_at IS NOT NULL;

-- A base local pode já conter estas tabelas, por exemplo após uma preparação
-- manual no pgAdmin. Recusa um esquema incompatível em vez de o sobrescrever.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = 'impacta.game_preferences'::regclass
           AND conname = 'game_preferences_pkey' AND contype = 'p'
    ) OR NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = 'impacta.game_preferences'::regclass
           AND conname = 'game_preferences_user_id_fkey' AND contype = 'f'
    ) OR NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = 'impacta.game_attempts'::regclass
           AND conname = 'game_attempts_pkey' AND contype = 'p'
    ) OR NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = 'impacta.game_attempts'::regclass
           AND conname = 'game_attempts_user_id_fkey' AND contype = 'f'
    ) OR NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = 'impacta.game_attempts'::regclass
           AND conname = 'ck_game_attempt_completion' AND contype = 'c'
    ) THEN
        RAISE EXCEPTION 'Existing game tables do not match migration 052; no data was changed.';
    END IF;
END
$$;

ALTER TABLE impacta.game_preferences ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS game_preferences_read_self_or_opted_in ON impacta.game_preferences;
DROP POLICY IF EXISTS game_preferences_create_self ON impacta.game_preferences;
DROP POLICY IF EXISTS game_preferences_update_self ON impacta.game_preferences;
CREATE POLICY game_preferences_read_self_or_opted_in ON impacta.game_preferences
    FOR SELECT TO impacta_app
    USING (user_id = impacta.current_request_user_id() OR leaderboard_opt_in = TRUE);
CREATE POLICY game_preferences_create_self ON impacta.game_preferences
    FOR INSERT TO impacta_app
    WITH CHECK (user_id = impacta.current_request_user_id());
CREATE POLICY game_preferences_update_self ON impacta.game_preferences
    FOR UPDATE TO impacta_app
    USING (user_id = impacta.current_request_user_id())
    WITH CHECK (user_id = impacta.current_request_user_id());

ALTER TABLE impacta.game_attempts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS game_attempts_read_self_or_leaderboard ON impacta.game_attempts;
DROP POLICY IF EXISTS game_attempts_create_self ON impacta.game_attempts;
DROP POLICY IF EXISTS game_attempts_update_own_unfinished ON impacta.game_attempts;
CREATE POLICY game_attempts_read_self_or_leaderboard ON impacta.game_attempts
    FOR SELECT TO impacta_app
    USING (
        user_id = impacta.current_request_user_id()
        OR (
            completed_at IS NOT NULL
            AND EXISTS (
                SELECT 1 FROM impacta.game_preferences preference
                 WHERE preference.user_id = game_attempts.user_id
                   AND preference.leaderboard_opt_in = TRUE
            )
        )
    );
CREATE POLICY game_attempts_create_self ON impacta.game_attempts
    FOR INSERT TO impacta_app
    WITH CHECK (
        user_id = impacta.current_request_user_id()
        AND completed_at IS NULL AND score IS NULL AND correct_count IS NULL AND duration_ms IS NULL
        AND answers = '[]'::jsonb
    );
CREATE POLICY game_attempts_update_own_unfinished ON impacta.game_attempts
    FOR UPDATE TO impacta_app
    USING (user_id = impacta.current_request_user_id() AND completed_at IS NULL)
    WITH CHECK (user_id = impacta.current_request_user_id());

REVOKE ALL ON TABLE impacta.game_preferences, impacta.game_attempts FROM PUBLIC;

GRANT SELECT (user_id, leaderboard_opt_in) ON impacta.game_preferences TO impacta_app;
GRANT INSERT (user_id, leaderboard_opt_in) ON impacta.game_preferences TO impacta_app;
GRANT UPDATE (leaderboard_opt_in) ON impacta.game_preferences TO impacta_app;

GRANT SELECT (user_id, game_date, game_type, started_at, completed_at, question_count,
    answers, score, correct_count, duration_ms) ON impacta.game_attempts TO impacta_app;
GRANT INSERT (user_id, game_date, game_type, question_count) ON impacta.game_attempts TO impacta_app;
GRANT UPDATE (answers, completed_at, score, correct_count, duration_ms)
    ON impacta.game_attempts TO impacta_app;

COMMENT ON TABLE impacta.game_attempts IS 'Tentativas dos desafios educativos diários; uma tentativa por pessoa, dia e jogo.';
COMMENT ON TABLE impacta.game_preferences IS 'Controla a participação voluntária nas classificações públicas dos jogos.';

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('052_daily_learning_games.sql', 'fd2555ba1f14c2be724afe4c40d7d5406949ecd2bc09f43c275805009e902a05') ON CONFLICT (version) DO NOTHING;
DO $$ DECLARE recorded_checksum text; BEGIN SELECT btrim(checksum) INTO recorded_checksum FROM public.impacta_schema_migrations WHERE version = '052_daily_learning_games.sql'; IF recorded_checksum IS DISTINCT FROM 'fd2555ba1f14c2be724afe4c40d7d5406949ecd2bc09f43c275805009e902a05' THEN RAISE EXCEPTION 'Checksum de 052_daily_learning_games.sql divergente'; END IF; END $$;
COMMIT;
