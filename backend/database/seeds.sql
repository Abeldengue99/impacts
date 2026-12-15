-- Dados públicos iniciais para desenvolvimento. Não cria contas nem palavras-passe.
-- Executar apenas depois de npm run migrate.
SET search_path = impacta, public;

INSERT INTO institutions (country_code, name, slug, acronym, city, category, is_verified)
VALUES
    ('AO', 'Universidade Agostinho Neto', 'universidade-agostinho-neto', 'UAN', 'Luanda', 'university', FALSE),
    ('AO', 'Universidade Católica de Angola', 'universidade-catolica-de-angola', 'UCAN', 'Luanda', 'university', FALSE),
    ('AO', 'Instituto Superior Politécnico de Tecnologias e Ciências', 'isptec', 'ISPTEC', 'Luanda', 'polytechnic', FALSE),
    ('AO', 'Instituto Superior de Tecnologias de Informação e Comunicação', 'isutic', 'ISUTIC', 'Luanda', 'institute', FALSE),
    ('AO', 'Universidade Mandume ya Ndemufayo', 'universidade-mandume-ya-ndemufayo', 'UMN', 'Lubango', 'university', FALSE),
    ('AO', 'Universidade Katyavala Bwila', 'universidade-katyavala-bwila', 'UKB', 'Benguela', 'university', FALSE),
    ('AO', 'Universidade José Eduardo dos Santos', 'universidade-jose-eduardo-dos-santos', 'UJES', 'Huambo', 'university', FALSE),
    ('AO', 'Universidade Kimpa Vita', 'universidade-kimpa-vita', 'UNIKIVI', 'Uíge', 'university', FALSE),
    ('AO', 'Universidade Lueji A''Nkonde', 'universidade-lueji-ankonde', 'ULAN', 'Dundo', 'university', FALSE),
    ('AO', 'Instituto Médio Politécnico de Luanda', 'instituto-medio-politecnico-de-luanda', 'IMPL', 'Luanda', 'high_school', FALSE),
    ('AO', 'Instituto Médio de Economia de Luanda', 'instituto-medio-de-economia-de-luanda', 'IMEL', 'Luanda', 'high_school', FALSE)
ON CONFLICT (country_code, acronym) DO NOTHING;

-- As comunidades e publicações são criadas por contas reais; não são inseridos dados de demonstração.
