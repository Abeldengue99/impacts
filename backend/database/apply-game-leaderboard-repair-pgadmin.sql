-- Executar no Query Tool do pgAdmin ligado a impacta_local como postgres.
-- Reconcilia a migra??o 053 j? instalada e corrige a classifica??o p?blica (058).
-- A transac??o inteira ? revertida se alguma valida??o ou migra??o falhar.
BEGIN;

CREATE TABLE IF NOT EXISTS impacta.game_questions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    stable_key VARCHAR(80) NOT NULL UNIQUE DEFAULT gen_random_uuid()::text,
    topic VARCHAR(80) NOT NULL CHECK (length(btrim(topic)) BETWEEN 2 AND 80),
    prompt VARCHAR(500) NOT NULL CHECK (length(btrim(prompt)) BETWEEN 8 AND 500),
    options JSONB NOT NULL CHECK (jsonb_typeof(options) = 'array' AND jsonb_array_length(options) = 4),
    correct_index SMALLINT NOT NULL CHECK (correct_index BETWEEN 0 AND 3),
    explanation VARCHAR(1200) NOT NULL CHECK (length(btrim(explanation)) BETWEEN 3 AND 1200),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_by UUID REFERENCES impacta.users(id) ON DELETE SET NULL,
    updated_by UUID REFERENCES impacta.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS game_questions_active_key_idx
    ON impacta.game_questions (is_active, stable_key);

