'use strict';

require('dotenv').config();

const fs = require('node:fs/promises');
const path = require('node:path');
const mediaDatabase = require('../config/media-db');
const { detectMime, optimizeLosslessly, generateVideoPoster, hashFile, probeMedia, mediaStorageRoot, MAX_UPLOAD_BYTES_BY_KIND, MAX_VIDEO_DURATION_SECONDS } = require('./media-pipeline');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const root = mediaStorageRoot();
const maxBytes = Math.min(1024 * 1024 * 1024, Number(process.env.MEDIA_MAX_UPLOAD_BYTES) || 250 * 1024 * 1024);

function kindForMime(mime) {
  if (mime.startsWith('image/')) return 'photo';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  return 'ebook';
}

function safeStoragePath(key) {
  const filePath = path.resolve(root, key);
  if (!filePath.startsWith(root + path.sep)) throw new Error('Chave de armazenamento inválida.');
  return filePath;
}

async function setState(id, status, metadata = {}) {
  const result = await mediaDatabase.query(
    'SELECT impacta.finish_media_scan($1, $2, $3, $4, $5) AS updated',
    [id, status, metadata.sizeBytes ?? null, metadata.sha256 ?? null, metadata.mimeType ?? null]
  );
  if (!result.rows[0]?.updated) throw new Error('O ficheiro já não está na fila de validação.');
}

async function processAsset(row) {
  const filePath = safeStoragePath(row.storage_key);
  const backupPath = filePath + '.original';
  try {
    await fs.access(backupPath);
    await fs.unlink(filePath).catch(() => {});
    await fs.rename(backupPath, filePath);
  } catch (_) {}
  const stat = await fs.stat(filePath);
  const kind = kindForMime(row.mime_type);
  const assetLimit = Math.min(maxBytes, MAX_UPLOAD_BYTES_BY_KIND[kind] || maxBytes);
  if (!stat.isFile() || stat.size < 1) throw new Error('Tamanho de ficheiro inválido.');
  if (stat.size > assetLimit) throw new Error('O ficheiro excede o limite aceite para este tipo de anexo.');

  const handle = await fs.open(filePath, 'r');
  const buffer = Buffer.alloc(1024);
  const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
  await handle.close();
  const detectedMime = detectMime(buffer.subarray(0, bytesRead), kind);
  if (!detectedMime || detectedMime !== row.mime_type) throw new Error('O conteúdo do ficheiro não corresponde ao formato declarado.');

  if (kind === 'video' || kind === 'audio') {
    const mediaInfo = await probeMedia(filePath, kind);
    if (kind === 'video') {
      if (!Number.isFinite(mediaInfo.durationSeconds) || mediaInfo.durationSeconds <= 0) {
        throw new Error('Não foi possível confirmar a duração do vídeo.');
      }
      if (mediaInfo.durationSeconds > MAX_VIDEO_DURATION_SECONDS) {
        throw new Error('O vídeo excede o limite de 1 minuto para vídeos curtos.');
      }
    }
  }
  const optimization = await optimizeLosslessly(filePath, row.mime_type);
  if (kind === 'video') {
    try {
      await generateVideoPoster(filePath, `${filePath}.poster.jpg`);
    } catch (error) {
      console.warn(`[Impacta Media] nÃ£o foi possÃ­vel criar a prÃ©-visualizaÃ§Ã£o do vÃ­deo ${row.id}: ${error.message}`);
    }
  }
  if (optimization.changed) {
    const [finalStat, sha256] = await Promise.all([fs.stat(filePath), hashFile(filePath)]);
    try {
      await setState(row.id, 'ready', { sizeBytes: finalStat.size, sha256, mimeType: optimization.mimeType });
    } catch (error) {
      await fs.unlink(filePath).catch(() => {});
      await fs.rename(optimization.backupPath, filePath).catch(() => {});
      throw error;
    }
    await fs.unlink(optimization.backupPath).catch(() => {});
    console.log(`[Impacta Media] ficheiro optimizado sem perdas ${row.id} (${optimization.mimeType}, ${finalStat.size} bytes)`);
  } else {
    await setState(row.id, 'ready');
    console.log(`[Impacta Media] ficheiro pronto sem alteração de qualidade ${row.id} (${row.mime_type}, ${stat.size} bytes)`);
  }
}

async function rejectAsset(row, error) {
  const filePath = safeStoragePath(row.storage_key);
  const backupPath = filePath + '.original';
  try {
    await fs.access(backupPath);
    await fs.unlink(filePath).catch(() => {});
    await fs.rename(backupPath, filePath);
  } catch (_) {}
  try {
    await setState(row.id, 'rejected');
  } catch (dbError) {
    console.error('[Impacta Media] não foi possível rejeitar o ficheiro; original mantido:', dbError.message);
    return;
  }
  try { await fs.unlink(filePath); } catch (_) {}
  console.warn(`[Impacta Media] ficheiro rejeitado ${row.id}: ${error.message}`);
}

async function runWorker() {
  await mediaDatabase.query('SELECT 1');
  let queueReady = false;
  console.log('[Impacta Media] worker de validação e conversão ativo');
  while (true) {
    try {
      const result = await mediaDatabase.query(
        `SELECT id, storage_provider, storage_key, original_filename, mime_type, size_bytes, requested_scope
           FROM impacta.media_assets
          WHERE status = 'quarantined'
          ORDER BY created_at, id
          LIMIT 1`
      );
      if (!queueReady && process.send) process.send('ready');
      queueReady = true;
      const row = result.rows[0];
      if (!row) {
        await sleep(Number(process.env.MEDIA_WORKER_POLL_MS) || 1200);
        continue;
      }
      try {
        if (row.storage_provider !== 'local') throw new Error('Este fornecedor de armazenamento não está ligado.');
        await processAsset(row);
      } catch (error) {
        await rejectAsset(row, error);
      }
    } catch (error) {
      if (queueReady && process.send) process.send({ type: 'unready' });
      queueReady = false;
      console.error('[Impacta Media] falha temporária no worker:', error.message);
      await sleep(5000);
    }
  }
}

process.on('SIGTERM', async () => {
  await mediaDatabase.pool.end().catch(() => {});
  process.exit(0);
});
process.on('SIGINT', async () => {
  await mediaDatabase.pool.end().catch(() => {});
  process.exit(0);
});

runWorker().catch((error) => {
  console.error('[Impacta Media] worker terminou:', error.message);
  process.exit(1);
});
