(function () {
  'use strict';
  const norm = (node) => (node?.textContent || '').replace(/\s+/g, ' ').trim();
  const menuLabels = ['Início', 'Explorar', 'Vídeos curtos', 'Comunidades de estudantes', 'Mensagens'];

  function currentName() {
    const app = window.ImpactaApp || {};
    const dataUser = typeof IMPACTA_DATA !== 'undefined' ? IMPACTA_DATA.currentUser : null;
    const user = dataUser || app.currentUser || app.state?.currentUser || app.user || {};
    return user.name || user.display_name || user.displayName || user.fullName || '';
  }

  function addSettingsShortcut(profile, name) {
    if (!profile) return;
    Array.from(document.querySelectorAll('.sidebar-settings-inline'))
      .filter((existing) => !profile.contains(existing)).forEach((existing) => existing.remove());
    const nameNode = Array.from(profile.querySelectorAll('strong,span,a,div'))
      .find((node) => norm(node) === name);
    if (!nameNode) return;
    let button = profile.querySelector('.sidebar-settings-inline');
    if (!button) {
      button = document.createElement('button');
      button.type = 'button'; button.className = 'sidebar-settings-inline';
      button.title = 'Definições'; button.setAttribute('aria-label', 'Abrir definições');
      button.textContent = '⚙';
    }
    profile.style.position = 'relative';
    const info = Array.from(profile.querySelectorAll('div,section'))
      .filter((node) => norm(node).toLocaleLowerCase('pt').includes(name.toLocaleLowerCase('pt')) && /Impacta/i.test(norm(node)))
      .sort((a, b) => norm(a).length - norm(b).length)[0];
    info?.classList.add('sidebar-profile-name-block');
    const activate = () => {
      const setting = Array.from(document.querySelectorAll('button,a,[role="menuitem"]'))
        .find((node) => /definições|settings/i.test(norm(node)));
      if (setting) { setting.click(); return; }
      const app = window.ImpactaApp || {};
      if (typeof app.openSettings === 'function') { app.openSettings(); return; }
      const menuButton = Array.from(profile.querySelectorAll('button,[aria-label]'))
        .find((node) => /opções|options|menu/i.test(node.getAttribute('aria-label') || '') || norm(node) === '⋮');
      menuButton?.click();
      window.setTimeout(() => {
        Array.from(document.querySelectorAll('button,a,[role="menuitem"]'))
          .find((node) => /definições|settings/i.test(norm(node)))?.click();
      }, 80);
    };
    button.addEventListener('click', (event) => { event.stopPropagation(); activate(); });
    if (button.parentElement !== profile) profile.append(button);
  }

  function addLanguageShortcut(sidebar) {
    const publish = Array.from(sidebar.querySelectorAll('a,button,[role="button"]'))
      .find((node) => /^publicar\b/i.test(norm(node)));
    if (!publish || sidebar.querySelector('.sidebar-language-quick')) return;
    publish.classList.add('sidebar-publish-desktop');
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'sidebar-language-quick';
    button.innerHTML = '<span class="sidebar-language-icon" aria-hidden="true">◎</span><span class="sidebar-language-copy"><strong>Idioma</strong><small>Português (Angola)</small></span><span class="sidebar-language-arrow" aria-hidden="true">⌄</span>';
    button.setAttribute('aria-label', 'Alterar idioma');
    button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      const app = window.ImpactaApp;
      if (typeof app?.openLangModal === 'function') app.openLangModal();
      else window.dispatchEvent(new CustomEvent('impacta:open-language'));
    });
    publish.insertAdjacentElement('afterend', button);
  }

  const layoutStyles = new WeakMap();
  function addDesktopClose(sidebar) {
    if (!sidebar.querySelector('.impacta-sidebar-close')) {
      if (!sidebar.id) sidebar.id = 'impacta-desktop-navigation';
    const close = document.createElement('button');
    close.classList.add('desktop-menu-btn');
    if (!document.getElementById('impacta-sidebar-menu-layout-fix')) {
      const style = document.createElement('style');
      style.id = 'impacta-sidebar-menu-layout-fix';
      style.textContent = `
        @media (min-width: 1024px) {
        .desktop-nav-card .desktop-menu-list .impacta-sidebar-close {
          display: flex !important;
          position: static !important;
          flex: 0 0 auto !important;
          align-items: center !important;
          justify-content: flex-start !important;
          gap: 14px !important;
          width: 100% !important;
          min-height: 48px !important;
          margin: 0 !important;
          padding: 12px 16px !important;
          border: 0 !important;
          border-radius: 12px !important;
          background: transparent !important;
          box-shadow: none !important;
          text-align: left !important;
          font: inherit;
        }
        .desktop-nav-card .desktop-menu-list .impacta-sidebar-close:hover {
          background: #f1edff !important;
        }
        .desktop-nav-card .desktop-menu-list .impacta-sidebar-close .nav-icon,
        .desktop-nav-card .desktop-menu-list .impacta-sidebar-close__icon,
        .desktop-nav-card .desktop-menu-list .impacta-menu-toggle__icon {
          display: inline-flex;
          flex: 0 0 28px;
          width: 28px;
          align-items: center;
          justify-content: center;
        }
        .desktop-nav-card:has(.impacta-account-actions-menu:not([hidden])) .impacta-sidebar-close,
        .desktop-nav-card:has(.user-context-menu.open) .impacta-sidebar-close {
          visibility: hidden !important;
          pointer-events: none !important;
        }
        }
      `;
      document.head.append(style);
    }
      close.type = 'button'; close.className = 'desktop-menu-btn impacta-sidebar-close';
      close.setAttribute('aria-label', 'Recolher menu');
      close.title = 'Recolher menu';
      close.setAttribute('aria-expanded', 'true');
      close.setAttribute('aria-controls', sidebar.id);
    close.classList.add('impacta-menu-toggle-button');
      close.innerHTML = '<span class="nav-icon impacta-sidebar-close__icon" aria-hidden="true">&laquo;</span><span>Recolher menu</span>';
      const menuList = sidebar.querySelector('.desktop-menu-list');
    if (menuList) menuList.append(close);
      else sidebar.append(close);
      close.addEventListener('click', () => {
        const layout = sidebar.parentElement;
        if (layout && !layoutStyles.has(layout)) {
          layoutStyles.set(layout, { columns: layout.style.gridTemplateColumns, gap: layout.style.columnGap });
        }
        if (layout && getComputedStyle(layout).display === 'grid') {
          const columns = getComputedStyle(layout).gridTemplateColumns.split(/\s+/);
          if (columns.length > 1) { columns[0] = '0px'; layout.style.gridTemplateColumns = columns.join(' '); }
        }
        sidebar.classList.add('impacta-sidebar-closed');
        close.setAttribute('aria-expanded', 'false');
        document.documentElement.classList.add('impacta-sidebar-collapsed');
        document.documentElement.classList.remove('impacta-force-sidebar-open');
        let open = document.querySelector('.impacta-sidebar-open-button');
        if (!open) {
          open = document.createElement('button'); open.type = 'button'; open.className = 'impacta-sidebar-open-button';
          open.setAttribute('aria-controls', sidebar.id);
          open.classList.add('impacta-menu-toggle-button');
          open.setAttribute('aria-label', 'Mostrar menu');
          open.title = 'Mostrar menu';
          open.innerHTML = '<span class="impacta-menu-toggle__icon" aria-hidden="true">&raquo;</span><span>Mostrar menu</span>';
          document.body.append(open);
        }
        open.setAttribute('aria-expanded', 'false');
        open.hidden = false;
        open.onclick = () => {
          sidebar.classList.remove('impacta-sidebar-closed');
          close.setAttribute('aria-expanded', 'true');
          open.setAttribute('aria-expanded', 'true');
          document.documentElement.classList.remove('impacta-sidebar-collapsed');
          document.documentElement.classList.add('impacta-force-sidebar-open');
          if (layout && layoutStyles.has(layout)) {
            const saved = layoutStyles.get(layout);
            layout.style.gridTemplateColumns = saved.columns;
            layout.style.columnGap = saved.gap;
          }
          open.hidden = true;
        };
      });
    }
  }

  function applySidebarHeight() {
    const name = currentName();
    if (!name) return;
    const seed = Array.from(document.querySelectorAll('a,button,[role="button"]'))
      .find((node) => /^início$/i.test(norm(node)))
      || Array.from(document.querySelectorAll('a,button,[role="button"]'))
        .find((node) => /^publicar\b/i.test(norm(node)));
    if (!seed) return;

    let sidebar = seed.closest('.desktop-nav-card');
    for (let depth = 0; sidebar && depth < 1; depth += 1, sidebar = sidebar.parentElement) {
      const content = norm(sidebar);
      if (menuLabels.every((label) => content.toLocaleLowerCase('pt').includes(label.toLocaleLowerCase('pt'))) && content.toLocaleLowerCase('pt').includes(name.toLocaleLowerCase('pt'))) {
        sidebar.classList.add('impacta-sidebar-fill');
    const profile = sidebar.querySelector('.desktop-user-pill');
    if (!profile || !norm(profile).toLocaleLowerCase('pt').includes(name.toLocaleLowerCase('pt'))) return;
    profile.classList.add('impacta-sidebar-profile');
    addSettingsShortcut(profile, name);
        addLanguageShortcut(sidebar);
        addDesktopClose(sidebar);
        return;
      }
    }
  }

  applySidebarHeight();
  new MutationObserver(applySidebarHeight).observe(document.documentElement, { childList: true, subtree: true });
})();
