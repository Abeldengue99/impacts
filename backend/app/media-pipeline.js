'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { spawn } = require('node:child_process');

const MEBIBYTE = 1024 * 1024;
const MAX_UPLOAD_BYTES_BY_KIND = Object.freeze({
  photo: 5 * MEBIBYTE,
  video: 25 * MEBIBYTE,
  ebook: 20 * MEBIBYTE,
  audio: 10 * MEBIBYTE
});
const MAX_VIDEO_DURATION_SECONDS = 60;
const videoPosterJobs = new Map();

function detectMime(header, kind) {
  if (!Buffer.isBuffer(header) || header.length < 4) return null;
  if (kind === 'photo') {
    if (header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff) return 'image/jpeg';
    if (header.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png';
    if (header.subarray(0, 4).toString('ascii') === 'RIFF' && header.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
    if (['GIF87a', 'GIF89a'].includes(header.subarray(0, 6).toString('ascii'))) return 'image/gif';
    if (header.subarray(0, 2).toString('ascii') === 'BM') return 'image/bmp';
    if (header[0] === 0x49 && header[1] === 0x49 && header[2] === 0x2a && header[3] === 0) return 'image/tiff';
    if (header[0] === 0x4d && header[1] === 0x4d && header[2] === 0 && header[3] === 0x2a) return 'image/tiff';
    return null;
  }
  if (kind === 'video' || kind === 'audio') {
    if (header.subarray(0, 4).toString('ascii') === 'RIFF') {
      const riffType = header.subarray(8, 12).toString('ascii');
      if (kind === 'audio' && riffType === 'WAVE') return 'audio/wav';
      if (kind === 'video' && riffType === 'AVI ') return 'video/x-msvideo';
    }
    if (header.subarray(0, 4).toString('ascii') === 'fLaC' && kind === 'audio') return 'audio/flac';
    if (header.subarray(0, 4).toString('ascii') === 'OggS') return kind === 'audio' ? 'audio/ogg' : null;
    if (header.subarray(0, 3).toString('ascii') === 'ID3' && kind === 'audio') return 'audio/mpeg';
    if (header[0] === 0xff && (header[1] & 0xe0) === 0xe0 && kind === 'audio') return 'audio/mpeg';
    if (header[0] === 0xff && header[1] === 0xf1 && kind === 'audio') return 'audio/aac';
    if (header[0] === 0xff && header[1] === 0xf9 && kind === 'audio') return 'audio/aac';
    if (header.subarray(4, 8).toString('ascii') === 'ftyp') {
      if (kind === 'audio') return 'audio/mp4';
      return header.subarray(8, 12).toString('ascii') === 'qt  ' ? 'video/quicktime' : 'video/mp4';
    }
    if (header[0] === 0x1a && header[1] === 0x45 && header[2] === 0xdf && header[3] === 0xa3) {
      return kind === 'audio' ? 'audio/webm' : 'video/webm';
    }
    return null;
  }
  if (kind === 'ebook') {
    if (header.subarray(0, 5).toString('ascii') === '%PDF-') return 'application/pdf';
    if (header.length >= 58 && header.readUInt32LE(0) === 0x04034b50) {
      const nameLength = header.readUInt16LE(26);
      const extraLength = header.readUInt16LE(28);
      const name = header.subarray(30, 30 + nameLength).toString('utf8');
      const dataStart = 30 + nameLength + extraLength;
      const method = header.readUInt16LE(8);
      const mimeEntry = header.subarray(dataStart, dataStart + 20).toString('ascii');
      if (name === 'mimetype' && method === 0 && mimeEntry === 'application/epub+zip') return 'application/epub+zip';
    }
  }
  return null;
}

const MIME_EXTENSIONS = {
  'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif',
  'image/bmp': '.bmp', 'image/tiff': '.tif', 'video/mp4': '.mp4', 'video/quicktime': '.mov',
  'video/webm': '.webm', 'video/x-msvideo': '.avi', 'audio/wav': '.wav', 'audio/flac': '.flac',
  'audio/ogg': '.ogg', 'audio/mpeg': '.mp3', 'audio/aac': '.aac', 'audio/mp4': '.m4a',
  'audio/webm': '.webm', 'application/pdf': '.pdf', 'application/epub+zip': '.epub'
};

function extensionForMime(mime) {
  return MIME_EXTENSIONS[mime] || '.bin';
}

function mediaStorageRoot() {
  return path.resolve(process.env.MEDIA_LOCAL_ROOT || path.resolve(__dirname, '..', '..', '..', '..', 'ImpactaPrivateMedia'));
}

function run(binary, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (chunk) => { if (stderr.length < 12000) stderr += chunk.toString(); });
    child.once('error', reject);
    child.once('close', (code) => code === 0 ? resolve() : reject(new Error(stderr.trim() || `${path.basename(binary)} terminou com código ${code}.`)));
  });
}

