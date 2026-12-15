/* ============================================================
   IMPACTA — Gestor de serviço e suporte ao modo offline
   Versão: 1.0.61
   ============================================================ */

const FRONTEND_PATH = new URL('./', self.registration.scope).pathname.replace(/\/$/, '');
// Incrementa esta versão em cada lançamento para renovar a cache da aplicação.
const CACHE_SCOPE = FRONTEND_PATH.replace(/[^a-z0-9]+/gi, '_');
const CACHE_NAME = `impacta-v4.0.64-${CACHE_SCOPE}`;
function resolveAssetPath(value) {
  const legacyPrefix = '/Impactaa/frontend';
  return value.startsWith(`${legacyPrefix}/`)
    ? `${FRONTEND_PATH}${value.slice(legacyPrefix.length)}`
    : value;
}

const FRESH_ONLINE_ASSETS = new Set([
  '/Impactaa/frontend/assets/js/api-client.js',
  '/Impactaa/frontend/assets/js/scroll-navigation.js',
  '/Impactaa/frontend/assets/css/scroll-navigation.css',
  '/Impactaa/frontend/assets/js/auth-pages.js',
  '/Impactaa/frontend/assets/js/data.js',
  '/Impactaa/frontend/assets/js/connection-mode.js',
  '/Impactaa/frontend/assets/js/inbox-live.js',
  '/Impactaa/frontend/assets/js/notification-center.js',
  '/Impactaa/frontend/assets/js/app.js',
  '/Impactaa/frontend/assets/js/assistant.js',
  '/Impactaa/frontend/assets/css/assistant.css',
  '/Impactaa/frontend/assets/js/platform-announcements.js',
  '/Impactaa/frontend/assets/js/modal-notifications.js',
  '/Impactaa/frontend/assets/js/interactions.js',
  '/Impactaa/frontend/assets/js/reels-live.js',
  '/Impactaa/frontend/assets/js/learning-continuity.js',
  '/Impactaa/frontend/assets/css/reel-modal-fit.css',
  '/Impactaa/frontend/assets/css/short-video-catalog.css',
  '/Impactaa/frontend/assets/js/comment-mentions.js',
  '/Impactaa/frontend/assets/js/profile.js',
  '/Impactaa/frontend/assets/js/profile-identity.js',
  '/Impactaa/frontend/assets/js/discover-live.js',
  '/Impactaa/frontend/assets/js/institutions-directory.js',
  '/Impactaa/frontend/assets/js/discovery-widgets-fix.js',
  '/Impactaa/frontend/assets/js/i18n.js',
  '/Impactaa/frontend/assets/js/pwa-lifecycle.js',
  '/Impactaa/frontend/assets/js/games.js',
  '/Impactaa/frontend/assets/css/games.css',
  '/Impactaa/frontend/assets/js/search-live.js',
  '/Impactaa/frontend/assets/js/smart-community-search.js',
  '/Impactaa/frontend/assets/js/community-layout-resize.js',
  '/Impactaa/frontend/assets/js/sidebar-fill.js',
  '/Impactaa/frontend/assets/js/theme-mode.js',
  '/Impactaa/frontend/assets/css/theme-dark.css',
  '/Impactaa/frontend/assets/js/mobile-navigation.js',
  '/Impactaa/frontend/assets/css/mobile-polish.css',
  '/Impactaa/frontend/assets/css/mobile-polish-2026-12-03.css?v=1.0.2',
  '/Impactaa/frontend/assets/css/mobile-community-modal-fix-2026-12-03.css',
  '/Impactaa/frontend/assets/css/new-profile-feed-layout-2026-12-04.css',
  '/Impactaa/frontend/assets/css/jobs.css',
  '/Impactaa/frontend/assets/js/jobs.js',
  '/Impactaa/frontend/assets/js/feed-live.js',
  '/Impactaa/frontend/assets/js/material-experience.js',
  '/Impactaa/frontend/assets/js/information-center.js',
  '/Impactaa/frontend/assets/js/notification-interaction-fix.js',
  '/Impactaa/frontend/assets/css/visual-refresh.css',
  '/Impactaa/frontend/assets/css/platform-announcements.css',
  '/Impactaa/frontend/assets/css/material-experience.css',
  '/Impactaa/frontend/assets/css/information-center.css',
  '/Impactaa/frontend/assets/css/inbox-ui.css',
  '/Impactaa/frontend/assets/css/mobile-modal-bottom-edge.css'
].map(resolveAssetPath));
const STATIC_ASSETS = [
  './assets/css/assistant.css?v=1.0.6',
  './assets/css/theme-dark.css?v=1.0.0',
  './assets/js/theme-mode.js?v=1.0.0',
  './assets/js/assistant.js?v=1.0.4',
  './assets/css/account-experience.css?v=1.0.1',
  './assets/css/reel-modal-fit.css?v=1.0.5',
  './assets/js/offline-action-queue.js?v=1.0.2',
  './assets/js/offline-action-bridge.js?v=1.0.1',
  './assets/js/learning-continuity.js?v=1.0.2',
  './assets/js/account-experience.js?v=1.0.2',
  '/Impactaa/frontend/pages/index.html',
  '/Impactaa/frontend/pages/info.html',
  '/Impactaa/frontend/pages/community.html',
  '/Impactaa/frontend/pages/service-unavailable.html',
  '/Impactaa/frontend/pages/admin.html',
  '/Impactaa/frontend/pages/login.html',
  '/Impactaa/frontend/pages/signup.html',
  '/Impactaa/frontend/pages/forgot-password.html',
  '/Impactaa/frontend/pages/verify-email.html',
  '/Impactaa/frontend/pages/reset-password.html',
  '/Impactaa/frontend/assets/css/variables.css',
  '/Impactaa/frontend/assets/css/base.css',
  '/Impactaa/frontend/assets/css/layout.css',
  '/Impactaa/frontend/assets/css/components.css?v=2.2.11',
  '/Impactaa/frontend/assets/css/short-video-catalog.css?v=1.1.5',
  '/Impactaa/frontend/assets/css/logout-modal-fix.css?v=1.0.0',
  '/Impactaa/frontend/assets/css/post-comment-management.css?v=1.0.1',
  '/Impactaa/frontend/assets/css/material-experience.css?v=1.0.8',
  '/Impactaa/frontend/assets/css/information-center.css?v=1.1.1',
  '/Impactaa/frontend/assets/css/mobile-polish.css?v=1.0.3',
  '/Impactaa/frontend/assets/css/mobile-polish-2026-12-03.css?v=1.0.2',
  '/Impactaa/frontend/assets/css/mobile-community-modal-fix-2026-12-03.css',
  '/Impactaa/frontend/assets/css/new-profile-feed-layout-2026-12-04.css',
  '/Impactaa/frontend/assets/css/responsive.css',
  '/Impactaa/frontend/assets/css/visual-refresh.css?v=2.5.39',
  '/Impactaa/frontend/assets/css/scroll-navigation.css?v=1.0.3',
  '/Impactaa/frontend/assets/css/platform-announcements.css?v=1.0.3',
  '/Impactaa/frontend/assets/css/community-layout-fill.css?v=1.1.13',
  '/Impactaa/frontend/assets/css/community-chat.css?v=1.0.9',
  '/Impactaa/frontend/assets/css/institution-ranking.css?v=1.0.4',
  '/Impactaa/frontend/assets/css/discovery-widgets.css?v=1.0.5',
  '/Impactaa/frontend/assets/css/sidebar-fill.css?v=1.1.1',
  '/Impactaa/frontend/assets/css/explore-carousel.css?v=1.0.3',
  '/Impactaa/frontend/assets/css/smart-community-search.css?v=1.0.2',
  '/Impactaa/frontend/assets/css/messages-welcome-carousel.css?v=1.0.1',
  '/Impactaa/frontend/assets/css/shorts-welcome-carousel.css?v=1.0.1',
  '/Impactaa/frontend/assets/css/community-hero.css?v=1.0.8',
  '/Impactaa/frontend/assets/css/community-hero-mobile-fix.css?v=1.0.7',
  '/Impactaa/frontend/assets/css/explore-results-layout.css?v=1.1.3',
  '/Impactaa/frontend/assets/css/text-expander.css?v=1.0.1',
  '/Impactaa/frontend/assets/css/visitor.css?v=2.5.6',
  '/Impactaa/frontend/assets/css/visitor-nav-icons.css?v=1.0.2',
  '/Impactaa/frontend/assets/css/auth.css?v=2.5.11',
  '/Impactaa/frontend/assets/css/admin.css?v=3.6.3',
  '/Impactaa/frontend/assets/css/jobs.css?v=1.0.7',
  '/Impactaa/frontend/assets/css/inbox-ui.css?v=1.0.7',
  '/Impactaa/frontend/assets/css/mobile-modal-bottom-edge.css?v=1.0.1',
  '/Impactaa/frontend/assets/js/data.js?v=3.0.5',
  '/Impactaa/frontend/assets/js/api-client.js?v=3.1.29',
  '/Impactaa/frontend/assets/js/scroll-navigation.js?v=1.0.2',
  '/Impactaa/frontend/assets/js/feed-live.js?v=3.0.32',
  '/Impactaa/frontend/assets/js/material-experience.js?v=1.0.24',
  '/Impactaa/frontend/assets/js/post-comment-management.js?v=1.0.9',
  '/Impactaa/frontend/assets/js/reels-live.js?v=3.2.5',
  '/Impactaa/frontend/assets/js/discover-live.js?v=3.0.11',
  '/Impactaa/frontend/assets/js/institutions-directory.js?v=1.0.0',
  '/Impactaa/frontend/assets/js/communities-live.js?v=3.1.2',
  '/Impactaa/frontend/assets/js/community-chat-ui.js?v=1.1.3',
  '/Impactaa/frontend/assets/js/users-live.js?v=3.0.2',
  '/Impactaa/frontend/assets/js/inbox-live.js?v=3.0.13',
  '/Impactaa/frontend/assets/js/search-live.js?v=3.0.16',
  '/Impactaa/frontend/assets/js/route-screen-sync.js?v=1.20.4',
  '/Impactaa/frontend/assets/js/explore-carousel.js?v=1.0.5',
  '/Impactaa/frontend/assets/js/smart-community-search.js?v=1.0.4',
  '/Impactaa/frontend/assets/js/messages-welcome-carousel.js?v=1.0.3',
  '/Impactaa/frontend/assets/js/shorts-welcome-carousel.js?v=1.0.3',
  '/Impactaa/frontend/assets/js/community-hero.js?v=1.0.3',
  '/Impactaa/frontend/assets/js/explore-results-layout.js?v=1.0.4',
  '/Impactaa/frontend/assets/js/trending-topics-controls.js?v=1.0.4',
  '/Impactaa/frontend/assets/js/jobs.js?v=1.0.9',
  '/Impactaa/frontend/assets/js/offline-storage.js?v=3.0.6',
  '/Impactaa/frontend/assets/js/connection-mode.js?v=1.0.0',
  '/Impactaa/frontend/assets/js/app.js?v=3.0.89',
  '/Impactaa/frontend/assets/js/platform-announcements.js?v=1.0.7',
  '/Impactaa/frontend/assets/js/mobile-navigation.js?v=1.9.4',
  '/Impactaa/frontend/assets/js/text-expander.js?v=1.0.5',
  '/Impactaa/frontend/assets/js/sidebar-fill.js?v=1.1.2',
  '/Impactaa/frontend/assets/css/sidebar-account-actions.css?v=1.0.1',
  '/Impactaa/frontend/assets/js/sidebar-account-actions.js?v=1.0.3',
  '/Impactaa/frontend/assets/js/community-layout-resize.js?v=1.1.5',
  '/Impactaa/frontend/assets/js/i18n.js?v=2.2.5',
  '/Impactaa/frontend/assets/js/i18n-overrides.js?v=2.5.26',
  '/Impactaa/frontend/assets/js/visitor-page.js?v=2.4.10',
  '/Impactaa/frontend/assets/js/auth-pages.js?v=3.0.10',
  '/Impactaa/frontend/assets/js/auth-action-pages.js?v=3.0.7',
  '/Impactaa/frontend/assets/js/profile.js?v=2.8.4',
  '/Impactaa/frontend/assets/js/profile-identity.js?v=1.0.6',
  '/Impactaa/frontend/assets/js/discovery-widgets-fix.js?v=1.0.14',
  '/Impactaa/frontend/assets/js/modal-notifications.js?v=1.0.3',
  '/Impactaa/frontend/assets/js/admin.js?v=4.1.8',
  '/Impactaa/frontend/assets/js/admin-page.js?v=1.0.0',
  '/Impactaa/frontend/assets/js/information-center.js?v=1.1.5',
  '/Impactaa/frontend/assets/js/notification-interaction-fix.js?v=1.0.10',
  '/Impactaa/frontend/assets/js/notification-center.js?v=1.0.5',
  '/Impactaa/frontend/assets/js/games.js?v=1.0.9',
  '/Impactaa/frontend/assets/css/games.css?v=1.0.5',
  '/Impactaa/frontend/assets/js/pwa-lifecycle.js?v=1.0.2',
  '/Impactaa/frontend/assets/images/abel-tabela-dengue.png',
  '/Impactaa/frontend/assets/js/interactions.js?v=3.0.27',
  '/Impactaa/frontend/assets/js/comment-mentions.js?v=1.0.2',
  '/Impactaa/frontend/assets/images/auth-learning.svg',
  '/Impactaa/frontend/assets/images/auth-learning-animated.svg?v=1',
  '/Impactaa/frontend/public/icons/impactaao-logo.png?v=1.0.2',
  '/Impactaa/frontend/public/icons/impactaao-icon-192.png?v=1.0.1',
  '/Impactaa/frontend/public/icons/impactaao-favicon.png?v=1.0.1',
  '/Impactaa/frontend/assets/images/impactaao-social-card.png',
  '/Impactaa/frontend/public/manifest.json?v=4.0.1',
  'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap',
].map(resolveAssetPath);

