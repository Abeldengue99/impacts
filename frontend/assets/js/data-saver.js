(() => {
  'use strict';

  const STORAGE_KEY = 'impacta-data-saver';
  const BUTTON_CLASS = 'impacta-data-saver-setting';
  const originals = new WeakMap();
  let enabled = localStorage.getItem(STORAGE_KEY) === 'on';

  const css = document.createElement('style');
  css.textContent = `
    .impacta-data-saver-settings-section {
      margin: 16px 0;
      padding: 16px;
      border: 1px solid #e6e1ff;
      border-radius: 16px;
      background: #faf9ff;
    }
    .impacta-data-saver-settings-section h3 { margin: 0 0 6px; font-size: 1rem; }
    .impacta-data-saver-settings-section p { margin: 0 0 8px; color: #858ba0; }
    .impacta-data-saver-setting {
      display: flex;
      align-items: center;
      gap: 12px;
      width: 100%;
      padding: 12px 14px;
      border: 0;
      border-radius: 12px;
      background: transparent;
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: pointer;
    }
    .impacta-data-saver-setting:hover { background: #f1edff; }
    .impacta-data-saver-setting__copy { display: grid; gap: 2px; flex: 1; }
    .impacta-data-saver-setting__title { font-weight: 700; }
    .impacta-data-saver-setting__hint { color: #858ba0; font-size: .82em; }
    .impacta-data-saver-setting__switch {
      width: 38px; height: 22px; padding: 3px;
      border-radius: 99px; background: #d8d5e5;
      transition: background .2s ease;
    }
    .impacta-data-saver-setting__switch::after {
      content: ''; display: block; width: 16px; height: 16px;
      border-radius: 50%; background: white; transition: transform .2s ease;
    }
    .impacta-data-saver-setting[aria-pressed="true"] .impacta-data-saver-setting__switch { background: #5b49df; }
    .impacta-data-saver-setting[aria-pressed="true"] .impacta-data-saver-setting__switch::after { transform: translateX(16px); }
    .impacta-data-saver-setting:focus-visible { outline: 2px solid #6652ec; outline-offset: 2px; }
  `;
  document.head.append(css);

  const keepAttribute = (element, name) => {
    const saved = originals.get(element) || {};
    if (!(name in saved)) saved[name] = element.hasAttribute(name) ? element.getAttribute(name) : null;
    originals.set(element, saved);
  };

  function prepareMedia(root = document) {
    if (!enabled) return;
    const images = [...(root.matches?.('img') ? [root] : []), ...(root.querySelectorAll?.('img') || [])];
    const videos = [...(root.matches?.('video') ? [root] : []), ...(root.querySelectorAll?.('video') || [])];
    images.forEach((image) => {
      keepAttribute(image, 'loading');
      keepAttribute(image, 'decoding');
      keepAttribute(image, 'fetchpriority');
      image.setAttribute('loading', 'lazy');
      image.setAttribute('decoding', 'async');
      image.setAttribute('fetchpriority', 'low');
    });
    videos.forEach((video) => {
      keepAttribute(video, 'autoplay');
      keepAttribute(video, 'preload');
      video.autoplay = false;
      video.removeAttribute('autoplay');
      video.preload = 'none';
      if (!video.paused) video.pause();
    });
  }

  function restoreMedia() {
    document.querySelectorAll('img, video').forEach((element) => {
      const saved = originals.get(element);
      if (!saved) return;
      Object.entries(saved).forEach(([name, value]) => {
        if (value === null) element.removeAttribute(name);
        else element.setAttribute(name, value);
      });
      originals.delete(element);
    });
  }

  function syncToggleButtons() {
    document.querySelectorAll(`.${BUTTON_CLASS}`).forEach((button) => {
      button.setAttribute('aria-pressed', String(enabled));
      const hint = button.querySelector('.impacta-data-saver-setting__hint');
      if (hint) hint.textContent = enabled ? 'Ativado neste dispositivo' : 'Reduz o uso de imagens e vídeos';
    });
  }

  function applyPreference() {
    document.documentElement.dataset.impactaDataSaver = enabled ? 'on' : 'off';
    if (enabled) prepareMedia();
    else restoreMedia();
    syncToggleButtons();
  }

  function createControl() {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = BUTTON_CLASS;
    button.setAttribute('aria-pressed', String(enabled));
    button.innerHTML = `
      <span aria-hidden="true">◉</span>
      <span class="impacta-data-saver-setting__copy">
        <span class="impacta-data-saver-setting__title">Poupar dados</span>
        <span class="impacta-data-saver-setting__hint"></span>
      </span>
      <span class="impacta-data-saver-setting__switch" aria-hidden="true"></span>
    `;
    button.addEventListener('click', () => {
      enabled = !enabled;
      localStorage.setItem(STORAGE_KEY, enabled ? 'on' : 'off');
      applyPreference();
    });
    return button;
  }

  function attachControls() {
    const menus = document.querySelectorAll('.impacta-account-actions-menu, .user-context-menu, .mobile-more-menu, .mobile-more-menu-panel, [data-mobile-more-menu]');
    menus.forEach((menu) => {
      if (menu.querySelector(`.${BUTTON_CLASS}`)) return;
      const control = createControl();
      const signOut = Array.from(menu.querySelectorAll('button, a')).find((item) =>
        /terminar sess[aã]o|sair|log ?out/i.test(item.textContent || '')
      );
      if (signOut) menu.insertBefore(control, signOut);
      else menu.append(control);
    });

    const settings = document.querySelectorAll('#settingsModal, #settings-modal, #settings-screen, [data-settings-panel], [data-settings-content], .settings-panel, .settings-page');
    settings.forEach((panel) => {
      if (panel.querySelector(`.${BUTTON_CLASS}`)) return;
      const section = document.createElement('section');
      section.className = 'impacta-data-saver-settings-section';
      section.innerHTML = '<h3>Utilização de dados</h3><p>Reduz o carregamento automático de conteúdos multimédia.</p>';
      section.append(createControl());
      panel.append(section);
    });
    syncToggleButtons();
  }

  const mediaObserver = new MutationObserver((records) => {
    records.forEach((record) => {
      if (record.type === 'attributes') prepareMedia(record.target);
      record.addedNodes.forEach((node) => {
        if (node.nodeType === Node.ELEMENT_NODE) prepareMedia(node);
      });
    });
    attachControls();
  });

  function start() {
    attachControls();
    applyPreference();
  mediaObserver.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['src', 'srcset', 'autoplay', 'preload']
  });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