async function generateVideoPoster(filePath, posterPath) {
  const inProgress = videoPosterJobs.get(posterPath);
  if (inProgress) return inProgress;
  const job = (async () => {
    try {
      await fsp.access(posterPath);
      return posterPath;
    } catch (_) {}

    const temporaryPath = `${posterPath}.${process.pid}.${Date.now()}.tmp.jpg`;
    try {
      await run(process.env.FFMPEG_PATH || 'ffmpeg', [
        '-hide_banner', '-loglevel', 'error', '-y', '-ss', '0.2', '-i', filePath,
        '-map', '0:v:0', '-frames:v', '1', '-an',
        '-vf', 'scale=640:640:force_original_aspect_ratio=decrease',
        '-q:v', '5', '-f', 'image2', temporaryPath
      ]);
      const stat = await fsp.stat(temporaryPath);
      if (!stat.isFile() || stat.size < 1 || stat.size > 1024 * 1024) {
        throw new Error('A miniatura do vídeo excede o tamanho permitido.');
      }
      try {
        await fsp.rename(temporaryPath, posterPath);
      } catch (error) {
        if (!['EEXIST', 'EPERM'].includes(error.code)) throw error;
        await fsp.unlink(temporaryPath).catch(() => {});
      }
      return posterPath;
    } catch (error) {
      await fsp.unlink(temporaryPath).catch(() => {});
      throw error;
    }
  })();
  videoPosterJobs.set(posterPath, job);
  try {
    return await job;
  } finally {
    if (videoPosterJobs.get(posterPath) === job) videoPosterJobs.delete(posterPath);
  }
}

function probeMedia(filePath, kind) {
  const binary = process.env.FFPROBE_PATH || 'ffprobe';
  return new Promise((resolve, reject) => {
    const child = spawn(binary, ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,duration', '-of', 'json', filePath], {
      windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { if (stdout.length < 1024 * 1024) stdout += chunk.toString(); });
    child.stderr.on('data', (chunk) => { if (stderr.length < 12000) stderr += chunk.toString(); });
    child.once('error', reject);
    child.once('close', (code) => {
      if (code !== 0) return reject(new Error(stderr.trim() || 'O ficheiro multimédia não pôde ser analisado.'));
      try {
        const metadata = JSON.parse(stdout);
        const streams = metadata.streams || [];
        const wanted = kind === 'video' ? 'video' : 'audio';
        if (!streams.some((stream) => stream.codec_type === wanted)) return reject(new Error('O ficheiro não contém uma faixa de áudio ou vídeo válida.'));
        const videoDurations = streams
          .filter((stream) => stream.codec_type === 'video')
          .map((stream) => Number(stream.duration))
          .filter((duration) => Number.isFinite(duration) && duration > 0);
        const formatDuration = Number(metadata.format?.duration);
        if (Number.isFinite(formatDuration) && formatDuration > 0) videoDurations.push(formatDuration);
        resolve({ streams, durationSeconds: videoDurations.length ? Math.max(...videoDurations) : null });
      } catch (error) {
        reject(error);
      }
    });
  });
}