// ── Instalação: guardar previamente os ficheiros estáticos ───────────────
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      // Guarda os recursos disponíveis e ignora falhas em endereços externos.
      return Promise.allSettled(
        STATIC_ASSETS.map(url => cache.add(url).catch(() => {}))
      );
    })
  );
});

// ── Activação: remover cópias antigas ────────────────────────────────────
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames
          .filter(name => name !== CACHE_NAME && name.startsWith('impacta-v') && name.endsWith(`-${CACHE_SCOPE}`))
          .map(name => caches.delete(name))
      );
    }).then(() => self.clients.claim())
  );
});

// ── Pedidos: primeiro a cache para recursos e a rede para páginas ────────
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Não intercepta pedidos que não sejam GET.
  if (request.method !== 'GET') return;

  // Não intercepta extensões do navegador nem outros protocolos externos.
  if (!url.protocol.startsWith('http')) return;
  if (url.pathname.includes('/api/')) return;

  // Mantém actualizadas na rede as acções dos materiais e o respectivo leitor.
  // A comparação do endereço completo respeita parâmetros e permite a cópia offline.
  if (FRESH_ONLINE_ASSETS.has(url.pathname)) {
    event.respondWith(
      fetch(request, { cache: 'no-store' })
        .then(response => {
          if (!response || response.status !== 200 || response.type === 'opaque') return response;
          return caches.open(CACHE_NAME)
            .then(cache => cache.put(request, response.clone()).catch(() => {}))
            .then(() => response);
        })
        .catch(() => caches.match(request))
    );
    return;
  }
  // Para páginas HTML, tenta primeiro a rede e recorre à cache se necessário.
  if (request.headers.get('accept')?.includes('text/html')) {
    event.respondWith(
      fetch(request)
        .then(response => {
          const clone = response.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(request, clone));
          return response;
        })
        .catch(() => caches.match(request))
    );
    return;
  }
  // Para CSS, JavaScript e imagens, tenta primeiro a cache e depois a rede.
  event.respondWith(
    caches.match(request).then(cached => {
      if (cached) return cached;
      return fetch(request).then(response => {
        if (!response || response.status !== 200 || response.type === 'opaque') {
          return response;
        }
        const clone = response.clone();
        caches.open(CACHE_NAME).then(cache => cache.put(request, clone));
        return response;
      });
    })
  );
});

