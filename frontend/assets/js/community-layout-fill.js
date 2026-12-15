(function () {
  'use strict';
  // A lógica foi substituída por community-layout-resize.js. Este ficheiro
  // fica sem ações para evitar que controladores antigos estreitem o feed.
  return;

  const clean = (value) => (value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  let manuallyCollapsed = null;
  let queued = false;

  function findSidebar() {
    const entries = Array.from(document.querySelectorAll('a, button, [role="menuitem"]'))
      .filter((node) => ['inicio', 'explorar', 'videos curtos'].includes(clean(node.textContent)));
    for (const entry of entries) {
      let node = entry;
      while (node && node !== document.body) {
        const text = clean(node.innerText || node.textContent);
        const rect = node.getBoundingClientRect();
        if (rect.width >= 170 && rect.height >= 260 && text.includes('inicio') && text.includes('explorar')) return node;
        node = node.parentElement;
      }
    }
    return Array.from(document.querySelectorAll('aside, nav, [role="navigation"]'))
      .find((node) => /inicio/.test(clean(node.innerText || node.textContent)) && /explorar/.test(clean(node.innerText || node.textContent))) || null;
  }

  function findMenuToggle() {
    const buttons = Array.from(document.querySelectorAll('button, [role="button"]'));
    const labeled = buttons.find((node) => {
      const label = clean((node.getAttribute('aria-label') || '') + ' ' + (node.getAttribute('title') || '') + ' ' + (node.textContent || ''));
      return /menu|navegacao|painel|sidebar/.test(label) || /☰|≡/.test(node.textContent || '');
    });
    if (labeled) return labeled;
    const expanded = buttons.find((node) => {
      if (!node.hasAttribute('aria-expanded')) return false;
      const rect = node.getBoundingClientRect();
      const identity = `${node.id || ''} ${node.className || ''}`;
      return /menu|nav|sidebar|panel/i.test(identity) || (rect.left >= 0 && rect.left < 140 && rect.top >= 0 && rect.top < 150);
    });
    if (expanded) return expanded;
    return buttons.find((node) => {
      const rect = node.getBoundingClientRect();
      return rect.left >= 0 && rect.left < 120 && rect.top >= 0 && rect.top < 140 && rect.width >= 38 && rect.width <= 110 && !!node.querySelector('svg');
    }) || null;
  }

  function findAnchor(pattern) {
    return Array.from(document.querySelectorAll('h1, h2, h3, input, textarea, [contenteditable="true"], p, span, button, div'))
      .find((node) => {
        if (node.matches('input, textarea')) return pattern.test(clean(node.getAttribute('placeholder')));
        return pattern.test(clean(node.textContent)) && node.children.length < 4;
      }) || null;
  }

  function commonLayout(first, second) {
    if (!first || !second) return null;
    let node = first;
    while (node && node !== document.body) {
      if (node.contains(second)) {
        const rect = node.getBoundingClientRect();
        const display = getComputedStyle(node).display;
        if (rect.width >= Math.min(window.innerWidth * .68, 760) && (display === 'grid' || display === 'flex') && node.children.length >= 2) return node;
      }
      node = node.parentElement;
    }
    return null;
  }

  function sidebarIsClosed(sidebar, toggle) {
    if (toggle && toggle.hasAttribute('aria-expanded')) return toggle.getAttribute('aria-expanded') === 'false';
    if (sidebar) {
      const style = getComputedStyle(sidebar);
      const rect = sidebar.getBoundingClientRect();
      return style.display === 'none' || style.visibility === 'hidden' || rect.width < 40 || rect.right < 8;
    }
    const classes = `${document.body.className || ''} ${document.documentElement.className || ''}`;
    if (/sidebar[-_ ]?(closed|collapsed)|menu[-_ ]?(closed|collapsed)/i.test(classes)) return true;
    if (/sidebar[-_ ]?(open|expanded)|menu[-_ ]?(open|expanded)/i.test(classes)) return false;
    return manuallyCollapsed;
  }

  function columnContaining(layout, target, composer, topics) {
    if (!layout || !target) return null;
    return Array.from(layout.children).find((child) =>
      (child === target || child.contains(target)) &&
      !child.contains(composer) && !child.contains(topics)
    ) || null;
  }

  function isCloseAction(toggle, sidebar) {
    const label = clean((toggle.getAttribute('aria-label') || '') + ' ' + (toggle.getAttribute('title') || '') + ' ' + toggle.textContent);
    if (/fechar|close|recolher|minimizar/.test(label) || /[×✕✖]/.test(toggle.textContent || '')) return true;
    if (!sidebar) return false;
    const panel = sidebar.getBoundingClientRect();
    const button = toggle.getBoundingClientRect();
    return button.width > 0 && button.right > panel.right - 90 && button.top < panel.top + 100;
  }

  function refresh() {
    queued = false;
    const sidebar = findSidebar();
    const toggle = findMenuToggle();
    const collapsed = manuallyCollapsed === null ? sidebarIsClosed(sidebar, toggle) : manuallyCollapsed;
    if (collapsed === null) return;

    document.documentElement.classList.toggle('impacta-sidebar-collapsed', collapsed);
    const topicHeading = findAnchor(/^topicos em alta$/);
    const composer = findAnchor(/escreve uma publicacao para a comunidade/);
    const layout = commonLayout(composer, topicHeading);
    if (layout) {
      layout.classList.toggle('impacta-feed-layout-expanded', collapsed);
      const sidebarColumn = columnContaining(layout, sidebar, composer, topicHeading);
      if (sidebarColumn) sidebarColumn.classList.toggle('impacta-sidebar-layout-column', collapsed);
    }
    if (sidebar) {
      sidebar.classList.add('impacta-sidebar-navigation');
      sidebar.classList.toggle('impacta-closed-sidebar', collapsed);
    }
  }

  function schedule() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(refresh);
  }

  document.addEventListener('click', (event) => {
    const toggle = event.target.closest('button, [role="button"]');
    if (!toggle) return;
    const label = clean((toggle.getAttribute('aria-label') || '') + ' ' + (toggle.getAttribute('title') || '') + ' ' + toggle.textContent);
    const sidebar = findSidebar();
    if (!/menu|navegacao|painel|sidebar|fechar|close|recolher|minimizar/.test(label) && !/[☰≡×✕✖]/.test(toggle.textContent || '') && !toggle.hasAttribute('aria-expanded') && toggle !== findMenuToggle() && !isCloseAction(toggle, sidebar)) return;
    const closing = isCloseAction(toggle, sidebar);
    const before = manuallyCollapsed ?? sidebarIsClosed(sidebar, findMenuToggle());
    window.setTimeout(() => {
      if (toggle.hasAttribute('aria-expanded')) manuallyCollapsed = toggle.getAttribute('aria-expanded') === 'false';
      else if (closing) manuallyCollapsed = true;
      else manuallyCollapsed = before === null ? true : !before;
      document.documentElement.classList.toggle('impacta-sidebar-collapsed', manuallyCollapsed);
      schedule();
    }, 80);
    window.setTimeout(schedule, 360);
  }, true);

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', schedule, { once: true });
  else schedule();
  new MutationObserver(schedule).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'style', 'aria-expanded', 'aria-hidden'] });
  window.addEventListener('resize', schedule, { passive: true });
})();
