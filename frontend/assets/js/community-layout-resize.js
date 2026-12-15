(function () {
  'use strict';

  const clean = (value) => (value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  const desktopLayout = window.matchMedia('(min-width: 1024px)');
  let manualCollapsed = null;
  let currentLayout = null;
  let queued = false;

  function findSidebar() {
    const desktopCard = document.querySelector('.desktop-nav-card');
    if (desktopCard) {
      const content = clean(desktopCard.innerText || desktopCard.textContent);
      if (content.includes('inicio') && content.includes('explorar')) return desktopCard;
    }

    const links = Array.from(document.querySelectorAll('a, button, [role="menuitem"]'))
      .filter((node) => ['inicio', 'explorar', 'videos curtos'].includes(clean(node.textContent)));
    const candidates = [];
    links.forEach((link) => {
      for (let node = link; node && node !== document.body; node = node.parentElement) {
        const content = clean(node.innerText || node.textContent);
        const rect = node.getBoundingClientRect();
        if (content.includes('inicio') && content.includes('explorar') && rect.height > 260 && rect.width >= 180 && rect.width <= 620) {
          candidates.push(node);
          break;
        }
      }
    });
    candidates.sort((a, b) => a.getBoundingClientRect().width * a.getBoundingClientRect().height - b.getBoundingClientRect().width * b.getBoundingClientRect().height);
    return candidates[0] || Array.from(document.querySelectorAll('aside, nav, [role="navigation"]'))
      .find((node) => /inicio/.test(clean(node.innerText || node.textContent)) && /explorar/.test(clean(node.innerText || node.textContent))) || null;
  }

  function findMenuToggle() {
    const buttons = Array.from(document.querySelectorAll('button, [role="button"]'));
    const excludedControls = '.sidebar-language-quick, .sidebar-settings-inline, .sidebar-logout-inline, .impacta-account-actions-trigger, .impacta-account-action, .content-manage-menu-button, [aria-haspopup="menu"]';
    const overlaySelector = '[role="dialog"], [aria-modal="true"], [class*="modal" i], [id*="modal" i], [class*="overlay" i], [id*="overlay" i]';
    const usable = (button) => !button.matches(excludedControls) && !button.closest(overlaySelector)
      && button.getBoundingClientRect().width > 0;
    const explicitToggle = buttons.find((button) => usable(button) && button.matches(
      '.impacta-sidebar-close, .impacta-sidebar-open-button, .impacta-reopen-menu-button, .sidebar-toggle, .menu-toggle, .navigation-toggle, .side-nav-toggle, [data-sidebar-toggle], [data-navigation-toggle], [aria-controls*="sidebar" i], [aria-controls*="navigation" i]'
    ));
    if (explicitToggle) return explicitToggle;

    const labeledToggle = buttons.find((button) => {
      if (!usable(button)) return false;
      const label = clean((button.getAttribute('aria-label') || '') + ' ' + (button.getAttribute('title') || ''));
      return /\b(?:open|close|reopen|abrir|fechar|reabrir)\s+(?:the\s+)?(?:menu|sidebar|side navigation|navigation|navegacao|painel)\b/.test(label);
    });
    if (labeledToggle) return labeledToggle;

    return buttons.find((button) => {
      if (!usable(button) || button.matches('.global-page-back')) return false;
      const rect = button.getBoundingClientRect();
      const icon = (button.textContent || '').trim();
      return rect.left >= 0 && rect.left < 125 && rect.top >= 0 && rect.top < 145
        && rect.width >= 34 && rect.width <= 110
        && (Boolean(button.querySelector('svg')) || /^[\u2630\u2261]$/.test(icon));
    }) || null;
  }

  function menuIsCollapsed(sidebar, toggle) {
    if (toggle && toggle.hasAttribute('aria-expanded')) return toggle.getAttribute('aria-expanded') === 'false';
    if (sidebar) {
      const style = getComputedStyle(sidebar);
      const rect = sidebar.getBoundingClientRect();
      return style.display === 'none' || style.visibility === 'hidden' || rect.width < 12 || rect.right < 4;
    }
    const classes = `${document.documentElement.className || ''} ${document.body.className || ''}`;
    if (/sidebar[-_ ]?(closed|collapsed)|menu[-_ ]?(closed|collapsed)/i.test(classes)) return true;
    if (/sidebar[-_ ]?(open|expanded)|menu[-_ ]?(open|expanded)/i.test(classes)) return false;
    return false;
  }

  function findAnchor() {
    // A SPA mantém páginas já visitadas no DOM. Usar títulos globais fazia o
    // layout da página Início ser aplicado também a Vídeos e Mensagens.
    const feed = document.querySelector('.page.active');
    const topics = document.querySelector('.desktop-right-col .desktop-widget-title--trending') ||
      Array.from(document.querySelectorAll('.desktop-right-col h1, .desktop-right-col h2, .desktop-right-col h3, .desktop-right-col strong, .desktop-right-col span'))
        .find((node) => normalizeTitle(node.textContent) === 'topicos em alta');
    return { feed, topics };
  }

  function normalizeTitle(value) { return clean(value); }

  function directBranch(root, descendant) {
    if (!root || !descendant || root === descendant || !root.contains(descendant)) return null;
    let node = descendant;
    while (node.parentElement && node.parentElement !== root) node = node.parentElement;
    return node.parentElement === root ? node : null;
  }

  function findLayout(feed, topics, sidebar) {
    if (!feed) return null;
    const appLayout = document.querySelector('.desktop-layout-wrapper');
    const appShell = appLayout?.querySelector(':scope > .app-shell');
    const rightColumn = appLayout?.querySelector(':scope > .desktop-right-col');
    const leftColumn = appLayout?.querySelector(':scope > .desktop-left-col');
    if (appShell?.contains(feed) && rightColumn && leftColumn) {
      return { node: appLayout, feedColumn: appShell, topicsColumn: rightColumn, sidebarColumn: leftColumn };
    }

    const minWidth = Math.min(window.innerWidth * .55, 900);
    for (let node = feed.parentElement; node && node !== document.body; node = node.parentElement) {
      const feedColumn = directBranch(node, feed);
      const topicsColumn = topics ? directBranch(node, topics) : null;
      const sidebarColumn = sidebar ? directBranch(node, sidebar) : null;
      const rect = node.getBoundingClientRect();
      const distinctTopics = !topics || (topicsColumn && topicsColumn !== feedColumn);
      const distinctSidebar = !sidebarColumn || (sidebarColumn !== feedColumn && sidebarColumn !== topicsColumn);
      if (feedColumn && (topicsColumn || sidebarColumn) && distinctTopics && distinctSidebar && rect.width >= minWidth && node.children.length >= 2)
        return { node, feedColumn, topicsColumn, sidebarColumn };
    }
    return null;
  }

  function resetLayout() {
    document.querySelectorAll('.impacta-feed-layout-expanded, .impacta-community-single-column')
      .forEach((node) => node.classList.remove('impacta-feed-layout-expanded', 'impacta-community-single-column'));
    document.querySelectorAll('.impacta-community-feed-column')
      .forEach((node) => node.classList.remove('impacta-community-feed-column'));
    document.querySelectorAll('.impacta-community-topics-column')
      .forEach((node) => node.classList.remove('impacta-community-topics-column'));
    document.querySelectorAll('.impacta-sidebar-layout-column')
      .forEach((node) => node.classList.remove('impacta-sidebar-layout-column'));
    document.querySelectorAll('.desktop-layout-wrapper, [data-impacta-expanded-left]')
      .forEach((node) => {
        node.style.removeProperty('--impacta-layout-shift');
        node.removeAttribute('data-impacta-expanded-left');
      });
    currentLayout = null;
  }

  function applyLayout(collapsed, sidebar) {
    if (!collapsed) {
      resetLayout();
      return;
    }

    const { feed, topics } = findAnchor();
    const found = findLayout(feed, topics, sidebar);
    if (!found) {
      resetLayout();
      return;
    }

    if (currentLayout && currentLayout.node !== found.node) resetLayout();
    currentLayout = found;
    found.node.classList.add('impacta-feed-layout-expanded');
    found.node.classList.toggle('impacta-community-single-column', !found.topicsColumn);
    found.feedColumn.classList.add('impacta-community-feed-column');
    found.topicsColumn?.classList.add('impacta-community-topics-column');

    const sidebarColumn = found.sidebarColumn;
    if (sidebarColumn && sidebarColumn !== found.feedColumn && sidebarColumn !== found.topicsColumn) {
      sidebarColumn.classList.toggle('impacta-sidebar-layout-column', collapsed);
      found.sidebarColumn = sidebarColumn;
    }

    const rect = found.node.getBoundingClientRect();
    if (!found.node.hasAttribute('data-impacta-expanded-left')) {
      found.node.setAttribute('data-impacta-expanded-left', 'true');
      found.node.style.setProperty('--impacta-layout-shift', `${Math.round(28 - rect.left)}px`);
    }
  }

  function refresh() {
    queued = false;
    if (!desktopLayout.matches) {
      manualCollapsed = null;
      resetLayout();
      document.documentElement.classList.remove('impacta-sidebar-collapsed', 'impacta-force-sidebar-open');
      document.querySelectorAll('.impacta-closed-sidebar').forEach((sidebar) => sidebar.classList.remove('impacta-closed-sidebar'));
      document.querySelectorAll('.impacta-reopen-menu-button').forEach((button) => button.remove());
      document.querySelectorAll('.impacta-sidebar-open-button').forEach((button) => { button.hidden = true; });
      return;
    }
    // As mudanças de classe dos modais também chegam a este observador; mantém a página estável.
    if (document.body?.classList.contains('modal-open')) return;
    const sidebar = findSidebar();
    const toggle = findMenuToggle();
    const collapsed = manualCollapsed === null ? menuIsCollapsed(sidebar, toggle) : manualCollapsed;
    document.documentElement.classList.toggle('impacta-sidebar-collapsed', collapsed);
    if (sidebar) {
      sidebar.classList.add('impacta-sidebar-navigation');
      sidebar.classList.toggle('impacta-closed-sidebar', collapsed);
    }
    syncReopenButton(collapsed);
    applyLayout(collapsed, sidebar);
  }

  function syncReopenButton(collapsed) {
    // sidebar-fill.js já fornece o botão e controla o abrir/fechar do menu.
    // Reutiliza-o para não deixar dois hambúrgueres sobrepostos.
    const sidebarButton = document.querySelector('.impacta-sidebar-open-button');
    let button = document.querySelector('.impacta-reopen-menu-button');
    if (sidebarButton) {
      if (button) button.hidden = true;
      sidebarButton.hidden = !collapsed;
      return;
    }
    if (!button) {
      button = document.createElement('button');
      button.type = 'button';
      button.className = 'impacta-reopen-menu-button';
      button.setAttribute('aria-label', 'Reabrir menu');
      button.title = 'Reabrir menu';
      button.innerHTML = '<span aria-hidden="true">☰</span>';
      button.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        manualCollapsed = false;
        document.documentElement.classList.remove('impacta-sidebar-collapsed');
        document.documentElement.classList.add('impacta-force-sidebar-open');
        const sidebar = findSidebar();
        sidebar?.classList.remove('impacta-closed-sidebar');
        window.setTimeout(() => {
          manualCollapsed = false;
          document.documentElement.classList.remove('impacta-sidebar-collapsed');
          document.documentElement.classList.add('impacta-force-sidebar-open');
          findSidebar()?.classList.remove('impacta-closed-sidebar');
          schedule();
        }, 180);
      });
      document.body.appendChild(button);
    }
    button.hidden = !collapsed;
  }

  function schedule() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(refresh);
  }

  function isMenuControl(button, sidebar) {
    // Fechos e controlos de qualquer modal nunca alteram o estado do menu/página.
    if (button.closest('[role="dialog"], [aria-modal="true"], [class*="modal" i], [id*="modal" i], [class*="overlay" i], [id*="overlay" i], [data-modal]')) return false;
    // O menu da publicação/comentário controla apenas as opções desse item,
    // nunca a barra lateral da página.
    if (button.matches('.content-manage-menu-button, [aria-haspopup="menu"]') ||
        button.closest('.content-manage-actions-anchor, .content-manage-menu, [role="menu"], [role="menuitem"]')) return false;
    if (button.matches('.sidebar-language-quick, .sidebar-settings-inline, .sidebar-logout-inline, .impacta-account-actions-trigger, .impacta-account-action')) return false;

    const controlLabel = clean((button.textContent || '') + ' ' + (button.getAttribute('aria-label') || '') + ' ' + (button.getAttribute('title') || ''));
    if (button.matches('.global-page-back, [data-action="go-back"], [data-action*="language" i], [data-modal*="language" i], [data-action*="idioma" i], [data-modal*="idioma" i], [aria-label*="idioma" i], [aria-label*="language" i]') || /\b(idioma|language|lingua)\b/.test(controlLabel)) return false;

    const label = clean((button.getAttribute('aria-label') || '') + ' ' + (button.getAttribute('title') || '') + ' ' + (button.id || '') + ' ' + (button.className || '') + ' ' + button.textContent);
    if (button.matches('.impacta-sidebar-close, .impacta-sidebar-open-button, .impacta-reopen-menu-button, .sidebar-toggle, .menu-toggle, .navigation-toggle, .side-nav-toggle, [data-sidebar-toggle], [data-navigation-toggle], [aria-controls*="sidebar" i], [aria-controls*="navigation" i]')) return true;
    if (/\b(?:open|close|reopen|abrir|fechar|reabrir)\s+(?:the\s+)?(?:menu|sidebar|side navigation|navigation|navegacao|painel)\b/.test(clean(controlLabel))) return true;
    if (!sidebar) return false;

    const panel = sidebar.getBoundingClientRect();
    const rect = button.getBoundingClientRect();
    const insideSidebar = sidebar.contains(button);
    const icon = (button.textContent || '').trim();
    const closeGlyph = /^[\u00d7\u2715\u2716]$/.test(icon);
    const menuGlyph = /^[\u2630\u2261]$/.test(icon);
    const closeAction = /fechar|close|recolher|minimizar/.test(label) || closeGlyph;
    const closeAtSidebarTopRight = insideSidebar && closeAction && rect.width >= 28 && rect.width <= 76 && rect.right > panel.right - 86 && rect.top < panel.top + 105;
    const hamburgerAtTopLeft = rect.left >= 0 && rect.left < 130 && rect.top >= 0 && rect.top < 145 && rect.width >= 34 && rect.width <= 110 && (Boolean(button.querySelector('svg')) || menuGlyph);
    return closeAtSidebarTopRight || hamburgerAtTopLeft;
  }

  document.addEventListener('click', (event) => {
    if (!desktopLayout.matches) return;
    const button = event.target.closest('button, [role="button"]');
    if (!button || button.classList.contains('impacta-reopen-menu-button') || !isMenuControl(button, findSidebar())) return;

    const sidebar = findSidebar();
    const label = clean((button.getAttribute('aria-label') || '') + ' ' + (button.getAttribute('title') || '') + ' ' + button.textContent);
    const closeGlyph = /^[\u00d7\u2715\u2716]$/.test((button.textContent || '').trim());
    const isClose = button.classList.contains('impacta-sidebar-close') || /fechar menu|close menu|recolher menu|minimizar menu/.test(label) ||
      (sidebar?.contains(button) && (/fechar|close|recolher|minimizar/.test(label) || closeGlyph));
    const before = manualCollapsed === null ? menuIsCollapsed(sidebar, findMenuToggle()) : manualCollapsed;
    window.setTimeout(() => {
      if (button.hasAttribute('aria-expanded')) manualCollapsed = button.getAttribute('aria-expanded') === 'false';
      else manualCollapsed = isClose ? true : !before;
      document.documentElement.classList.toggle('impacta-force-sidebar-open', !manualCollapsed);
      schedule();
    }, 90);
    window.setTimeout(schedule, 380);
  }, true);

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', schedule, { once: true });
  else schedule();
  new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'aria-expanded', 'aria-hidden'] });
  desktopLayout.addEventListener?.('change', schedule);
  window.addEventListener('resize', schedule, { passive: true });
})();