CREATE TABLE IF NOT EXISTS impacta.game_attempt_challenge_snapshots (
    user_id UUID NOT NULL REFERENCES impacta.users(id) ON DELETE CASCADE,
    game_date DATE NOT NULL,
    game_type VARCHAR(12) NOT NULL CHECK (game_type = 'quiz'),
    question_snapshot JSONB NOT NULL CHECK (jsonb_typeof(question_snapshot) = 'object'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (user_id, game_date, game_type)
);

INSERT INTO impacta.game_questions (stable_key, topic, prompt, options, correct_index, explanation, is_active)
VALUES
    ('db-primary-key', 'Tecnologia', 'Numa tabela relacional, para que serve principalmente uma chave primária?', '["Identificar cada registo de forma única","Ordenar automaticamente todas as colunas","Encriptar os dados da tabela","Criar uma cópia de segurança"]'::jsonb, 0, 'A chave primária identifica cada registo e não pode repetir-se.', TRUE),
    ('http-404', 'Tecnologia', 'O que indica normalmente uma resposta HTTP 404?', '["O recurso pedido não foi encontrado","A ligação foi encriptada","O servidor concluiu uma cópia de segurança","O utilizador iniciou sessão"]'::jsonb, 0, 'O código 404 indica que o servidor não encontrou o recurso pedido.', TRUE),
    ('binary-1010', 'Tecnologia', 'Qual é o valor decimal do número binário 1010?', '["10","8","12","14"]'::jsonb, 0, '1010₂ = 1×8 + 0×4 + 1×2 + 0×1 = 10.', TRUE),
    ('ram-memory', 'Tecnologia', 'Qual destas memórias perde normalmente os dados quando o computador é desligado?', '["RAM","SSD","Disco rígido","Memória USB"]'::jsonb, 0, 'A RAM é volátil: mantém os dados enquanto recebe energia.', TRUE),
    ('https-purpose', 'Tecnologia', 'Qual é uma função importante do HTTPS?', '["Proteger a comunicação entre o navegador e o servidor","Impedir todos os erros num site","Aumentar o espaço do disco","Substituir a palavra-passe do utilizador"]'::jsonb, 0, 'HTTPS usa TLS para proteger a comunicação e ajudar a confirmar a identidade do servidor.', TRUE),
    ('sql-select', 'Tecnologia', 'Que comando SQL é usado para consultar dados?', '["SELECT","RENAME","PAINT","CONNECT"]'::jsonb, 0, 'SELECT lê linhas e colunas de uma ou mais tabelas.', TRUE),
    ('percent-15', 'Matemática', 'Quanto é 15% de 200?', '["30","15","20","35"]'::jsonb, 0, '15% de 200 é 0,15 × 200 = 30.', TRUE),
    ('fraction-34', 'Matemática', 'A que número decimal corresponde 3/4?', '["0,75","0,34","1,25","0,25"]'::jsonb, 0, '3 dividido por 4 é igual a 0,75.', TRUE),
    ('rectangle-area', 'Matemática', 'Como se calcula a área de um rectângulo?', '["Comprimento × largura","Comprimento + largura","2 × comprimento + largura","Comprimento ÷ largura"]'::jsonb, 0, 'A área de um rectângulo é o produto do comprimento pela largura.', TRUE),
    ('mean-value', 'Matemática', 'Qual é a média aritmética de 4, 6 e 8?', '["6","5","7","18"]'::jsonb, 0, 'Somamos os valores e dividimos pela quantidade: (4 + 6 + 8) ÷ 3 = 6.', TRUE),
    ('inflation', 'Economia', 'O que descreve melhor a inflação?', '["A subida generalizada dos preços ao longo do tempo","A redução de todas as taxas de juro","O aumento da produção de uma única empresa","A troca de uma moeda por outra"]'::jsonb, 0, 'Inflação é o aumento sustentado do nível geral de preços, que reduz o poder de compra.', TRUE),
    ('opportunity-cost', 'Economia', 'Em economia, o custo de oportunidade é…', '["O valor da melhor alternativa de que se abdica","O preço mais alto de um produto","O total de impostos pagos por uma empresa","O custo de transportar mercadorias"]'::jsonb, 0, 'Escolher uma opção significa abdicar da melhor alternativa disponível.', TRUE),
    ('gdp', 'Economia', 'O que procura medir o Produto Interno Bruto (PIB)?', '["O valor dos bens e serviços finais produzidos no país num período","A quantidade de dinheiro guardada pelos bancos","O número de empresas registadas","A soma das exportações sem as importações"]'::jsonb, 0, 'O PIB mede o valor da produção final realizada dentro de um país num período.', TRUE),
    ('demand', 'Economia', 'Mantendo outros factores iguais, o que tende a acontecer à quantidade procurada quando o preço sobe?', '["Tende a diminuir","Tende sempre a duplicar","Não pode mudar","Transforma-se em oferta"]'::jsonb, 0, 'Pela lei da procura, um preço mais alto tende a reduzir a quantidade procurada.', TRUE),
    ('presumption-innocence', 'Cidadania e Direito', 'O que significa a presunção de inocência?', '["A pessoa é considerada inocente até a culpa ser legalmente provada","Qualquer acusação deve ser automaticamente aceite","Apenas testemunhas podem recorrer ao tribunal","Uma investigação termina sempre sem julgamento"]'::jsonb, 0, 'A presunção de inocência protege a pessoa acusada até que a culpa seja provada segundo a lei.', TRUE),
    ('data-minimization', 'Cidadania e Direito', 'Ao recolher dados pessoais, qual é uma prática prudente?', '["Recolher apenas os dados necessários para a finalidade explicada","Pedir todos os dados possíveis, mesmo sem uso previsto","Publicar os dados para facilitar o acesso","Guardar palavras-passe em texto simples"]'::jsonb, 0, 'A minimização de dados reduz exposição e limita a recolha ao que é necessário.', TRUE),
    ('angola-independence', 'Angola', 'Em que data Angola proclamou a independência?', '["11 de Novembro de 1975","4 de Fevereiro de 1961","25 de Abril de 1974","17 de Setembro de 1979"]'::jsonb, 0, 'A independência de Angola foi proclamada a 11 de Novembro de 1975.', TRUE),
    ('angola-capital', 'Angola', 'Qual é a capital de Angola?', '["Luanda","Huambo","Benguela","Lubango"]'::jsonb, 0, 'Luanda é a capital de Angola.', TRUE),
    ('photosynthesis', 'Ciências', 'Que processo permite às plantas usar luz para produzir açúcares?', '["Fotossíntese","Fermentação","Condensação","Erosão"]'::jsonb, 0, 'Na fotossíntese, as plantas usam luz, água e dióxido de carbono para produzir açúcares.', TRUE),
    ('water-formula', 'Ciências', 'Qual é a fórmula química da água?', '["H₂O","CO₂","NaCl","O₂"]'::jsonb, 0, 'Cada molécula de água contém dois átomos de hidrogénio e um de oxigénio.', TRUE),
    ('earth-rotation', 'Ciências', 'Que movimento da Terra explica a alternância entre dia e noite?', '["A rotação em torno do próprio eixo","A translação em torno do Sol","A mudança das estações","A inclinação da Lua"]'::jsonb, 0, 'A Terra roda sobre o próprio eixo aproximadamente uma vez a cada 24 horas.', TRUE),
    ('scientific-control', 'Ciências', 'Num ensaio, porque é útil manter constantes as variáveis que não estão a ser estudadas?', '["Para perceber melhor o efeito da variável que está a ser testada","Para garantir que todos os resultados serão iguais","Para evitar registar observações","Para substituir a hipótese por uma opinião"]'::jsonb, 0, 'Controlar outras variáveis ajuda a relacionar o resultado com o factor que está a ser testado.', TRUE),
    ('source-evaluation', 'Literacia', 'Qual é a melhor primeira atitude ao encontrar uma afirmação surpreendente na internet?', '["Confirmar a fonte e procurar confirmação independente","Partilhar imediatamente com toda a gente","Confiar apenas no número de gostos","Assumir que uma imagem prova a afirmação"]'::jsonb, 0, 'Verificar autoria, data e fontes independentes ajuda a avaliar a fiabilidade da informação.', TRUE),
    ('password-security', 'Literacia digital', 'Qual destas opções protege melhor as contas online?', '["Usar palavras-passe únicas e activar autenticação em dois factores","Reutilizar a mesma palavra-passe em todos os sites","Enviar a palavra-passe por mensagem","Guardar a palavra-passe num comentário público"]'::jsonb, 0, 'Palavras-passe únicas limitam o impacto de fugas; a autenticação em dois factores acrescenta uma camada de protecção.', TRUE)
ON CONFLICT (stable_key) DO NOTHING;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conrelid = 'impacta.game_questions'::regclass
          AND conname = 'game_questions_pkey' AND contype = 'p'
    ) OR NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conrelid = 'impacta.game_questions'::regclass
          AND conname = 'game_questions_stable_key_key' AND contype = 'u'
    ) OR NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conrelid = 'impacta.game_questions'::regclass
          AND conname = 'game_questions_correct_index_check' AND contype = 'c'
    ) OR NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conrelid = 'impacta.game_questions'::regclass
          AND conname = 'game_questions_options_check' AND contype = 'c'
    ) OR NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conrelid = 'impacta.game_attempt_challenge_snapshots'::regclass
          AND conname = 'game_attempt_challenge_snapshots_pkey' AND contype = 'p'
    ) OR NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conrelid = 'impacta.game_attempt_challenge_snapshots'::regclass
          AND conname = 'game_attempt_challenge_snapshots_user_id_fkey' AND contype = 'f'
    ) THEN
        RAISE EXCEPTION 'Existing game question tables do not match migration 053; no data was changed.';
    END IF;
