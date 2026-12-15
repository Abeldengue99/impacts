(function () {
  'use strict';

  const STORAGE_KEY = 'impacta-theme';
  const root = document.documentElement;
  let toastTimer = 0;
  let lastToast = null;

  function isDark() {
    return root.dataset.theme === 'dark';
  }

  function language() {
    const value = window.I18n?.currentLang || root.lang || 'pt-AO';
    if (String(value).toLowerCase().startsWith('en')) return 'en';
    if (String(value).toLowerCase().startsWith('fr')) return 'fr';
    return 'pt';
  }

  function words(lang = language()) {
    return {
      pt: { dark: 'Modo escuro', light: 'Modo claro', darkOn: 'Modo escuro ativado', lightOn: 'Modo claro ativado' },
      en: { dark: 'Dark mode', light: 'Light mode', darkOn: 'Dark mode enabled', lightOn: 'Light mode enabled' },
      fr: { dark: 'Mode sombre', light: 'Mode clair', darkOn: 'Mode sombre activé', lightOn: 'Mode clair activé' }
    }[lang];
  }

  function iconMarkup(dark) {
    return dark
      ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.2 15.6A8.3 8.3 0 0 1 8.4 3.8 8.6 8.6 0 1 0 20.2 15.6Z"/><path d="M16.5 3.5v3M15 5h3M20 8v2M19 9h2"/></svg>'
      : '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/></svg>';
  }

  function updateControl(button) {
    const dark = isDark();
    const text = dark ? words().light : words().dark;
    let icon = button.querySelector('.impacta-theme-toggle-icon');
    let label = button.querySelector('.impacta-theme-toggle-label');
    if (!icon || !label) {
      button.replaceChildren();
      icon = document.createElement('span');
      icon.className = 'impacta-theme-toggle-icon';
      icon.setAttribute('aria-hidden', 'true');
      label = document.createElement('span');
      label.className = 'impacta-theme-toggle-label';
      button.append(icon, label);
    }
    const signature = `${dark}:${language()}:${text}`;
    if (button.dataset.themeSignature === signature) return;
    button.dataset.themeSignature = signature;
    icon.innerHTML = iconMarkup(dark);
    label.textContent = text;
    button.setAttribute('aria-label', text);
    button.setAttribute('aria-pressed', String(dark));
    button.title = text;
  }

  function ensureMobileControl() {
    document.querySelectorAll('.mobile-more__panel').forEach((panel) => {
      let button = panel.querySelector('[data-impacta-theme-toggle]');
      if (!button) {
        button = document.createElement('button');
        button.type = 'button';
        button.className = 'mobile-more__item impacta-theme-mobile-item';
        button.setAttribute('role', 'menuitem');
        button.dataset.mobileMoreProxy = 'theme';
        button.dataset.impactaThemeToggle = '';
        panel.appendChild(button);
      }
      updateControl(button);
    });
  }

  function syncControls() {
    document.querySelectorAll('[data-impacta-theme-toggle]').forEach(updateControl);
    ensureMobileControl();
  }

  function closeMenus() {
    document.querySelectorAll('.user-context-menu.open').forEach((menu) => menu.classList.remove('open'));
    document.querySelectorAll('.impacta-account-actions-menu:not([hidden])').forEach((menu) => {
      menu.hidden = true;
      menu.parentElement?.querySelector('.impacta-account-actions-trigger')?.setAttribute('aria-expanded', 'false');
    });
    document.querySelectorAll('.mobile-more__panel:not([hidden])').forEach((panel) => {
      panel.hidden = true;
      const owner = panel.dataset.mobileMoreOwner;
      const wrapper = owner ? document.getElementById(owner) : panel.closest('.mobile-more');
      wrapper?.querySelector('.mobile-more__trigger')?.setAttribute('aria-expanded', 'false');
      if (wrapper && panel.parentElement !== wrapper) wrapper.appendChild(panel);
    });
    document.querySelector('.mobile-more__backdrop')?.setAttribute('hidden', '');
    document.body.classList.remove('mobile-more-open');
  }

  function showToast(dark) {
    let toast = document.getElementById('impacta-theme-toast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'impacta-theme-toast';
      toast.className = 'impacta-theme-toast';
      toast.setAttribute('role', 'status');
      toast.setAttribute('aria-live', 'polite');
      toast.innerHTML = '<span class="impacta-theme-toast__icon" aria-hidden="true"></span><span class="impacta-theme-toast__text"></span>';
      document.body.appendChild(toast);
    }
    const text = dark ? words().darkOn : words().lightOn;
    const signature = `${dark}:${language()}:${text}`;
    if (lastToast !== signature) {
      toast.querySelector('.impacta-theme-toast__icon').textContent = dark ? '🌙' : '☀️';
      toast.querySelector('.impacta-theme-toast__text').textContent = text;
      lastToast = signature;
    }
    toast.classList.add('is-visible');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove('is-visible'), 2600);
  }

  function setTheme(dark, announce = false, persist = true) {
    root.dataset.theme = dark ? 'dark' : 'light';
    if (persist) {
      try { window.localStorage.setItem(STORAGE_KEY, dark ? 'dark' : 'light'); } catch (_) { /* A preferência continua ativa nesta página. */ }
    }
    const themeColor = document.querySelector('meta[name="theme-color"]');
    if (themeColor) themeColor.content = dark ? '#11131b' : '#5B4BDB';
    syncControls();
    window.dispatchEvent(new CustomEvent('impacta:theme-change', { detail: { theme: dark ? 'dark' : 'light' } }));
    if (announce) showToast(dark);
  }

  document.addEventListener('click', (event) => {
    const button = event.target.closest?.('[data-impacta-theme-toggle]');
    if (!button) return;
    event.preventDefault();
    event.stopPropagation();
    closeMenus();
    setTheme(!isDark(), true);
  });

  window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEY) setTheme(event.newValue === 'dark', false, false);
  });

  const observer = new MutationObserver((mutations) => {
    if (mutations.some((mutation) => mutation.type === 'childList')) ensureMobileControl();
    if (mutations.some((mutation) => mutation.type === 'attributes' && mutation.attributeName === 'lang')) syncControls();
  });
  if (document.documentElement) observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['lang']
  });

  setTheme(isDark(), false, false);
})();
