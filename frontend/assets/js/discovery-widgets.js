(function () {
  'use strict';
  // Widgets de pesquisa e descoberta da comunidade.

  const SEARCH_SELECTOR = 'input[placeholder*="Pesquisar temas"]';
  let searchTimer = null;
  let requestNumber = 0;
  let resultsPanel = null;
  let activeAnchor = null;

  function escapeHTML(value) {
    return String(value ?? '').replace(/[&<>"']/g, (character) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[character]);
  }

  function cleanTrendingTitle(root = document) {
    root.querySelectorAll('h1,h2,h3,h4').forEach((heading) => {
      const current = heading.textContent || '';
      if (!/tópicos/i.test(current) || !/angola/i.test(current)) return;
      const cleaned = current.replace(/🔥\s*/gu, '').replace(/\s+em\s+Angola\s*$/i, '').trim();
      if (cleaned !== current) heading.textContent = cleaned;
    });
  }

  function ensureResultsPanel() {
    if (resultsPanel) return resultsPanel;
    resultsPanel = document.createElement('div');
    resultsPanel.className = 'discovery-search-panel';
    resultsPanel.hidden = true;
    resultsPanel.setAttribute('role', 'listbox');
    document.body.appendChild(resultsPanel);
    resultsPanel.addEventListener('click', (event) => {
      const topic = event.target.closest('[data-topic-tag]');
      if (topic) {
        void searchTopic(topic.dataset.topicTag);
        return;
      }
      const result = event.target.closest('[data-result-index]');
      if (result && activeAnchor?._searchResults) {
        const item = activeAnchor._searchResults[Number(result.dataset.resultIndex)];
        if (item) openResult(item);
      }
    });
    return resultsPanel;
  }

  function placePanel(anchor) {
    if (!anchor || !resultsPanel) return;
    const rect = anchor.getBoundingClientRect();
    const width = Math.min(Math.max(rect.width, 300), window.innerWidth - 24);
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12));
    resultsPanel.style.left = `${left}px`;
    resultsPanel.style.top = `${Math.min(rect.bottom + 8, window.innerHeight - 100)}px`;
    resultsPanel.style.width = `${width}px`;
  }

  function showPanel(anchor, html) {
    activeAnchor = anchor;
    const panel = ensureResultsPanel();
    panel.innerHTML = html;
    panel.hidden = false;
    placePanel(anchor);
  }

  function hidePanel() {
    if (resultsPanel) resultsPanel.hidden = true;
    activeAnchor = null;
  }

  function renderResults(anchor, results, heading) {
    anchor._searchResults = results;
    const html = results.length
      ? `<div class="discovery-search-panel__heading">${escapeHTML(heading)}</div>${results.map((item, index) => {
          const kind = item.type === 'user' ? 'Pessoa' : item.type === 'community' ? 'Comunidade' : 'Publicação';
          const meta = item.type === 'post' ? (item.post?.userName || item.author || '') : (item.meta || item.author || '');
return `<button class="discovery-search-result" type="button" role="option" data-result-index="${index}"><span class="discovery-search-result__kind">${kind}</span><strong>${escapeHTML(item.title || item.post?.content || 'Resultado')}</strong><small>${escapeHTML(meta)}</small></button>`;
        }).join('')}`
      : '<div class="discovery-search-empty">Não encontrámos resultados para esta pesquisa.</div>';
    showPanel(anchor, html);
  }

  async function runSearch(anchor, query) {
    const normalized = String(query || '').trim();
    if (normalized.length < 2) { hidePanel(); return; }
    const currentRequest = ++requestNumber;
    showPanel(anchor, '<div class="discovery-search-empty">A pesquisar…</div>');
    try {
      const response = await window.ImpactaApi.search(normalized);
      if (currentRequest !== requestNumber || !anchor.isConnected) return;
      renderResults(anchor, response.results || [], `Resultados para “${normalized}”`);
    } catch (error) {
      if (currentRequest !== requestNumber) return;
      showPanel(anchor, `<div class="discovery-search-empty">${escapeHTML(error.message || 'Não foi possível pesquisar.')}</div>`);
    }
  }

  async function searchTopic(tag) {
    const query = String(tag || '').replace(/^#/, '').trim();
    if (!query || !activeAnchor) return;
    const anchor = activeAnchor;
    await runSearch(anchor, query);
  }

  async function showAllTopics(anchor) {
    showPanel(anchor, '<div class="discovery-search-empty">A carregar tópicos…</div>');
    try {
      const response = await window.ImpactaApi.getTrendingTopics();
      const topics = response.topics || [];
      const html = topics.length
        ? `<div class="discovery-search-panel__heading">Tópicos em alta</div><div class="discovery-topics-list">${topics.map((topic) => `<button class="discovery-topic-result" type="button" data-topic-tag="${escapeHTML(topic.tag)}"><strong>#${escapeHTML(topic.tag)}</strong><span>${Number(topic.posts) === 1 ? '1 publicação' : `${Number(topic.posts)} publicações`}</span><span aria-hidden="true">→</span></button>`).join('')}</div>`
        : '<div class="discovery-search-empty">Ainda não há tópicos em alta.</div>';
      showPanel(anchor, html);
    } catch (error) {
      showPanel(anchor, `<div class="discovery-search-empty">${escapeHTML(error.message || 'Não foi possível carregar os tópicos.')}</div>`);
    }
  }

  function openResult(item) {
    hidePanel();
    const app = window.ImpactaApp;
    if (!app) return;
    if (item.type === 'user') {
      const fallback = {
        id: item.id, name: item.title || '', handle: item.author || '',
        initials: String(item.title || '?').split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase(),
        avatarUrl: item.avatarUrl || null, verified: Boolean(item.verified)
      };
      window.ProfileModule?.openUser(item.id, fallback);
      app._navigate('profile', { force: true, preserveProfileUser: true });
      return;
    }
    if (item.type === 'community') {
      app._navigate('communities', { force: true });
      return;
    }
    if (item.type === 'post' && item.post) {
      const post = item.post;
      if (!IMPACTA_DATA.posts.some((entry) => entry.id === post.id)) IMPACTA_DATA.posts.unshift(post);
      app._navigate('home', { force: true });
      requestAnimationFrame(() => document.querySelector('[data-post-id="' + CSS.escape(String(post.id)) + '"]')?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
    }
  }

  function bindSearchInputs(root = document) {
    root.querySelectorAll(SEARCH_SELECTOR).forEach((input) => {
      if (input.dataset.discoverySearchBound) return;
      input.dataset.discoverySearchBound = 'true';
      input.setAttribute('aria-label', 'Pesquisar temas, exames e materiais');
      input.addEventListener('input', () => {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(() => void runSearch(input, input.value), 220);
      });
      input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          clearTimeout(searchTimer);
          void runSearch(input, input.value);
        }
        if (event.key === 'Escape') hidePanel();
      });
      input.addEventListener('focus', () => {
        if (input.value.trim().length >= 2) void runSearch(input, input.value);
      });
    });
  }

  function bindSeeAll() {
    if (document.documentElement.dataset.discoverySeeAllBound) return;
    document.documentElement.dataset.discoverySeeAllBound = 'true';
    document.addEventListener('click', (event) => {
      const control = event.target.closest('button,a,[role="button"]');
      if (!control || !/^(ver tudo|ver todas|ver todos)\b/i.test((control.textContent || '').trim())) return;
      let scope = control.parentElement;
      let topics = false;
      let communities = false;
      for (let depth = 0; scope && depth < 6; depth += 1, scope = scope.parentElement) {
        const heading = Array.from(scope.querySelectorAll('h1,h2,h3,h4')).map((item) => item.textContent || '').join(' ');
        if (/tópicos/i.test(heading)) { topics = true; break; }
        if (/comunidades/i.test(heading)) { communities = true; break; }
      }
      if (topics) {
        event.preventDefault();
        event.stopPropagation();
        void showAllTopics(control);
      } else if (communities) {
        event.preventDefault();
        event.stopPropagation();
        hidePanel();
        window.ImpactaApp?._navigate('communities', { force: true });
      }
    }, true);
  }

  function init() {
    cleanTrendingTitle();
    bindSearchInputs();
    bindSeeAll();
    if (window.MutationObserver) {
      const observer = new MutationObserver((records) => records.forEach((record) => {
        record.addedNodes.forEach((node) => {
          if (node.nodeType !== Node.ELEMENT_NODE) return;
          cleanTrendingTitle(node);
          bindSearchInputs(node);
        });
      }));
      observer.observe(document.body, { childList: true, subtree: true });
    }
    document.addEventListener('click', (event) => {
      if (!resultsPanel || resultsPanel.hidden) return;
      if (!resultsPanel.contains(event.target) && !event.target.matches(SEARCH_SELECTOR)) hidePanel();
    });
    window.addEventListener('resize', () => activeAnchor && placePanel(activeAnchor));
    window.addEventListener('scroll', () => activeAnchor && placePanel(activeAnchor), true);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
