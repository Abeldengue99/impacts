(function () {
  'use strict';

  const normalize = (value) => (value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

  function findCarousel(root) {
    return Array.from(root.querySelectorAll('section, article, div'))
      .filter((node) => {
        const text = normalize(node.textContent);
        return text.includes('explora por aqui') && text.includes('descobre publicacoes') && node.querySelectorAll('button').length >= 3;
      })
      .sort((a, b) => a.textContent.trim().length - b.textContent.trim().length)[0] || null;
  }

  function findResultsTitle(root) {
    return Array.from(root.querySelectorAll('h1, h2, h3, p, span, div'))
      .filter((node) => normalize(node.textContent) === 'resultados' && !node.closest('.explore-discovery-carousel, .explore-carousel'))
      .sort((a, b) => a.children.length - b.children.length)[0] || null;
  }

  function findTabRoot(root) {
    const expected = ['tudo', 'publicacoes', 'pessoas', 'comunidades'];
    const tabs = Array.from(root.querySelectorAll('button, [role="tab"], a'))
      .filter((node) => expected.includes(normalize(node.textContent)));
    if (tabs.length < 3) return null;
    let ancestor = tabs[0];
    while (ancestor && root.contains(ancestor)) {
      if (tabs.every((tab) => ancestor.contains(tab))) return ancestor;
      ancestor = ancestor.parentElement;
    }
    return null;
  }

  function updateLayout() {
    const page = document.querySelector('#page-search.active');
    const shell = page?.closest('.app-shell');
    document.querySelectorAll('.app-shell.impacta-search-page-shell').forEach((node) => {
      if (node !== shell) node.classList.remove('impacta-search-page-shell', 'impacta-search-results-panel', 'impacta-search-results-tabs');
    });
    if (!page || !shell) {
      document.querySelectorAll('.app-shell.impacta-search-page-shell').forEach((node) => node.classList.remove('impacta-search-page-shell'));
      return;
    }

    shell.classList.add('impacta-search-page-shell');
    shell.classList.remove('impacta-search-results-panel', 'impacta-search-results-tabs');
    page.querySelector('.page-content')?.classList.add('impacta-search-results-panel');

    const carousel = findCarousel(page) || shell.querySelector('.impacta-search-discovery-carousel');
    const title = findResultsTitle(page);
    const tabs = findTabRoot(page);
    if (title) title.classList.add('impacta-search-results-title');
    if (tabs) tabs.classList.add('impacta-search-results-tabs');
    if (!carousel) return;

    document.querySelectorAll('.impacta-search-discovery-carousel').forEach((node) => {
      if (node !== carousel) node.remove();
    });
    carousel.classList.add('impacta-search-discovery-carousel');
    if (shell.firstElementChild !== carousel) shell.insertBefore(carousel, shell.firstElementChild);
  }

  let scheduled = false;
  function schedule() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      updateLayout();
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', schedule, { once: true });
  else schedule();
  new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
})();
