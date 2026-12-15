# Alojamento gratuito da Impactaao numa VM Oracle

Esta configuração serve o projecto actual completo: frontend, API Node, PostgreSQL, uploads privados, processamento de media e ponte PHP/Apache. Não copie a base local nem a pasta de uploads para produção.

## Escolha e limites

Use a camada **Always Free Ampere A1** da Oracle Cloud, dentro dos limites elegíveis da sua conta: até 2 OCPU, 12 GB de RAM e armazenamento de bloco gratuito. É a opção gratuita encontrada que aceita simultaneamente Node, PostgreSQL e armazenamento persistente. A Oracle pode não ter capacidade A1 na região escolhida; instâncias gratuitas inactivas também podem ser recuperadas segundo os limites publicados pela Oracle. Esta configuração serve para lançar uma primeira versão e validar utilização, mas não oferece garantia de disponibilidade nem substitui backups externos.

Na criação da conta, escolha com atenção a região principal (*home region*): os recursos Always Free de computação A1 são criados nessa região. A Oracle pode pedir telefone e cartão para verificação de identidade. Não mude para uma conta paga nem crie recursos que não tenham a etiqueta Always Free.

## 1. Criar a VM e o endereço

1. Crie a conta em [Oracle Cloud Free Tier](https://www.oracle.com/cloud/free/) e escolha uma região próxima dos utilizadores, verificando a disponibilidade de A1 antes de confirmar.
2. Crie uma VM Ubuntu 24.04 ARM64 com 2 OCPU, 12 GB de memória e disco de arranque dentro da quota Always Free. Associe-lhe um IPv4 público reservado.
3. Na lista de segurança da rede, permita TCP 80 e 443. Permita SSH (22) apenas a partir do teu endereço IP. Não abra PostgreSQL (5432) nem Node (5000) à Internet.
4. Use um domínio teu ou registe um nome gratuito em [DuckDNS](https://www.duckdns.org/). Aponte o DNS para o IPv4 público reservado.
5. Mantenha a chave privada SSH no teu computador. Não a envie por email, GitHub ou conversa.

## 2. Preparar Ubuntu

Actualize o sistema e instale Apache/PHP, PostgreSQL, ffmpeg e ferramentas:

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y apache2 libapache2-mod-php php-curl php-mbstring postgresql ffmpeg python3 python3-venv curl unzip ca-certificates
sudo a2enmod rewrite headers
sudo systemctl enable --now apache2 postgresql
```

Instale uma versão LTS actual de Node.js compatível com a aplicação, seguindo as instruções oficiais do [Node.js](https://nodejs.org/en/download/package-manager). Confirme com `node --version` e `npm --version`.

Crie o utilizador do serviço, o directório privado de media e publique o código actual em `/var/www/impactaao`:

```bash
sudo useradd --system --create-home --home-dir /var/lib/impactaao --shell /usr/sbin/nologin impactaao
sudo mkdir -p /var/www/impactaao /var/lib/impactaao/media
sudo chown -R impactaao:www-data /var/www/impactaao /var/lib/impactaao
sudo chmod 750 /var/lib/impactaao /var/lib/impactaao/media
```

O pacote de publicação será preparado a partir dos ficheiros actuais do projecto, sem `.git`, credenciais, `node_modules`, uploads locais nem ficheiros temporários. Envia-o por SFTP/SCP para a VM e extrai-o em `/var/www/impactaao`. Mantém os uploads fora de `/var/www`.

## 3. Preparar a base de produção vazia

Crie os quatro papéis dedicados e defina uma password forte, diferente para cada um:

```bash
sudo -u postgres psql -d postgres -f /var/www/impactaao/backend/database/provision-roles-pgadmin.sql
sudo -u postgres psql
```

No `psql`, execute `\password impacta_migrator`, `\password impacta_app`, `\password impacta_auth` e `\password impacta_media`, uma por vez. Depois saia com `\q`.

Crie a base vazia e aplique os controlos de acesso:

```bash
sudo -u postgres createdb --owner=impacta_migrator impacta_production
sudo -u postgres psql -d impacta_production -f /var/www/impactaao/backend/database/secure-database.sql
```

Configure `/var/www/impactaao/backend/.env` a partir de `.env.production.example`. Usa `DB_HOST=127.0.0.1`, `DB_NAME=impacta_production`, `PORT=5000`, `NODE_ENV=production` e as quatro passwords criadas acima. Com a base no mesmo servidor, as variáveis `DB_SSL`, `AUTH_DB_SSL`, `MEDIA_DB_SSL` e `MIGRATION_DB_SSL` podem ficar `false`; a aplicação continua a exigir TLS verificado para bases remotas. Preencha também a origem HTTPS, o email administrativo, SMTP, `AUTH_TOKEN_PEPPER` e `MFA_ENCRYPTION_KEY`. Gere segredos no próprio servidor com `openssl rand -hex 32` e guarde uma cópia segura fora da VM.

O serviço de email precisa de uma conta SMTP válida, remetente autorizado e envio testado. O projecto usa actualmente SMTP; sem estes dados, registo, confirmação de email e recuperação de palavra-passe não ficam prontos.

Proteja o ficheiro e instale dependências:

```bash
sudo chown impactaao:www-data /var/www/impactaao/backend/.env
sudo chmod 640 /var/www/impactaao/backend/.env
sudo -u impactaao -H bash -lc 'cd /var/www/impactaao/backend && npm ci --omit=dev'
sudo -u impactaao -H python3 -m venv /var/lib/impactaao/venv
sudo -u impactaao -H /var/lib/impactaao/venv/bin/pip install --no-cache-dir -r /var/www/impactaao/backend/requirements.txt
sudo chown -R root:www-data /var/www/impactaao
sudo find /var/www/impactaao -type d -exec chmod 750 {} +
sudo find /var/www/impactaao -type f -exec chmod 640 {} +
sudo chown -R impactaao:impactaao /var/lib/impactaao
sudo chmod 750 /var/lib/impactaao /var/lib/impactaao/media
```

Instale o esquema **uma única vez**, numa base nova, como `impacta_migrator`. O `schema.sql` contém as migrations versionadas e dados de referência:

```bash
psql -h 127.0.0.1 -U impacta_migrator -d impacta_production -W -f /var/www/impactaao/backend/database/schema.sql
```

O comando pede a password interactivamente. Não executes `schema.sql` numa base que já contenha tabelas ou dados. Para actualizações futuras, usa `npm run migrate` e `database/grant-runtime.sql` conforme `docs/DATABASES_LOCAL_PRODUCTION.md`.

## 4. Manter a API privada e servir o site

Crie `/etc/systemd/system/impactaao.service`:

```ini
[Unit]
Description=Impactaao API e processador de media
After=network.target postgresql.service
Requires=postgresql.service

[Service]
Type=simple
User=impactaao
Group=www-data
WorkingDirectory=/var/www/impactaao/backend
Environment=NODE_ENV=production
ExecStart=/usr/bin/node /var/www/impactaao/backend/app/server.js
Restart=on-failure
RestartSec=5
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ReadWritePaths=/var/lib/impactaao/media

[Install]
WantedBy=multi-user.target
```

No `.env`, define `MEDIA_LOCAL_ROOT=/var/lib/impactaao/media`, `FFMPEG_PATH=ffmpeg`, `FFPROBE_PATH=ffprobe` e `PDF_PYTHON_PATH=/var/lib/impactaao/venv/bin/python`. O ambiente virtual instala a dependência `pypdf` declarada em `backend/requirements.txt`, necessária para aplicar a marca de água nos PDFs. A API escuta apenas em `127.0.0.1:5000`; a base PostgreSQL também fica local.

Copie `deploy/oracle/site.htaccess` para `/var/www/impactaao/.htaccess`. Configure um VirtualHost Apache com `DocumentRoot /var/www/impactaao`, `<Directory /var/www/impactaao>` com `AllowOverride All` e `Require all granted`, e `SetEnv IMPACTA_API_UPSTREAM http://127.0.0.1:5000`. Apache precisa de PHP cURL, `mod_rewrite` e `mod_headers` activos. Não exponha `/backend`, `/uploads`, `.env` ou a porta 5000.

Depois de configurar o VirtualHost para o domínio, instale HTTPS com Certbot (`sudo apt install certbot python3-certbot-apache`, depois `sudo certbot --apache -d <dominio>`); só então preencha `FRONTEND_URL=https://<dominio>/frontend/pages/`, `FRONTEND_ORIGINS=https://<dominio>` e `TRUST_PROXY=loopback` no `.env`.

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now impactaao
sudo systemctl status impactaao --no-pager
```

Abra `https://<dominio>/frontend/pages/index.html`. O endereço raiz redirecciona para a página de visita. A API fica em `https://<dominio>/api/`; confirma `/api/health` antes de activar registos.

## 5. Antes de divulgar

- Testa registo, confirmação de email, entrada, recuperação de palavra-passe, carregamento/descarga de media e conversão de vídeo.
- Confirma no log que o worker de media está activo e verifica `journalctl -u impactaao`.
- Regista a conta do proprietário com o email configurado; confirma-a e atribui o papel administrativo com o processo descrito em `docs/DATABASES_LOCAL_PRODUCTION.md`.
- Faz backup automático da base e dos ficheiros em **outro destino** e testa a restauração. Uma cópia apenas na VM não protege contra a perda da instância.
- Não migres dados de utilizadores da base local sem um plano aprovado de privacidade, consentimento e transferência.

## O que ainda exige a tua conta

A conta Oracle, o endereço DNS, o email SMTP e as credenciais são teus. Não coloques cartão, password, chave privada SSH, password PostgreSQL nem tokens nesta conversa. Quando a VM estiver criada, podes partilhar apenas o endereço público e o nome DNS — nunca os segredos — para eu preparar os últimos passos contigo.