async function hashFile(filePath) {
  const hash = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(filePath)) hash.update(chunk);
  return hash.digest();
}

async function optimizeLosslessly(filePath, mime) {
  const sourceExtension = path.extname(filePath).toLowerCase();
  let outputExtension = sourceExtension;
  let outputMime = mime;
  let binary = process.env.FFMPEG_PATH || 'ffmpeg';
  let args = null;

  if (mime === 'image/png') {
    const head = await fsp.readFile(filePath).then((buffer) => buffer.subarray(0, Math.min(buffer.length, 1024 * 1024)));
    if (head.includes(Buffer.from('acTL'))) return { changed: false, mimeType: mime };
    args = ['-hide_banner', '-loglevel', 'error', '-y', '-i', filePath, '-frames:v', '1', '-map_metadata', '-1', '-compression_level', '9', '-pred', '5'];
  } else if (['image/jpeg', 'image/bmp', 'image/tiff'].includes(mime)) {
    outputExtension = '.webp';
    outputMime = 'image/webp';
    args = ['-hide_banner', '-loglevel', 'error', '-y', '-i', filePath, '-frames:v', '1', '-map_metadata', '-1', '-c:v', 'libwebp', '-lossless', '1', '-compression_level', '6'];
  } else if (mime.startsWith('video/')) {
    args = ['-hide_banner', '-loglevel', 'error', '-y', '-i', filePath, '-map', '0:v:0?', '-map', '0:a?', '-c', 'copy', '-map_metadata', '-1'];
    if (mime !== 'video/webm') args.push('-movflags', '+faststart');
  } else if (mime === 'audio/wav') {
    outputExtension = '.flac';
    outputMime = 'audio/flac';
    args = ['-hide_banner', '-loglevel', 'error', '-y', '-i', filePath, '-map', '0:a:0?', '-map_metadata', '0', '-c:a', 'flac', '-compression_level', '12'];
  } else if (mime === 'audio/flac') {
    args = ['-hide_banner', '-loglevel', 'error', '-y', '-i', filePath, '-map', '0:a:0?', '-map_metadata', '0', '-c:a', 'flac', '-compression_level', '12'];
  } else if (mime.startsWith('audio/')) {
    args = ['-hide_banner', '-loglevel', 'error', '-y', '-i', filePath, '-map', '0:a:0?', '-c', 'copy', '-map_metadata', '-1'];
  } else if (mime === 'application/pdf') {
    binary = process.env.QPDF_PATH || 'qpdf';
    outputExtension = '.pdf';
    args = ['--stream-data=compress', '--object-streams=generate', filePath];
  } else {
    return { changed: false, mimeType: mime };
  }

  const optimizedPath = path.join(path.dirname(filePath), path.basename(filePath, sourceExtension) + '.optimized' + outputExtension);
  if (mime === 'application/pdf') args.push(optimizedPath);
  else args.push(optimizedPath);

  try {
    await run(binary, args);
    const [source, optimized] = await Promise.all([fsp.stat(filePath), fsp.stat(optimizedPath)]);
    if (optimized.size >= source.size || optimized.size === 0) return { changed: false, mimeType: mime };
    const backupPath = filePath + '.original';
    await fsp.rename(filePath, backupPath);
    try {
      await fsp.rename(optimizedPath, filePath);
      return { changed: true, mimeType: outputMime, backupPath };
    } catch (error) {
      await fsp.rename(backupPath, filePath).catch(() => {});
      throw error;
    }
  } catch (_) {
    return { changed: false, mimeType: mime };
  } finally {
    await fsp.unlink(optimizedPath).catch(() => {});
  }
}
module.exports = { detectMime, extensionForMime, optimizeLosslessly, generateVideoPoster, hashFile, probeMedia, mediaStorageRoot, MAX_UPLOAD_BYTES_BY_KIND, MAX_VIDEO_DURATION_SECONDS };