// ── Notificações push: suporte preparado para utilização futura ───────────
self.addEventListener('push', (event) => {
  if (!event.data) return;
  const data = event.data.json();
  event.waitUntil(
    self.registration.showNotification(data.title || 'Impactaao', {
      body: data.body || 'H\u00e1 conte\u00fado novo na Impactaao.',
      icon: `${FRONTEND_PATH}/public/icons/impactaao-icon-192.png`,
      badge: `${FRONTEND_PATH}/public/icons/impactaao-icon-192.png`,
      tag: data.tag || 'impactaao-notification',
      data: { url: data.url || `${FRONTEND_PATH}/pages/index.html` },
      vibrate: [100, 50, 100],
      actions: [
        { action: 'open',    title: 'Abrir' },
        { action: 'dismiss', title: 'Fechar' },
      ],
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  if (event.action === 'dismiss') return;
  const target = event.notification.data?.url || `${FRONTEND_PATH}/pages/index.html`;
  const destination = new URL(target, self.registration.scope);
  if (destination.origin !== self.location.origin) {
    destination.href = new URL(`${FRONTEND_PATH}/pages/index.html`, self.location.origin).href;
  }
  event.waitUntil(clients.openWindow(destination.href));
});



// Revisão de 2026-11-14: expansão de texto, espaçamento do carrossel e comunidades.
self.addEventListener('message', (event) => {
  if (event.data?.type === 'IMPACTA_SKIP_WAITING') event.waitUntil(self.skipWaiting());
});
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
/* Atualização do catálogo de instituições: activar nova versão do worker. */
// Refresh the application modal styles after the compact layout update.
