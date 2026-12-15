(function () {
  'use strict';

  const normalize = (value) => (value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  const topicPattern = /^#[\p{L}\p{N}_-]{2,}$/u;
  const wiredRows = new WeakSet();
  const wiredButtons = new WeakSet();

  function topicLabels(root) {
    return Array.from(root.querySelectorAll('a, button, span, strong, b, div'))
      .filter((node) => topicPattern.test((node.textContent || '').trim()) && node.children.length < 2);
  }

  function findTopicsHeading() {
    return Array.from(document.querySelectorAll('.desktop-right-col .desktop-widget-card--trending .desktop-widget-title--trending span, .desktop-right-col .desktop-widget-card--trending h1, .desktop-right-col .desktop-widget-card--trending h2, .desktop-right-col .desktop-widget-card--trending h3, .desktop-right-col .desktop-widget-card--trending strong, .desktop-right-col .desktop-widget-card--trending div, .desktop-right-col .desktop-widget-card--trending span'))
      .find((node) => normalize(node.textContent) === 'topicos em alta') || null;
  }

  function getContext() {
    const heading = findTopicsHeading();
    if (!heading) return null;
    const panel = heading.closest('.desktop-widget-card--trending');
    if (!panel) return null;
    const labels = topicLabels(panel).filter((node) => !node.closest('.post-card, .reel-item, [data-post-id]'));
    if (!labels.length) return null;
    let list = labels[0].parentElement || panel;
    while (list && list !== panel && topicLabels(list).length < labels.length) list = list.parentElement;
    if (!list || !panel.contains(list)) list = panel;
    let scrollArea = null;
    for (let node = labels[0].parentElement; node && panel.contains(node); node = node.parentElement) {
      const style = getComputedStyle(node);
      if (node.scrollHeight > node.clientHeight + 8 || /auto|scroll/.test(style.overflowY)) {
        scrollArea = node;
        break;
      }
      if (node === panel) break;
    }
    return { heading, panel, labels, list, scrollArea };
  }

  function extractTag(label) { return (label.textContent || '').trim(); }

  function findRow(label, panel) {
    let node = label;
    let best = label.parentElement || label;
    for (let depth = 0; node && node !== panel && depth < 6; depth += 1, node = node.parentElement) {
      const text = normalize(node.textContent);
      const rect = node.getBoundingClientRect();
      if (text.includes('publica') && rect.height >= 40 && rect.height <= 180 && rect.width >= 180) {
        best = node;
        if (findArrow(node)) return node;
      }
    }
    return best;
  }

  function showTopic(tag) {
    const app = window.ImpactaApp;
    const searchModule = window.SearchModule;
    if (app?._navigate && searchModule) {
      searchModule.query = `#${String(tag || '').replace(/^#+/, '')}`;
      searchModule.type = 'post';
      searchModule.showAllTopics = false;
      app._navigate('search', { force: true });
      return;
    }

    const normalizedTag = normalize(tag);
    const posts = Array.from(document.querySelectorAll('article, [data-post-id], .post-card, .publication-card, .community-post'))
      .filter((node) => !node.closest('.impacta-trending-topics-panel') && normalize(node.textContent).includes(normalizedTag));
    if (posts.length) {
      posts[0].scrollIntoView({ behavior: 'smooth', block: 'center' });
      posts.forEach((post) => {
        post.classList.add('impacta-topic-result-highlight');
        window.setTimeout(() => post.classList.remove('impacta-topic-result-highlight'), 1800);
      });
      return;
    }

    if (typeof window.impactaOpenCommunityTopic === 'function') {
      window.impactaOpenCommunityTopic(tag);
      return;
    }

    const existingChip = Array.from(document.querySelectorAll('a, button, [role="button"]'))
      .find((node) => !node.closest('.impacta-trending-topics-panel') && normalize(node.textContent) === normalizedTag);
    if (existingChip) {
      existingChip.click();
      return;
    }

    const search = Array.from(document.querySelectorAll('input'))
      .find((input) => /pesquisar/.test(normalize(input.placeholder)) && /temas/.test(normalize(input.placeholder)));
    if (search) {
      search.value = tag;
      search.dispatchEvent(new Event('input', { bubbles: true }));
      search.dispatchEvent(new Event('change', { bubbles: true }));
      if (search.form?.requestSubmit) search.form.requestSubmit();
      else search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      return;
    }

    window.dispatchEvent(new CustomEvent('impacta:open-topic', { detail: { topic: tag } }));
  }

  function findArrow(row, tag) {
    const explicit = Array.from(row.querySelectorAll('button, a, [role="button"]'))
      .find((node) => /arrow|seta|topic|t[oó]pico/i.test((node.getAttribute('aria-label') || '') + ' ' + node.title) || /^[→➜⟶↗]$/.test((node.textContent || '').trim()));
    if (explicit) return explicit;
    const symbols = Array.from(row.querySelectorAll('span, div, i, svg'))
      .filter((node) => /^[→➜⟶↗]$/.test((node.textContent || '').trim()));
    return symbols[symbols.length - 1] || null;
  }

  function wireRow(label, panel) {
    const row = findRow(label, panel);
    if (!row || wiredRows.has(row)) return;
    if (row.matches('[data-action="search-topic"]')) return;
    const tag = extractTag(label);
    if (!tag) return;
    wiredRows.add(row);
    row.classList.add('impacta-trending-topic-row');
    row.dataset.impactaTopic = tag;
    const arrow = findArrow(row, tag);
    const action = arrow || row;
    action.classList.add('impacta-trending-topic-arrow');
    action.setAttribute('role', 'button');
    action.setAttribute('tabindex', '0');
    action.setAttribute('aria-label', `Abrir publicações do tópico ${tag}`);
    action.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      showTopic(tag);
    }, true);
    action.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        showTopic(tag);
      }
    });
  }

  function wireViewAll(context) {
    const button = Array.from(context.panel.querySelectorAll('button, a, [role="button"]'))
      .find((node) => /ver tudo/.test(normalize(node.textContent)));
    if (!button || wiredButtons.has(button)) return;
    wiredButtons.add(button);
    button.classList.add('impacta-trending-view-all');
    // O botão já tem data-action="go-search" e a navegação da aplicação
    // abre a página de pesquisa no diretório completo de tópicos.
  }

  function enhance() {
    const context = getContext();
    if (!context) return;
    context.panel.classList.add('impacta-trending-topics-panel');
    if (context.scrollArea) {
      context.scrollArea.classList.add('impacta-trending-topics-scroll');
    }
    context.labels.forEach((label) => wireRow(label, context.panel));
    wireViewAll(context);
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
