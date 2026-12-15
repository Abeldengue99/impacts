# Impactaao

A Impactaao é uma plataforma de aprendizagem e comunidade para aproximar pessoas, conhecimento e oportunidades. O projecto combina uma página pública de visita com uma aplicação para contas activas, servida como PWA.

## Funcionalidades da plataforma

- Feed de publicações, comentários, menções, reacções e partilhas.
- Mensagens, notificações e conversas de comunidades.
- Vídeos curtos, biblioteca de materiais e ferramentas para utilização offline.
- Jogos educativos com classificação pública para participantes que activaram a participação.
- Vagas e estágios. As candidaturas de outras entidades seguem para o site ou email indicado no anúncio; candidaturas internas da Impactaao podem usar o fluxo da plataforma.
- Assistente da plataforma, definições de acessibilidade e poupança de dados.
- Depoimentos enviados por contas activas e apresentados na página pública apenas depois de aprovação e com consentimento.

## Tecnologias

- **Frontend:** HTML, CSS e JavaScript, com manifest PWA e service worker.
- **Idiomas:** português de Angola (pt-AO), inglês (en), francês (fr) e mandarim (zh), conforme as traduções disponíveis.
- **API:** Node.js 22, Express e pg.
- **Dados:** PostgreSQL. O workflow valida instalações limpas em PostgreSQL 14 e 18.
- **Alojamento com Apache:** bridge PHP same-origin em api/; o backend Node pode permanecer privado atrás do Apache.
- **Media:** worker separado, armazenamento local privado, FFmpeg/FFprobe e pypdf para a marca de água em PDFs.

## Estrutura do repositório

- frontend/pages/ — entrada pública, comunidade, autenticação, administração e indisponibilidade.
- frontend/assets/css/ e frontend/assets/js/ — estilos e módulos da interface.
- frontend/public/ e frontend/sw.js — ícones, manifest e suporte PWA/offline.
- api/ — bridge PHP para encaminhar pedidos para a API Node.
- backend/app/ — API, regras dos jogos, processamento de media e marca de água.
- backend/config/ — pools e configuração PostgreSQL.
- backend/database/migrations/ — histórico incremental da base de dados.
- backend/database/schema.sql — instalador pgAdmin gerado a partir das migrations.
- docs/ — configuração local, bases de dados, pgAdmin e SEO.
- deploy/oracle/ — exemplo de publicação manual numa VM Oracle.

## Requisitos de desenvolvimento

- Node.js 22 (a versão usada pelo CI).
- PostgreSQL 14 ou 18 para reproduzir a matriz do CI.
- Apache/PHP com cURL quando se usa o bridge local do XAMPP.
- FFmpeg e FFprobe para conversão de vídeo; Python com pypdf para marca de água em PDFs.

## Preparar uma instalação local

1. Segue [Preparar as bases de dados no pgAdmin](docs/PGADMIN_SETUP.md) para criar os quatro papéis e uma base impacta_local. Não uses a base de produção para desenvolvimento.
2. Copia backend/.env.example para backend/.env e configura as credenciais locais. O .env real está excluído do Git; nunca coloques passwords ou tokens nos exemplos.
3. Numa base vazia, executa backend/database/schema.sql uma única vez como impacta_migrator. Para uma base já inicializada, usa npm run migrate e depois aplica database/grant-runtime.sql e database/seeds.sql conforme o [guia das bases](docs/DATABASES_LOCAL_PRODUCTION.md). Não combines o instalador com migrations já aplicadas.
4. Instala e inicia a API:

~~~sh
cd backend
npm ci
npm run dev
~~~

5. Com Apache/XAMPP, abre `http://localhost/Impactaa/frontend/pages/index.html`. A bridge encaminha `http://localhost/Impactaa/api/` para a API local na porta 5001. Confirma `http://localhost/Impactaa/api/health` pelo Apache ou `http://localhost:5001/api/health` directamente na API.

O processamento de media também precisa das credenciais MEDIA_DB_USER e MEDIA_DB_PASSWORD, de uma pasta privada indicada por MEDIA_LOCAL_ROOT e dos binários FFmpeg/FFprobe. Para email, configura SMTP antes de testar registo, confirmação e recuperação de palavra-passe.

## Base de dados e segurança

As alterações são aplicadas pelas migrations numeradas. Para uma base existente, executa npm run migrate a partir de backend, aplica novamente database/grant-runtime.sql como impacta_migrator e confirma os privilégios com database/check-privileges.sql. O runner valida checksums e não deve ser substituído pela execução directa de uma migration isolada.

npm run pgadmin:export regenera backend/database/schema.sql depois de uma migration nova. O estado da conta é consultado pelo pool de autenticação; a ligação normal da API não recebe permissão de leitura de impacta.users.status.

O painel administrativo exige uma conta verificada atribuída ao papel admin; configura IMPACTA_ADMIN_EMAIL antes do registo e usa npm run bootstrap:admin para a inicialização. Em produção, as rotas administrativas também exigem MFA. Os detalhes estão em [Bases local e produção](docs/DATABASES_LOCAL_PRODUCTION.md).

## Branches, verificações e publicação

- develop recebe o trabalho integrado.
- Pull requests de develop para main passam pelo workflow **Verify database**.
- O CI verifica sintaxe JavaScript, dependências de produção, migrations, privilégios mínimos e repetição dos seeds em PostgreSQL 14 e 18.
- A publicação é manual; este repositório não faz deploy automático. Segue [Fluxo local e produção](docs/DEPLOYMENT.md) e, para a configuração Oracle documentada, [deploy/oracle](deploy/oracle/README.md).

## Outros guias

- [Resolver o erro 25P02 no pgAdmin](docs/PGADMIN_25P02.md)
- [SEO e publicação](docs/seo-deployment.md)
\n