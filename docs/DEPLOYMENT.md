# Fluxo de desenvolvimento, verificações e produção

O repositório tem um único código-fonte. A configuração local e a de produção ficam separadas por variáveis de ambiente; não mantenhas uma segunda cópia do código numa pasta production.

## Branches e pull requests

- Usa develop para integrar o trabalho.
- Se a alteração for isolada, cria uma branch feature/nome e abre um pull request para develop.
- Quando develop estiver validada, abre um pull request de develop para main.
- Antes de actualizar ou mesclar um pull request, confirma que a branch inclui o main actual. Se o GitHub indicar que está desactualizada, integra main em develop e envia a branch novamente.

Não publiques directamente em main. Nunca incluas backend/.env, passwords, tokens, chaves privadas, dumps da base de dados ou uploads de utilizadores.

## O que o CI verifica

O workflow Verify database executa em pushes para develop e main, em pull requests dirigidos a essas branches e manualmente. A matriz usa PostgreSQL 14 e 18, com uma base de dados limpa. Em cada versão, verifica:

1. Instalação reproduzível das dependências de backend com npm ci.
2. Sintaxe dos ficheiros JavaScript do frontend, API, configuração e migrations.
3. Auditoria das dependências de produção com nível moderado ou superior.
4. Criação dos papéis PostgreSQL e configuração segura da base.
5. Aplicação de todas as migrations versionadas.
6. Aplicação de grant-runtime.sql e auditoria dos privilégios mínimos.
7. Execução de seeds.sql duas vezes para confirmar que é repetível.

A aprovação destes jobs valida migrations e permissões nas versões da matriz. Não substitui testes visuais em telemóvel/computador, ensaio de SMTP, validação real do processamento de media nem um plano de backup.

## Desenvolvimento local

1. Usa PostgreSQL 14 ou 18 e segue o [guia de pgAdmin](PGADMIN_SETUP.md) para preparar papéis e uma base local independente.
2. Copia backend/.env.example para backend/.env e preenche os dados locais. O ficheiro real permanece fora do Git.
3. Para uma base vazia, instala backend/database/schema.sql uma vez como impacta_migrator. Para uma base existente, executa as migrations com npm run migrate e depois aplica grant-runtime.sql e seeds.sql.
4. Instala as dependências e inicia o servidor a partir de backend:

~~~sh
npm ci
npm run dev
~~~

5. Abre o frontend pelo Apache/XAMPP e confirma /api/health. A API local usa a porta 5001; a configuração de produção usa a porta 5000 atrás do bridge Apache/PHP.

As migrations são incrementais e têm checksum. Não edites uma migration que já possa ter sido aplicada; cria a seguinte. Depois, regenera o instalador pgAdmin através de npm run pgadmin:export.

## Produção

- Mantém uma base independente da local e passwords diferentes para impacta_migrator, impacta_app, impacta_auth e impacta_media.
- Guarda as credenciais num gestor de segredos. Disponibiliza as credenciais do migrator apenas durante a migração e o bootstrap inicial.
- Antes de actualizar a base, confirma backup recuperável e executa primeiro a migration no ambiente de validação.
- Aplica a mesma migration aprovada em produção; depois confirma permissões e health check.
- A publicação de aplicação é manual. Não há deploy automático configurado neste repositório.
- Para a topologia Apache/PHP, Node, PostgreSQL e media na VM Oracle, segue [o guia de deploy Oracle](../deploy/oracle/README.md).

Para instruções detalhadas de papéis, base local/produção e inicialização do administrador, consulta [DATABASES_LOCAL_PRODUCTION.md](DATABASES_LOCAL_PRODUCTION.md).\n