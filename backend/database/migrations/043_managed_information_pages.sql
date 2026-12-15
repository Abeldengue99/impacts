BEGIN;

CREATE TABLE IF NOT EXISTS impacta.platform_content_documents (
    slug VARCHAR(32) PRIMARY KEY CHECK (
        slug IN ('privacy', 'terms', 'cookies', 'help', 'manuals', 'technical', 'support', 'developer')
    ),
    title VARCHAR(160) NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 160),
    summary VARCHAR(500) NOT NULL DEFAULT '' CHECK (length(summary) <= 500),
    body TEXT NOT NULL DEFAULT '' CHECK (length(body) <= 40000),
    faq_items JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (
        jsonb_typeof(faq_items) = 'array' AND jsonb_array_length(faq_items) <= 50
    ),
    is_published BOOLEAN NOT NULL DEFAULT TRUE,
    version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
    updated_by UUID REFERENCES impacta.users(id) ON DELETE SET NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO impacta.platform_content_documents (slug, title, summary, body, faq_items)
VALUES
('privacy', 'Privacidade', 'Como a Impacta trata e protege os dados da tua conta e da comunidade.',
$$## Responsável e contacto
A Impacta é um projecto desenvolvido em Huambo, Angola. Para exercer direitos ou esclarecer dúvidas sobre dados pessoais, escreve para impactaa2025@gmail.com. Poderemos confirmar a titularidade da conta antes de tratar um pedido.

## Dados tratados
Podem ser tratados dados de conta e perfil (nome, utilizador, email, fotografia, instituição, curso, cidade e ligações que escolhas publicar), conteúdos que crias, mensagens e anexos, participação em comunidades, preferências e dados técnicos necessários para autenticação, segurança e funcionamento. A palavra-passe é protegida por hash Argon2id e não é guardada em texto legível.

## Finalidades e visibilidade
Usamos estes dados para criar e proteger contas, prestar as funções da plataforma, mostrar conteúdos de acordo com a visibilidade escolhida, moderar abusos e corrigir falhas. O que publicas fica visível às pessoas definidas pela opção de privacidade escolhida; mensagens e espaços privados são acessíveis aos participantes autorizados e à administração quando necessário para segurança ou suporte.

## Serviços e conservação
Os dados são processados pela instalação da Impacta e pelos serviços técnicos configurados pelo operador, incluindo alojamento, base de dados, armazenamento de ficheiros e envio de email. A localização e os prazos de cópias de segurança dependem da instalação activa. Conservamos dados enquanto a conta estiver activa e pelo período necessário para segurança, resolução de pedidos e obrigações legais. Pedidos de eliminação podem exigir retenção temporária em cópias de segurança ou de registos de segurança.

## Os teus direitos
Podes pedir acesso, correcção, actualização ou eliminação dos dados através de impactaa2025@gmail.com. Inclui o nome de utilizador e descreve o pedido. Esta informação considera a Lei n.º 22/11 de Angola e não substitui aconselhamento jurídico. Contacta-nos para obter detalhes sobre o tratamento efectivamente configurado nesta instalação.$$, '[]'::jsonb),
('terms', 'Termos de utilização', 'Regras para usar a Impacta, participar na comunidade e publicar conteúdos.',
$$## Utilização da plataforma
A Impacta é uma plataforma de aprendizagem e partilha em comunidade. Algumas funções podem ser alteradas, suspensas ou ficar temporariamente indisponíveis durante manutenção. Mantém os teus dados de acesso protegidos e fornece informação correcta sobre a tua conta.

## Respeito e segurança
Não te faças passar por outra pessoa ou instituição. Não publiques ameaças, assédio, fraude, spam, malware, conteúdo ilegal ou dados pessoais de terceiros sem autorização. Usa os canais de denúncia quando encontrares conteúdo que coloque alguém em risco.

## Conteúdos e direitos de autor
És responsável pelos direitos e permissões dos materiais que publicas. Partilha apenas conteúdos que criaste, tens autorização para distribuir ou cuja licença permita essa utilização. Indica o autor, a fonte e a licença quando forem conhecidos. Continuas titular dos direitos do teu conteúdo; autorizas a Impacta a alojá-lo e apresentá-lo às pessoas que escolheste para que o serviço funcione.

## Moderação e conta
A Impacta pode limitar ou remover conteúdos e restringir contas para proteger a comunidade, analisar denúncias ou cumprir a lei. As decisões devem ser proporcionais ao caso e podem ser revistas pelos canais de suporte. Podes pedir a desactivação ou eliminação da conta nas definições disponíveis.

## Alterações e contacto
Podemos actualizar estes termos quando o serviço ou as regras aplicáveis mudarem. A versão e a data da última alteração são apresentadas nesta página. Dúvidas e pedidos: impactaa2025@gmail.com.$$, '[]'::jsonb),
('cookies', 'Cookies e armazenamento', 'Como a sessão, as preferências e os materiais offline ficam guardados.',
$$## Sessão
O cookie impacta_session é necessário para manter a autenticação. É HttpOnly e usa SameSite=Lax; em produção deve ser usado apenas por HTTPS. A duração depende da opção de sessão escolhida. Terminar sessão revoga a sessão no servidor.

## Armazenamento no dispositivo
O navegador pode guardar preferências, estado temporário da navegação e cópias locais dos materiais que pediste para ler offline. A biblioteca associa a lista à conta; cada dispositivo precisa de descarregar a sua própria cópia para leitura sem ligação. Limpar os dados do navegador remove cópias locais e pode terminar a sessão.

## Serviços externos
A instalação pode carregar fontes e outros recursos externos necessários à interface. O operador deve manter esta página actualizada se activar ferramentas de análise, publicidade ou novos fornecedores.$$, '[]'::jsonb),
('help', 'Ajuda e perguntas frequentes', 'Respostas práticas sobre conta, publicações, comunidades e materiais.', '',
 '[{"question":"Como crio e confirmo a minha conta?","answer":"Preenche os dados pedidos no registo, cria uma palavra-passe forte e confirma o email através da mensagem recebida. Se não chegar, verifica o spam e pede o reenvio."},{"question":"Esqueci-me da palavra-passe. O que faço?","answer":"Na página de entrada, escolhe a recuperação de acesso, indica o email da conta e segue as instruções recebidas. A ligação expira por segurança."},{"question":"Como altero a visibilidade de uma publicação?","answer":"Ao criar ou editar a publicação, escolhe o público disponível e confirma a opção antes de publicar."},{"question":"Como guardo um material para ler offline?","answer":"No cartão do material, escolhe Guardar offline enquanto tens ligação. Noutro dispositivo, entra com internet e abre a biblioteca para descarregar uma cópia local."},{"question":"Como comunico um erro ou conteúdo inadequado?","answer":"Usa a denúncia junto do conteúdo ou escreve para impactaa2025@gmail.com com a página, os passos e uma descrição. Não envies palavras-passe nem códigos de acesso."},{"question":"Como peço a correcção ou eliminação dos meus dados?","answer":"Contacta impactaa2025@gmail.com a partir do email associado à conta e indica o teu nome de utilizador e o pedido."}]'::jsonb),
