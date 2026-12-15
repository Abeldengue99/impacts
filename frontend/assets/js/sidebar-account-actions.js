(function () {
  'use strict';

  const normalize = (value) => (value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  const wired = new WeakSet();

  function textOf(node) { return normalize((node.getAttribute('aria-label') || '') + ' ' + (node.getAttribute('title') || '') + ' ' + (node.textContent || '')); }

  function findProfileScope() {
    const candidates = Array.from(document.querySelectorAll('div, section, aside, li'))
      .filter((node) => {
        const text = normalize(node.innerText || node.textContent);
        const rect = node.getBoundingClientRect();
        return text.includes('impacta') && node.querySelectorAll('button, [role="button"]').length >= 2 &&
          rect.width >= 250 && rect.width <= 620 && rect.height >= 58 && rect.height <= 190;
      });
    return candidates.sort((a, b) => (a.getBoundingClientRect().width * a.getBoundingClientRect().height) - (b.getBoundingClientRect().width * b.getBoundingClientRect().height))[0] || null;
  }

  function findDots(scope) {
    const buttons = Array.from((scope || document).querySelectorAll('button, [role="button"]'));
    const explicit = buttons.find((button) => /account menu|menu da conta|opcoes da conta/.test(textOf(button)) || /[⋮⋯]/.test(button.textContent || ''));
    if (explicit) return explicit;
    if (!scope) return null;
    const rect = scope.getBoundingClientRect();
    return Array.from(scope.querySelectorAll('button, [role="button"]'))
      .filter((button) => {
        const buttonRect = button.getBoundingClientRect();
        const label = textOf(button);
        return buttonRect.width > 0 && buttonRect.right > rect.right - 70 &&
          !/defin|idioma|language/.test(label);
      })
      .sort((a, b) => b.getBoundingClientRect().right - a.getBoundingClientRect().right)[0] || null;
  }

  function actionTarget(kind, menu) {
    const nodes = Array.from(document.querySelectorAll('button, a, [role="button"]'))
      .filter((node) => !menu.contains(node));
    if (kind === 'settings') {
      return nodes.find((node) => /^definicoes$/.test(normalize(node.textContent)) || /definicoes|settings/.test(textOf(node))) ||
        nodes.find((node) => /gear|settings|defin/.test(`${node.className || ''} ${node.id || ''}`)) || null;
    }
    if (kind === 'language') {
      return nodes.find((node) => /idioma|language/.test(textOf(node)) && /portugues|english|francais/.test(normalize(node.textContent))) ||
        nodes.find((node) => /^idioma$/.test(normalize(node.textContent))) || null;
    }
    if (kind === 'switch') {
      return nodes.find((node) => /trocar de conta|switch account/.test(textOf(node))) || null;
    }
    return nodes.find((node) => /terminar sessao|sair da conta|log out|sign out/.test(textOf(node))) || null;
  }

  function dispatchAction(kind, menu) {
    menu.hidden = true;
    menu.parentElement?.querySelector('.impacta-account-actions-trigger')?.setAttribute('aria-expanded', 'false');
    if (kind === 'language') {
      const app = window.ImpactaApp;
      if (typeof app?.openLangModal === 'function') app.openLangModal();
      else window.dispatchEvent(new CustomEvent('impacta:open-language', { detail: { source: 'sidebar-account-menu' } }));
      return;
    }
    const target = actionTarget(kind, menu);
    if (target) {
      target.click();
      return;
    }
    const eventName = { settings: 'impacta:open-settings', language: 'impacta:open-language', switch: 'impacta:switch-account', logout: 'impacta:logout' }[kind];
    window.dispatchEvent(new CustomEvent(eventName, { detail: { source: 'sidebar-account-menu' } }));
  }

  function makeMenu(scope, dots) {
    let menu = scope.querySelector('.impacta-account-actions-menu');
    if (menu) return menu;
    menu = document.createElement('div');
    menu.className = 'impacta-account-actions-menu';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', 'Opções da conta');
    menu.hidden = true;

    const items = [
      { key: 'language', icon: '\u25ce', label: 'Idioma' },
      { key: 'logout', icon: '↪', label: 'Terminar sessão', danger: true }
    ];
    items.forEach((item) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `impacta-account-action${item.danger ? ' is-danger' : ''}`;
      button.setAttribute('role', 'menuitem');
      button.dataset.action = item.key;
      const icon = document.createElement('span');
      icon.className = 'impacta-account-action-icon';
      icon.setAttribute('aria-hidden', 'true');
      icon.textContent = item.icon;
      const text = document.createElement('span');
      text.textContent = item.label;
      button.append(icon, text);
      button.addEventListener('click', () => dispatchAction(item.key, menu));
      menu.appendChild(button);
    });
    scope.appendChild(menu);
    dots.setAttribute('aria-haspopup', 'menu');
    dots.setAttribute('aria-expanded', 'false');
    dots.setAttribute('aria-label', 'Abrir opções da conta');
    dots.classList.add('impacta-account-actions-trigger');
    dots.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      menu.hidden = !menu.hidden;
      dots.setAttribute('aria-expanded', String(!menu.hidden));
      if (!menu.hidden) menu.querySelector('[role="menuitem"]')?.focus();
    }, true);
    dots.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        menu.hidden = false;
        dots.setAttribute('aria-expanded', 'true');
        menu.querySelector('[role="menuitem"]')?.focus();
      }
    });
    document.addEventListener('click', (event) => {
      if (!scope.contains(event.target)) {
        menu.hidden = true;
        dots.setAttribute('aria-expanded', 'false');
      }
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !menu.hidden) {
        menu.hidden = true;
        dots.setAttribute('aria-expanded', 'false');
        dots.focus();
      }
    });
    return menu;
  }

  function enhance() {
    const scope = findProfileScope();
    const dots = findDots(scope);
    if (!scope || !dots || wired.has(dots)) return;
    if (scope.querySelector('.user-context-menu')) return;
    wired.add(dots);
    scope.classList.add('impacta-account-actions-scope');
    scope.style.position = 'relative';
    makeMenu(scope, dots);
  }

  let queued = false;
  function schedule() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; enhance(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', schedule, { once: true });
  else schedule();
  new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true });
})();
