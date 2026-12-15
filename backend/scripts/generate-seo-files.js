#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');

function fail(message) {
  console.error(`[SEO] ${message}`);
  process.exit(1);
}

const [pagesBaseArg, siteRootArg, outputDirArg] = process.argv.slice(2);
if (!pagesBaseArg || !siteRootArg || !outputDirArg) {
  fail('Uso: node backend/scripts/generate-seo-files.js <URL-publica-das-paginas> <URL-raiz-do-site> <pasta-publica-de-saida>');
}

let pagesBase;
let siteRoot;
try {
  pagesBase = new URL(pagesBaseArg);
  siteRoot = new URL(siteRootArg);
} catch (_) {
  fail('Indica URLs HTTPS válidas para as páginas públicas e para a raiz do site.');
}
const blockedHost = (host) => host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.test') || host.endsWith('.example') || host.endsWith('.invalid') || /^(\d{1,3}\.){3}\d{1,3}$/.test(host);
if (pagesBase.protocol !== 'https:' || siteRoot.protocol !== 'https:' || blockedHost(pagesBase.hostname.toLowerCase()) || blockedHost(siteRoot.hostname.toLowerCase())) {
  fail('Só são aceites endereços HTTPS públicos. Não será criado sitemap para localhost, IP privado ou domínio de exemplo.');
}
if (pagesBase.origin !== siteRoot.origin || pagesBase.search || pagesBase.hash || siteRoot.search || siteRoot.hash) {
  fail('As páginas e a raiz têm de pertencer ao mesmo site e não podem incluir parâmetros ou fragmentos.');
}
if (!pagesBase.pathname.endsWith('/')) pagesBase.pathname += '/';
const siteRootPath = siteRoot.pathname.endsWith('/') ? siteRoot.pathname : `${siteRoot.pathname}/`;
if (!pagesBase.pathname.startsWith(siteRootPath)) {
  fail('O caminho das páginas públicas tem de estar dentro do caminho da raiz do site.');
}

const outputDir = path.resolve(outputDirArg);
const publicPages = [
  ['./', null],
  ['info.html', 'privacy'],
  ['info.html', 'terms'],
  ['info.html', 'cookies'],
  ['info.html', 'help'],
  ['info.html', 'manuals'],
  ['info.html', 'technical'],
  ['info.html', 'support'],
  ['info.html', 'developer']
];
const urls = publicPages.map(([file, section]) => {
  const url = new URL(file, pagesBase);
  if (section) url.searchParams.set('section', section);
  return `  <url><loc>${escapeXml(url.href)}</loc></url>`;
});
const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
const robots = `User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /backend/\nSitemap: ${new URL(`${siteRootPath}sitemap.xml`, siteRoot.origin).href}\n`;
fs.mkdirSync(outputDir, { recursive: true });
fs.writeFileSync(path.join(outputDir, 'sitemap.xml'), sitemap, 'utf8');
fs.writeFileSync(path.join(outputDir, 'robots.txt'), robots, 'utf8');
console.log(`[SEO] Criados robots.txt e sitemap.xml em ${outputDir}`);

function escapeXml(value) {
  return value.replace(/[<>&"']/g, (character) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[character]);
}