('manuals', 'Manuais e documentação', 'Orientações para estudantes, docentes, criadores e responsáveis.',
$$## Guia do estudante
Completa o perfil apenas com os dados que queres partilhar. Segue temas e comunidades relacionados com os teus interesses. Ao publicar dúvidas, dá contexto sem expor dados pessoais. Ao partilhar documentos, confirma a fonte e respeita os direitos de autor.

## Guia do docente ou criador
Indica o tema, o objectivo e o público do conteúdo. Identifica autor e licença de materiais de terceiros. Escolhe a visibilidade adequada e verifica os anexos antes de publicar.

## Guia de administração
Usa uma conta autorizada, confirma o contexto antes de moderar e regista decisões importantes no histórico administrativo. Consulta apenas os dados necessários para a tarefa.$$, '[]'::jsonb),
('technical', 'Informações técnicas', 'Tecnologias e requisitos gerais da versão web da Impacta.',
$$## Arquitectura
A interface é uma aplicação web em HTML, CSS e JavaScript. A API usa Node.js e Express e os dados são armazenados em PostgreSQL.

## Acesso e compatibilidade
Usa uma versão actualizada do navegador e mantém JavaScript e armazenamento local activos para as funções de sessão e biblioteca offline. A disponibilidade de notificações, ficheiros e instalação como aplicação depende do dispositivo e da configuração do servidor.

## Segurança
As ligações, o email, o armazenamento de ficheiros e as políticas da base de dados dependem da instalação activa. Para comunicar uma vulnerabilidade, contacta impactaa2025@gmail.com sem publicar detalhes exploráveis.$$, '[]'::jsonb),
('support', 'Suporte técnico', 'Como pedir ajuda e fornecer informação útil sem expor dados sensíveis.',
$$## Contacto
Escreve para impactaa2025@gmail.com e indica o nome de utilizador, a página, o dispositivo, o navegador, a hora aproximada e os passos que antecederam o problema.

## Privacidade e segurança
Se enviares uma captura de ecrã, oculta emails, documentos e dados de outras pessoas. Nunca envies palavras-passe, códigos de confirmação ou dados bancários. Para denunciar abuso, inclui a ligação do conteúdo e explica o que aconteceu.$$, '[]'::jsonb),
('developer', 'Sobre a Impacta', 'Conhece a plataforma e o trabalho por trás do projecto.',
$$## A Impacta
A Impacta é uma plataforma de aprendizagem em comunidade para publicar ideias e materiais, acompanhar temas e aproximar estudantes, docentes e criadores. O projecto é desenvolvido em Huambo, Angola.

## Desenvolvimento
A Impacta foi idealizada e desenvolvida por Abel Tabela Dengue, profissional de tecnologias de informação. Este espaço pode ser actualizado pela administração para reflectir a história, a equipa e os contactos oficiais do projecto.

## Contacto
Para falar sobre o projecto, escreve para impactaa2025@gmail.com.$$, '[]'::jsonb)
ON CONFLICT (slug) DO NOTHING;

ALTER TABLE impacta.platform_content_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE impacta.platform_content_documents FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS platform_content_documents_read_published ON impacta.platform_content_documents;
CREATE POLICY platform_content_documents_read_published
    ON impacta.platform_content_documents
    FOR SELECT TO impacta_app
    USING (is_published OR impacta.has_privileged_role('admin'));

DROP POLICY IF EXISTS platform_content_documents_admin_update ON impacta.platform_content_documents;
CREATE POLICY platform_content_documents_admin_update
    ON impacta.platform_content_documents
    FOR UPDATE TO impacta_app
    USING (impacta.has_privileged_role('admin'))
    WITH CHECK (impacta.has_privileged_role('admin'));

GRANT SELECT (slug, title, summary, body, faq_items, is_published, version, updated_by, updated_at)
    ON impacta.platform_content_documents TO impacta_app;
GRANT UPDATE (title, summary, body, faq_items, is_published, version, updated_by, updated_at)
    ON impacta.platform_content_documents TO impacta_app;

ALTER TABLE impacta.administrative_audit_log
    DROP CONSTRAINT IF EXISTS administrative_audit_log_target_type_check;
ALTER TABLE impacta.administrative_audit_log
    ADD CONSTRAINT administrative_audit_log_target_type_check
    CHECK (target_type IN ('user','post','comment','community','report','institution','role','information'));

COMMIT;
