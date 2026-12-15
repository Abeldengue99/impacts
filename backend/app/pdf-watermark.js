'use strict';

const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

async function watermarkPdf(sourcePath, label) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'impacta-watermark-'));
  const outputPath = path.join(directory, 'material-watermarked.pdf');
  const python = process.env.PDF_PYTHON_PATH || process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
  const scriptPath = path.join(__dirname, 'watermark-pdf.py');

  try {
    await new Promise((resolve, reject) => {
      const child = spawn(python, [scriptPath, sourcePath, outputPath, String(label || 'Impactaao · Material de estudo')], {
        windowsHide: true,
        stdio: ['ignore', 'ignore', 'pipe']
      });
      let stderr = '';
      let settled = false;
      const finish = (error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (error) reject(error);
        else resolve();
      };
      const timer = setTimeout(() => {
        child.kill();
        finish(new Error('A marca de água demorou demasiado tempo a ser aplicada.'));
      }, 45000);
      timer.unref?.();
      child.stderr.on('data', (chunk) => { stderr = (stderr + chunk.toString()).slice(-4000); });
      child.once('error', (error) => finish(error));
      child.once('close', (code) => {
        if (code === 0) finish();
        else finish(new Error(stderr.trim() || `O processador PDF terminou com código ${code}.`));
      });
    });
    const output = await fs.stat(outputPath);
    if (!output.size) throw new Error('O PDF marcado ficou vazio.');
    return {
      path: outputPath,
      async cleanup() { await fs.rm(directory, { recursive: true, force: true }); }
    };
  } catch (cause) {
    await fs.rm(directory, { recursive: true, force: true }).catch(() => {});
    const error = new Error('Não foi possível preparar a marca de água do PDF. Instala as dependências de backend/requirements.txt e reinicia a API.');
    error.statusCode = 503;
    error.cause = cause;
    console.error('[Impacta PDF]', cause.message);
    throw error;
  }
}

module.exports = { watermarkPdf };
