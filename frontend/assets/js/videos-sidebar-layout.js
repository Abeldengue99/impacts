(() => {
  const normalize = (text) => (text || '').replace(/\s+/g, ' ').trim().toLocaleLowerCase('pt');
  function dedupeReopenButtons() {
    const reopen = document.querySelector('.impacta-reopen-menu-button');
    if (!reopen) return;
    const collapsed = document.documentElement.classList.contains('impacta-sidebar-collapsed');
    const candidates = [...document.querySelectorAll('button, [role="button"]')].filter((element) => {
      if (element === reopen || !element.getClientRects().length) return false;
      const rect = element.getBoundingClientRect();
      return rect.left >= 0 && rect.left < 170 && rect.top >= 0 && rect.top < 180 &&
        rect.width >= 42 && rect.width <= 130 && rect.height >= 42 && rect.height <= 130;
    });
    candidates.forEach((element) => element.classList.toggle('impacta-reopen-menu-duplicate', collapsed));
  }
  const hasLabels = (element) => {
    const text = normalize(element.textContent);
    return text.includes('início') && text.includes('vídeos curtos') && text.includes('mensagens');
  };

  function findSidebar() {
    const semantic = [...document.querySelectorAll('aside, nav, [role="navigation"]')]
      .filter((element) => element.getClientRects().length && hasLabels(element));
    let candidates = semantic;
    if (!candidates.length) {
      const videoLink = [...document.querySelectorAll('a, button, [role="link"]')]
        .find((element) => normalize(element.textContent) === 'vídeos curtos');
      let node = videoLink;
      while (node && node !== document.body) {
        if (hasLabels(node)) candidates.push(node);
        node = node.parentElement;
      }
    }
    if (!candidates.length) return [];
    const ordered = candidates.sort((a, b) => {
      const areaA = a.getBoundingClientRect().width * a.getBoundingClientRect().height;
      const areaB = b.getBoundingClientRect().width * b.getBoundingClientRect().height;
      return areaA - areaB;
    });
    return semantic.length ? ordered : ordered.slice(0, 1);
  }

  function findDrawerShell(sidebar) {
    const closeButton = [...document.querySelectorAll('button, [role="button"]')].find((button) => {
      if (!button.getClientRects().length) return false;
      const rect = button.getBoundingClientRect();
      const label = normalize(`${button.getAttribute('aria-label') || ''} ${button.title || ''} ${button.textContent || ''}`);
      const closeLabel = /fechar|close|×|✕|✖/.test(label);
      const topRightIcon = rect.top < 190 && rect.left > window.innerWidth * 0.68 &&
        rect.width >= 32 && rect.width <= 88 && rect.height >= 32 && rect.height <= 88 && button.querySelector('svg');
      return closeLabel || topRightIcon;
    });
    if (!closeButton) return null;

    for (let node = closeButton.parentElement; node && node !== document.body; node = node.parentElement) {
      if (!node.contains(sidebar)) continue;
      const rect = node.getBoundingClientRect();
      if (rect.width < Math.min(650, window.innerWidth * 0.48)) continue;
      if (!normalize(node.textContent).includes('abel dengue')) continue;
      return node;
    }
    return null;
  }

  function markSidebarShell(sidebar) {
    const required = ['início', 'vídeos curtos', 'mensagens'];
    for (let node = sidebar; node && node !== document.body; node = node.parentElement) {
      const rect = node.getBoundingClientRect();
      const text = normalize(node.innerText || node.textContent);
      const includesNavigation = required.every((label) => text.includes(label));
      const includesBrandOrProfile = text.includes('impacta');
      if (includesNavigation && includesBrandOrProfile && rect.width >= 380 && rect.width <= 900) {
        node.classList.add('impacta-sidebar-shell');
        return node;
      }
    }
    return null;
  }

  function apply() {
    dedupeReopenButtons();
    const sidebars = findSidebar();
    if (!sidebars.length) {
      document.documentElement.classList.remove('impacta-videos-view');
      document.querySelectorAll('.impacta-video-sidebar-drawer').forEach((element) => element.classList.remove('impacta-video-sidebar-drawer'));
      document.querySelectorAll('.impacta-sidebar-shell').forEach((element) => element.classList.remove('impacta-sidebar-shell'));
      return;
    }
    sidebars.forEach((sidebar) => {
      sidebar.classList.add('impacta-sidebar-navigation');
      const sidebarShell = sidebar.closest('aside');
      if (sidebarShell) sidebarShell.classList.add('impacta-sidebar-navigation');
    });
    const sidebar = sidebars[0];
    const videoActive = [...sidebar.querySelectorAll('a, button, [role="link"]')].some((item) =>
      normalize(item.textContent) === 'vídeos curtos' &&
      (item.getAttribute('aria-current') === 'page' || item.getAttribute('aria-selected') === 'true' ||
        /active|selected|current/i.test(item.className || ''))
    );
    document.documentElement.classList.toggle('impacta-videos-view', videoActive);
    document.querySelectorAll('.impacta-video-sidebar-drawer').forEach((element) => element.classList.remove('impacta-video-sidebar-drawer'));
    document.querySelectorAll('.impacta-sidebar-shell').forEach((element) => element.classList.remove('impacta-sidebar-shell'));
  }

  let queued = false;
  function schedule() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; apply(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', schedule, { once: true });
  else schedule();
  new MutationObserver(schedule).observe(document.documentElement, {
    childList: true, subtree: true, attributes: true,
    attributeFilter: ['class', 'style', 'hidden', 'aria-current', 'aria-selected']
  });
})();