END
$$;

ALTER TABLE impacta.game_questions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS game_questions_read_active_or_admin ON impacta.game_questions;
DROP POLICY IF EXISTS game_questions_admin_insert ON impacta.game_questions;
DROP POLICY IF EXISTS game_questions_admin_update ON impacta.game_questions;
CREATE POLICY game_questions_read_active_or_admin ON impacta.game_questions
    FOR SELECT TO impacta_app
    USING (is_active = TRUE OR impacta.has_privileged_role('admin'));
CREATE POLICY game_questions_admin_insert ON impacta.game_questions
    FOR INSERT TO impacta_app
    WITH CHECK (impacta.has_privileged_role('admin'));
CREATE POLICY game_questions_admin_update ON impacta.game_questions
    FOR UPDATE TO impacta_app
    USING (impacta.has_privileged_role('admin'))
    WITH CHECK (impacta.has_privileged_role('admin'));

ALTER TABLE impacta.game_attempt_challenge_snapshots ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS game_attempt_challenge_snapshots_read_self ON impacta.game_attempt_challenge_snapshots;
DROP POLICY IF EXISTS game_attempt_challenge_snapshots_create_self ON impacta.game_attempt_challenge_snapshots;
CREATE POLICY game_attempt_challenge_snapshots_read_self ON impacta.game_attempt_challenge_snapshots
    FOR SELECT TO impacta_app
    USING (user_id = impacta.current_request_user_id());
CREATE POLICY game_attempt_challenge_snapshots_create_self ON impacta.game_attempt_challenge_snapshots
    FOR INSERT TO impacta_app
    WITH CHECK (
        user_id = impacta.current_request_user_id()
        AND game_type = 'quiz'
        AND EXISTS (
            SELECT 1 FROM impacta.game_attempts attempt
             WHERE attempt.user_id = game_attempt_challenge_snapshots.user_id
               AND attempt.game_date = game_attempt_challenge_snapshots.game_date
               AND attempt.game_type = game_attempt_challenge_snapshots.game_type
               AND attempt.question_count = 5
        )
    );

