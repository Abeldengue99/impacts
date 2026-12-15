(function () {
  'use strict';

  if (!('serviceWorker' in navigator)) return;

  let updateBanner = null;
  let updateRequested = false;
  let pageReloaded = false;
  let watchedRegistration = null;

  function installStyles() {
    if (document.getElementById('impacta-pwa-update-styles')) return;
    const style = document.createElement('style');
    style.id = 'impacta-pwa-update-styles';
    style.textContent = `
      .impacta-pwa-update{position:fixed;z-index:10020;top:calc(env(safe-area-inset-top,0px) + 10px);bottom:auto;left:50%;display:flex;align-items:center;gap:12px;width:min(480px,calc(100vw - 24px));box-sizing:border-box;padding:13px 14px;border:1px solid rgba(255,255,255,.18);border-radius:18px;background:#282451;color:#fff;box-shadow:0 14px 42px rgba(25,20,72,.28);font:500 13px/1.4 Inter,Arial,sans-serif;transform:translateX(-50%);}
      .impacta-pwa-update__icon{width:42px;height:42px;flex:0 0 42px;object-fit:contain;border-radius:12px;background:#fff;}
      .impacta-pwa-update__copy{min-width:0;flex:1;}
      .impacta-pwa-update__copy strong{display:block;margin-bottom:2px;color:#fff;font-size:13px;font-weight:800;}
      .impacta-pwa-update__copy span{display:block;color:rgba(255,255,255,.73);font-size:11px;}
      .impacta-pwa-update__apply{min-height:40px;padding:0 13px;border:0;border-radius:999px;background:#fff;color:#4f40c7;font:800 12px Inter,Arial,sans-serif;cursor:pointer;white-space:nowrap;}
      .impacta-pwa-update__apply:disabled{opacity:.72;cursor:wait;}
      .impacta-pwa-update__later{width:32px;height:36px;flex:0 0 32px;border:0;border-radius:9px;background:transparent;color:rgba(255,255,255,.68);font:400 23px/1 Arial,sans-serif;cursor:pointer;}
      .impacta-pwa-update__apply:focus-visible,.impacta-pwa-update__later:focus-visible{outline:2px solid #c7c1ff;outline-offset:2px;}
      @media(max-width:440px){.impacta-pwa-update{top:calc(env(safe-area-inset-top,0px) + 8px);left:10px;width:calc(100vw - 20px);gap:8px;padding:10px 11px;transform:none;border-radius:15px}.impacta-pwa-update__icon{width:34px;height:34px;flex-basis:34px}.impacta-pwa-update__copy strong{font-size:12px}.impacta-pwa-update__copy span{font-size:10px}.impacta-pwa-update__apply{min-height:38px;padding:0 10px;font-size:11px}.impacta-pwa-update__later{width:28px;flex-basis:28px}}
    `;
    document.head.appendChild(style);
  }

  function hideUpdateBanner() {
    updateBanner?.remove();
    updateBanner = null;
    document.body?.classList.remove('impacta-has-pwa-update');
  }

  function showUpdateBanner(registration) {
    if (updateBanner || !registration.waiting || !navigator.serviceWorker.controller || !document.body) return;
    installStyles();
    const banner = document.createElement('aside');
    banner.className = 'impacta-pwa-update';
    banner.setAttribute('role', 'status');
    banner.setAttribute('aria-live', 'polite');
    banner.style.setProperty('position', 'fixed', 'important');
    banner.style.setProperty('top', 'calc(env(safe-area-inset-top, 0px) + 10px)', 'important');
    banner.style.setProperty('bottom', 'auto', 'important');
    banner.style.setProperty('inset-block-start', 'calc(env(safe-area-inset-top, 0px) + 10px)', 'important');
    banner.style.setProperty('inset-block-end', 'auto', 'important');
    banner.style.setProperty('z-index', '2147483000', 'important');
    if (window.matchMedia('(max-width: 440px)').matches) {
      banner.style.setProperty('left', '10px', 'important');
      banner.style.setProperty('right', '10px', 'important');
      banner.style.setProperty('width', 'auto', 'important');
      banner.style.setProperty('transform', 'none', 'important');
    }
    banner.innerHTML = `
      <img class="impacta-pwa-update__icon" src="../public/icons/impactaao-icon-48.png?v=1.0.1" alt="" />
      <div class="impacta-pwa-update__copy"><strong>Nova versão disponível</strong><span>Actualiza a Impactaao para usar as melhorias mais recentes.</span></div>
      <button type="button" class="impacta-pwa-update__apply">Actualizar</button>
      <button type="button" class="impacta-pwa-update__later" aria-label="Actualizar mais tarde" title="Mais tarde">×</button>`;
    document.body.appendChild(banner);
    updateBanner = banner;
    document.body.classList.add('impacta-has-pwa-update');

    banner.querySelector('.impacta-pwa-update__apply')?.addEventListener('click', () => {
      const waitingWorker = registration.waiting;
      if (!waitingWorker) {
        hideUpdateBanner();
        return;
      }
      updateRequested = true;
      const button = banner.querySelector('.impacta-pwa-update__apply');
      if (button) {
        button.disabled = true;
        button.textContent = 'A actualizar…';
      }
      waitingWorker.postMessage({ type: 'IMPACTA_SKIP_WAITING' });
    });
    banner.querySelector('.impacta-pwa-update__later')?.addEventListener('click', hideUpdateBanner);
  }

  function watchRegistration(registration) {
    if (!registration || watchedRegistration === registration) return;
    watchedRegistration = registration;

    const maybeShowUpdate = () => {
      if (registration.waiting) showUpdateBanner(registration);
    };
    maybeShowUpdate();
    registration.addEventListener('updatefound', () => {
      const installing = registration.installing;
      if (!installing) return;
      installing.addEventListener('statechange', () => {
        if (installing.state === 'installed' && navigator.serviceWorker.controller) maybeShowUpdate();
      });
    });

    const checkForUpdate = () => {
      if (document.visibilityState === 'visible') void registration.update().catch(() => {});
    };
    checkForUpdate();
    window.setInterval(checkForUpdate, 60 * 60 * 1000);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') checkForUpdate();
    });
  }

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!updateRequested || pageReloaded) return;
    pageReloaded = true;
    window.location.reload();
  });

  window.ImpactaPwaUpdates = { watch: watchRegistration };
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('../sw.js', { scope: '../', updateViaCache: 'none' })
      .then(watchRegistration)
      .catch(() => {});
  }, { once: true });
})();
