/* API da Impacta: rotas HTTP ligadas à base de dados PostgreSQL local ou de produção. */

require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('node:path');
const { fork } = require('node:child_process');
const api = require('./api');

const app = express();
const isProduction = process.env.NODE_ENV === 'production';
const PORT = Number(process.env.NODE_ENV === 'production'
  ? (process.env.IMPACTA_PORT || process.env.PORT || 5000)
  : 5001);
const HOST = process.env.NODE_ENV === 'production' ? '127.0.0.1' : undefined;
const configuredOrigins = String(process.env.FRONTEND_ORIGINS || (isProduction ? '' : 'http://localhost,http://127.0.0.1'))
  .split(',').map((origin) => origin.trim()).filter(Boolean);
const allowedOrigins = new Set(configuredOrigins);

if (isProduction && !allowedOrigins.size) {
  throw new Error('FRONTEND_ORIGINS tem de conter as origens HTTPS exactas da aplicação em produção.');
}
for (const origin of allowedOrigins) {
  let parsed;
  try { parsed = new URL(origin); } catch (_) {
    throw new Error('FRONTEND_ORIGINS contém uma origem inválida.');
  }
  if (parsed.origin !== origin || (isProduction && parsed.protocol !== 'https:')) {
    throw new Error('Em produção, FRONTEND_ORIGINS deve conter apenas origens HTTPS sem caminhos.');
  }
}

function trustProxySetting() {
  const configured = String(process.env.TRUST_PROXY || '').trim();
  if (!configured) {
    if (isProduction) throw new Error('TRUST_PROXY tem de identificar os proxies confiáveis em produção.');
    return false;
  }
  if (/^true$/i.test(configured)) {
    throw new Error('TRUST_PROXY não pode confiar indiscriminadamente em todos os proxies.');
  }
  if (/^\d+$/.test(configured)) return Number(configured);
  return configured.split(',').map((item) => item.trim()).filter(Boolean);
}

if (isProduction) {
  const pepper = String(process.env.AUTH_TOKEN_PEPPER || '');
  const mfaKey = String(process.env.MFA_ENCRYPTION_KEY || '').trim();
  const mfaKeyBytes = /^[0-9a-f]{64}$/i.test(mfaKey) ? Buffer.from(mfaKey, 'hex') : Buffer.from(mfaKey, 'base64');
  const frontendUrl = String(process.env.FRONTEND_URL || '');
  let parsedFrontendUrl;
  try { parsedFrontendUrl = new URL(frontendUrl); } catch (_) {}
  const adminEmail = String(process.env.IMPACTA_ADMIN_EMAIL || '').trim();
  const requiredMailSettings = ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASSWORD', 'SMTP_FROM_EMAIL'];
  if (pepper.length < 32) throw new Error('AUTH_TOKEN_PEPPER com pelo menos 32 caracteres é obrigatório em produção.');
  if (mfaKeyBytes.length !== 32) throw new Error('MFA_ENCRYPTION_KEY válida de 32 bytes é obrigatória em produção.');
  if (!parsedFrontendUrl || parsedFrontendUrl.protocol !== 'https:') throw new Error('FRONTEND_URL HTTPS é obrigatório em produção.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(adminEmail)) {
    throw new Error('IMPACTA_ADMIN_EMAIL deve identificar o email confirmado do proprietário da plataforma.');
  }
  if (requiredMailSettings.some((name) => !String(process.env[name] || '').trim())) {
    throw new Error('A configuração SMTP completa é obrigatória em produção para registo e recuperação de contas.');
  }
  if (!process.env.MEDIA_DB_USER || !process.env.MEDIA_DB_PASSWORD) {
    throw new Error('MEDIA_DB_USER e MEDIA_DB_PASSWORD são obrigatórios em produção para disponibilizar uploads.');
  }
}

function isLoopbackDevelopmentOrigin(origin) {
  if (!origin) return false;
  try {
    const parsed = new URL(origin);
    return parsed.protocol === 'http:' &&
      ['localhost', '127.0.0.1', '[::1]', '::1'].includes(parsed.hostname);
  } catch (_) {
    return false;
  }
}

function isPrivateDevelopmentOrigin(origin) {
  if (!origin) return false;
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    return /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|169\.254\.)\d{1,3}(?:\.\d{1,3}){0,2}$/.test(host)
      || host.endsWith('.local');
  } catch (_) {
    return false;
  }
}

app.disable('x-powered-by');
app.set('trust proxy', trustProxySetting());
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  res.setHeader('Cross-Origin-Resource-Policy', isProduction ? 'same-origin' : 'same-site');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Pragma', 'no-cache');
  if (isProduction && req.secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  next();
});
app.use(cors({
  origin(origin, callback) {
    const developmentOrigin = !isProduction && (isLoopbackDevelopmentOrigin(origin) || isPrivateDevelopmentOrigin(origin));
    if (!origin || allowedOrigins.has(origin) || developmentOrigin) return callback(null, true);
    return callback(new Error('Origem não autorizada.'));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Range', 'If-Range'],
  exposedHeaders: ['Content-Disposition', 'X-Impacta-Downloads', 'Accept-Ranges', 'Content-Length', 'Content-Range', 'Content-Type']
}));
app.use(express.json({ limit: '64kb' }));
app.use('/api', api);
app.use((error, _req, res, _next) => {
  if (error.type === 'entity.too.large') return res.status(413).json({ error: 'O pedido é demasiado grande.' });
  if (error.message === 'Origem não autorizada.') return res.status(403).json({ error: error.message });
  console.error('[Impacta API]', error.message);
  return res.status(500).json({ error: 'Ocorreu um erro no servidor.' });
});

const onListening = () => {
  console.log(`[Impacta API] Servidor activo em ${HOST || 'todas as interfaces'} na porta ${PORT}`);
};
const server = HOST ? app.listen(PORT, HOST, onListening) : app.listen(PORT, onListening);
server.headersTimeout = 30_000;
server.requestTimeout = 15 * 60 * 1000;
server.keepAliveTimeout = 5_000;
server.maxRequestsPerSocket = 100;
server.maxHeadersCount = 100;

let mediaWorker = null;
let shuttingDown = false;
app.locals.mediaWorkerReady = false;

function startMediaWorker() {
  if (shuttingDown) return;
  if (!process.env.MEDIA_DB_USER || !process.env.MEDIA_DB_PASSWORD) {
    console.warn('[Impacta API] Uploads indisponíveis: configura MEDIA_DB_USER e MEDIA_DB_PASSWORD para iniciar o processador de ficheiros.');
    return;
  }
  mediaWorker = fork(path.join(__dirname, 'media-worker.js'), [], {
    stdio: ['inherit', 'inherit', 'inherit', 'ipc'],
    windowsHide: true
  });
  mediaWorker.on('message', (message) => {
    if (message === 'ready') app.locals.mediaWorkerReady = true;
    if (message?.type === 'unready') app.locals.mediaWorkerReady = false;
  });
  mediaWorker.on('exit', (code, signal) => {
    mediaWorker = null;
    app.locals.mediaWorkerReady = false;
    if (shuttingDown) return;
    console.error(`[Impacta API] Worker de ficheiros terminou (${signal || code}); nova tentativa em 30 segundos.`);
    const timer = setTimeout(startMediaWorker, 30000);
    timer.unref();
  });
}

startMediaWorker();

function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  if (mediaWorker) mediaWorker.kill('SIGTERM');
  server.close(() => process.exit(0));
  const timer = setTimeout(() => process.exit(1), 5000);
  timer.unref();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

