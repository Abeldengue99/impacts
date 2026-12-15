-- Executar no pgAdmin ligado a impacta_local como postgres.
BEGIN;

CREATE OR REPLACE FUNCTION impacta.get_public_game_leaderboard(
    p_game_type TEXT,
    p_from_date DATE,
    p_to_date DATE,
    p_scope TEXT
)
RETURNS TABLE (
    "position" BIGINT,
    user_id UUID,
    display_name TEXT,
    handle TEXT,
    avatar_media_id UUID,
    user_verified BOOLEAN,
    institution_name TEXT,
    institution_acronym TEXT,
    institution_verified BOOLEAN,
    score INTEGER,
    players_count INTEGER,
    games_played INTEGER
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, impacta
SET row_security = off
AS $$
BEGIN
    IF p_game_type IS NULL
       OR p_game_type NOT IN ('quiz', 'logic', 'sumbreak', 'zip', 'patches', 'sudoku', 'tango', 'queens')
       OR p_from_date IS NULL OR p_to_date IS NULL OR p_from_date > p_to_date
       OR p_scope IS NULL OR p_scope NOT IN ('players', 'institutions') THEN
        RETURN;
    END IF;

    IF p_scope = 'players' THEN
        RETURN QUERY
        WITH totals AS (
            SELECT a.user_id, SUM(a.score)::INTEGER AS total_score,
                   COUNT(*)::INTEGER AS total_games,
                   SUM(a.duration_ms)::BIGINT AS total_duration
              FROM impacta.game_attempts a
              JOIN impacta.game_preferences preference
                ON preference.user_id = a.user_id
               AND preference.leaderboard_opt_in = TRUE
              JOIN impacta.users u ON u.id = a.user_id
             WHERE a.game_type = p_game_type
               AND a.game_date BETWEEN p_from_date AND p_to_date
               AND a.completed_at IS NOT NULL
               AND u.status = 'active'
               AND u.deleted_at IS NULL
               AND u.deletion_requested_at IS NULL
             GROUP BY a.user_id
        ), ranked AS (
            SELECT ROW_NUMBER() OVER (
                       ORDER BY totals.total_score DESC, totals.total_games DESC, totals.total_duration ASC, totals.user_id
                   ) AS rank_position,
                   totals.user_id, totals.total_score, totals.total_games
              FROM totals
        )
        SELECT ranked.rank_position, u.id,
               COALESCE(u.display_name, 'Membro Impactaao')::TEXT,
               COALESCE(u.handle, '')::TEXT,
               u.avatar_media_id, u.is_verified,
               NULL::TEXT, NULL::TEXT, FALSE,
               ranked.total_score, NULL::INTEGER, ranked.total_games
          FROM ranked
          JOIN impacta.users u ON u.id = ranked.user_id
         ORDER BY ranked.rank_position;
        RETURN;
    END IF;

    RETURN QUERY
    WITH eligible AS (
        SELECT a.user_id, a.score, a.duration_ms, u.institution_id
          FROM impacta.game_attempts a
          JOIN impacta.game_preferences preference
            ON preference.user_id = a.user_id
           AND preference.leaderboard_opt_in = TRUE
          JOIN impacta.users u ON u.id = a.user_id
         WHERE a.game_type = p_game_type
           AND a.game_date BETWEEN p_from_date AND p_to_date
           AND a.completed_at IS NOT NULL
           AND u.institution_id IS NOT NULL
           AND u.status = 'active'
           AND u.deleted_at IS NULL
           AND u.deletion_requested_at IS NULL
    ), player_totals AS (
        SELECT eligible.institution_id, eligible.user_id, SUM(eligible.score)::INTEGER AS total_score,
               COUNT(*)::INTEGER AS total_games,
               SUM(eligible.duration_ms)::BIGINT AS total_duration
          FROM eligible
         GROUP BY eligible.institution_id, eligible.user_id
    ), totals AS (
        SELECT i.id AS institution_id, i.name::TEXT AS name,
               COALESCE(i.acronym, '')::TEXT AS acronym,
               i.is_verified,
               ROUND(AVG(player_totals.total_score))::INTEGER AS total_score,
               COUNT(*)::INTEGER AS total_players,
               SUM(player_totals.total_games)::INTEGER AS total_games,
               ROUND(AVG(player_totals.total_duration))::BIGINT AS average_duration
          FROM player_totals
          JOIN impacta.institutions i ON i.id = player_totals.institution_id
         GROUP BY i.id, i.name, i.acronym, i.is_verified
    ), ranked AS (
        SELECT ROW_NUMBER() OVER (
                   ORDER BY total_score DESC, total_players DESC, average_duration ASC, institution_id
               ) AS rank_position,
               name, acronym, is_verified, total_score, total_players, total_games
          FROM totals
    )
    SELECT ranked.rank_position, NULL::UUID, NULL::TEXT, NULL::TEXT, NULL::UUID, FALSE,
           ranked.name, ranked.acronym, ranked.is_verified,
           ranked.total_score, ranked.total_players, ranked.total_games
      FROM ranked
     ORDER BY ranked.rank_position;
END;
$$;

REVOKE ALL ON FUNCTION impacta.get_public_game_leaderboard(TEXT, DATE, DATE, TEXT)
    FROM PUBLIC, impacta_auth, impacta_media;
GRANT EXECUTE ON FUNCTION impacta.get_public_game_leaderboard(TEXT, DATE, DATE, TEXT)
    TO impacta_app;

COMMENT ON FUNCTION impacta.get_public_game_leaderboard(TEXT, DATE, DATE, TEXT) IS
    'Returns all completed game results from active accounts that explicitly opted into public leaderboards. Explicit leaderboard consent keeps results visible during a profile pause; deleted, deactivated, and deletion-pending accounts remain excluded.';

INSERT INTO public.impacta_schema_migrations (version, checksum)
VALUES ('059_include_opted_in_paused_profiles_in_game_leaderboard.sql', 'd151ce79ec9d9a5ca7fd1dc5c1c554570e31abda6f79717b43d45867a2629245')
ON CONFLICT (version) DO NOTHING;

DO $migration_registration$
DECLARE recorded_checksum TEXT;
BEGIN
    SELECT btrim(checksum) INTO recorded_checksum
      FROM public.impacta_schema_migrations
     WHERE version = '059_include_opted_in_paused_profiles_in_game_leaderboard.sql';
    IF recorded_checksum IS DISTINCT FROM 'd151ce79ec9d9a5ca7fd1dc5c1c554570e31abda6f79717b43d45867a2629245' THEN
        RAISE EXCEPTION 'Migration 059 checksum mismatch; no migration was registered.';
    END IF;
END
$migration_registration$;

COMMIT;