GRANT SELECT (id, stable_key, topic, prompt, options, correct_index, explanation,
    is_active, created_by, updated_by, created_at, updated_at)
    ON impacta.game_questions TO impacta_app;
GRANT INSERT (topic, prompt, options, correct_index, explanation, is_active, created_by, updated_by)
    ON impacta.game_questions TO impacta_app;
GRANT UPDATE (topic, prompt, options, correct_index, explanation, is_active, updated_by, updated_at)
    ON impacta.game_questions TO impacta_app;

GRANT SELECT (user_id, game_date, game_type, question_snapshot, created_at)
    ON impacta.game_attempt_challenge_snapshots TO impacta_app;
GRANT INSERT (user_id, game_date, game_type, question_snapshot)
    ON impacta.game_attempt_challenge_snapshots TO impacta_app;

COMMENT ON TABLE impacta.game_questions IS 'Banco de perguntas educativas gerido pela administração.';
COMMENT ON TABLE impacta.game_attempt_challenge_snapshots IS 'Cópia imutável do desafio e das respostas para preservar cada tentativa diária.';

INSERT INTO public.impacta_schema_migrations (version, checksum)
VALUES ('053_admin_game_question_bank.sql', '3e836b925943ce151c932de8ee5cc0cf01be432b81112c7b13ccdbed8b56376c')
ON CONFLICT (version) DO NOTHING;
DO $migration_registration$
DECLARE recorded_checksum text;
BEGIN
  SELECT btrim(checksum) INTO recorded_checksum
    FROM public.impacta_schema_migrations
   WHERE version = '053_admin_game_question_bank.sql';
  IF recorded_checksum IS DISTINCT FROM '3e836b925943ce151c932de8ee5cc0cf01be432b81112c7b13ccdbed8b56376c' THEN
    RAISE EXCEPTION 'Migration 053 checksum mismatch; no migration was registered.';
  END IF;
END
$migration_registration$;

-- Corrigir refer?ncias amb?guas da fun??o de classifica??o.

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
               AND u.account_paused_at IS NULL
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
           AND u.account_paused_at IS NULL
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
    'Returns all completed game results from active accounts that explicitly opted into public leaderboards. The consent overrides general profile visibility for this limited ranking data.';


INSERT INTO public.impacta_schema_migrations (version, checksum)
VALUES ('058_fix_public_game_leaderboard_ambiguity.sql', '22d51faa5ea5413f7979251a39537b07fcabdd7bcfbe234c25b1801ce0e0e16e')
ON CONFLICT (version) DO NOTHING;

DO $migration_registration$
DECLARE recorded_checksum TEXT;
BEGIN
    SELECT btrim(checksum) INTO recorded_checksum
      FROM public.impacta_schema_migrations
     WHERE version = '058_fix_public_game_leaderboard_ambiguity.sql';
    IF recorded_checksum IS DISTINCT FROM '22d51faa5ea5413f7979251a39537b07fcabdd7bcfbe234c25b1801ce0e0e16e' THEN
        RAISE EXCEPTION 'Migration 058 checksum mismatch; no migration was registered.';
    END IF;
END
$migration_registration$;


COMMIT;
-- Verifica??o de execu??o: 8 jogos x 2 classifica??es x 2 per?odos.
WITH games(game_type) AS (
    VALUES ('quiz'), ('logic'), ('sumbreak'), ('zip'), ('patches'), ('sudoku'), ('tango'), ('queens')
), scopes(scope) AS (
    VALUES ('players'), ('institutions')
), periods(period, from_date, to_date) AS (
    SELECT 'today'::TEXT, CURRENT_DATE, CURRENT_DATE
    UNION ALL
    SELECT '7_days'::TEXT, CURRENT_DATE - 6, CURRENT_DATE
), calls AS (
    SELECT games.game_type, scopes.scope, periods.period, result."position" AS rank_position
      FROM games
      CROSS JOIN scopes
      CROSS JOIN periods
      LEFT JOIN LATERAL impacta.get_public_game_leaderboard(
          games.game_type, periods.from_date, periods.to_date, scopes.scope
      ) AS result ON TRUE
)
SELECT game_type, scope, period, COUNT(rank_position)::INTEGER AS entries
  FROM calls
 GROUP BY game_type, scope, period
 ORDER BY game_type, scope, period;
