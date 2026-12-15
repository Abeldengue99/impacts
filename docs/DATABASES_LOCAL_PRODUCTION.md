# Bases local e de produção

As duas bases usam as mesmas migrations versionadas. A base local é para desenvolvimento; a base de produção recebe as mesmas versões apenas depois da validação local. Não copie os dados de uma base para a outra.

## Preparar cada servidor PostgreSQL

1. No pgAdmin, ligue-se ao servidor PostgreSQL como administrador e execute `backend/database/provision-roles-pgadmin.sql` uma vez em cada servidor. Defina passwords diferentes para `impacta_migrator`, `impacta_app`, `impacta_auth` e `impacta_media` nas propriedades dos papéis. Não use o utilizador `postgres` na aplicação.
2. Crie a base local `impacta_local` e a base de produção `impacta_production`, cada uma com `impacta_migrator` como proprietário. Se estiverem no mesmo servidor, são duas bases separadas; se estiverem em servidores distintos, repita a criação em cada servidor.
3. Ligue-se a cada base como administrador e execute `backend/database/secure-database.sql`.
4. Para uma base vazia, ligue-se como `impacta_migrator` e execute `backend/database/schema.sql`. Este ficheiro é gerado a partir das migrations e regista os mesmos checksums usados pelo runner.
5. Para uma base existente, aplique as novas versões com `npm run migrate` a partir de `backend`, depois execute `backend/database/grant-runtime.sql` como `impacta_migrator`. Não volte a executar `schema.sql` numa base que já tenha migrations ou dados.

## Variáveis locais e produção

Use `backend/.env.example` como modelo local e `backend/.env.production.example` no gestor de segredos do alojamento. As duas configurações têm nomes de base, hosts e passwords separados. Nunca grave `.env` com valores reais no Git. Em produção, as ligações a uma base remota exigem TLS verificado; uma base no mesmo servidor pode usar `DB_HOST=127.0.0.1` e desligar TLS porque o tráfego fica no loopback.

O ciclo recomendado é: migration local → validação local → revisão da alteração → backup da produção → mesma migration na produção. O runner recusa alterações a migrations já aplicadas e guarda o checksum de cada ficheiro.

## Permissões do estado da conta

A migration `063_revoke_app_user_status_read.sql` remove da ligação normal da API a leitura de `impacta.users.status`. O estado interno é consultado pelo pool de autenticação; a API usa as funções protegidas e as políticas RLS para filtrar perfis. Esta regra também está no `grant-runtime.sql` e no `schema.sql` gerado. Em bases existentes, aplica as migrations pendentes e volta a executar os grants antes de iniciar a aplicação.

## Administrador principal

Antes de abrir o registo, defina `IMPACTA_ADMIN_EMAIL` para o email confirmado do proprietário. O nome reservado `abel.dengue` só pode ser registado com esse email. Depois de a pessoa confirmar o email e escolher a sua palavra-passe pelo link, execute `npm run bootstrap:admin` dentro da pasta `backend`; o comando confere o nome e o email antes de associar o papel `admin` e publicar cinco mensagens iniciais. O comando não cria palavras-passe nem altera a palavra-passe existente.

Depois do bootstrap, o administrador usa a sessão e a palavra-passe normais da própria conta. O acesso é autorizado pelo papel `admin` activo na base de dados; não se pede uma segunda palavra-passe ou outro login. Em produção, a API exige MFA em todas as rotas administrativas. Não partilhe a conta administrativa.

Para produção, defina `NODE_ENV=production`, o email administrativo confirmado, as credenciais de migração no gestor de segredos e `IMPACTA_BOOTSTRAP_CONFIRM=IMPACTA_PRODUCTION` antes de executar o comando. O email configurado é verificado ao registar a conta reservada e ao atribuir inicialmente o papel; o acesso diário depende do papel activo e do MFA. Nunca grave credenciais reais no Git.

## Se uma execução anterior falhou

Antes de voltar a executar SQL, rode o ficheiro de diagnóstico `backend/database/diagnose-pgadmin.sql`. Se existir `impacta.users` sem uma entrada no histórico de migrations, não execute o instalador nem apague objectos: a execução anterior pode ter deixado um esquema parcial. Faça uma cópia de segurança e recupere uma base limpa ou prepare uma migration de compatibilidade.
