(function () {
  'use strict';

  const allowedModes = new Set(['automatic', 'save_data', 'full_quality']);
  const connection = navigator.connection || navigator.mozConnection || navigator.webkitConnection || null;
  let selectedMode = 'automatic';

  function shouldSaveData() {
    if (selectedMode === 'save_data') return true;
    if (selectedMode === 'full_quality') return false;
    if (!connection) return false;
    return connection.saveData === true
      || /^(slow-2g|2g)$/i.test(String(connection.effectiveType || ''))
      || Number(connection.downlink) > 0 && Number(connection.downlink) < 0.8;
  }

  function prepareMedia(root) {
    const conserve = shouldSaveData();
    const mediaNodes = [];
    if (typeof HTMLMediaElement !== 'undefined' && root instanceof HTMLMediaElement) mediaNodes.push(root);
    if (root.querySelectorAll) mediaNodes.push(...root.querySelectorAll('video, audio'));
    mediaNodes.forEach((media) => {
      if (!media.dataset.impactaModeManaged) {
        media.dataset.impactaModeManaged = 'true';
        media.dataset.impactaOriginalPreload = media.getAttribute('preload') || '';
        media.dataset.impactaOriginalAutoplay = media.hasAttribute('autoplay') ? 'true' : 'false';
      }
      if (conserve) {
        if (!media.paused) media.pause();
        media.autoplay = false;
        media.removeAttribute('autoplay');
        media.preload = 'none';
      } else {
        const originalPreload = media.dataset.impactaOriginalPreload;
        if (originalPreload) media.setAttribute('preload', originalPreload);
        else media.removeAttribute('preload');
        if (media.dataset.impactaOriginalAutoplay === 'true') media.setAttribute('autoplay', '');
        media.autoplay = media.dataset.impactaOriginalAutoplay === 'true';
      }
    });

    if (!conserve || !root.querySelectorAll) return;
    const images = [];
    if (typeof HTMLImageElement !== 'undefined' && root instanceof HTMLImageElement) images.push(root);
    images.push(...root.querySelectorAll('img'));
    images.forEach((image) => {
      if (image.complete || image.loading === 'eager') return;
      const bounds = image.getBoundingClientRect();
      if (bounds.top > window.innerHeight || bounds.bottom < 0) image.loading = 'lazy';
      image.decoding = 'async';
    });
  }

  function apply(mode) {
    selectedMode = allowedModes.has(mode) ? mode : 'automatic';
    const conserve = shouldSaveData();
    document.documentElement.dataset.impactaConnectionMode = selectedMode;
    document.documentElement.classList.toggle('impacta-save-data', conserve);
    prepareMedia(document);
  }

  window.ImpactaConnectionMode = {
    apply,
    shouldSaveData
  };

  const observer = new MutationObserver((records) => {
    records.forEach((record) => record.addedNodes.forEach((node) => {
      if (node.nodeType === Node.ELEMENT_NODE) prepareMedia(node);
    }));
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });

  if (connection?.addEventListener) connection.addEventListener('change', () => apply(selectedMode));
  else if (connection?.addListener) connection.addListener(() => apply(selectedMode));

  const bootstrapTimer = window.setInterval(() => {
    try {
      if (typeof IMPACTA_DATA === 'undefined' || !IMPACTA_DATA?.currentUser) return;
      apply(IMPACTA_DATA.currentUser.connectionMode);
      window.clearInterval(bootstrapTimer);
    } catch (_) {
      // Aguarda o perfil da sessão terminar de carregar.
    }
  }, 150);
  window.setTimeout(() => window.clearInterval(bootstrapTimer), 30000);
})();
