(function () {
  'use strict';

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const textOf = (node) => (node?.textContent || '').replace(/\s+/g, ' ').trim();
  const cleanHeading = () => {
    $$('h1,h2,h3,h4').forEach((heading) => {
      if (/tópicos\s+em\s+alta/i.test(textOf(heading))) {
        const cleaned = textOf(heading).replace(/🔥\uFE0F?\s*/g, '').replace(/\s+em\s+Angola\s*$/i, '').trim();
        if (heading.textContent !== cleaned) heading.textContent = cleaned;
      }
    });
  };

  function findWidgetInCard(node) {
    const card = node?.closest('.desktop-widget-card');
    if (card?.matches('.desktop-widget-card--trending, .impacta-trending-topics-panel')) return 'topics';
    if (card?.matches('.desktop-widget-card--communities')) return 'communities';
    return '';
  }

  function apiBase() {
    if (window.ImpactaApi?.base) return String(window.ImpactaApi.base).replace(/\/$/, '');
    const config = window.ImpactaConfig || window.impactaConfig || {};
    const appMount = window.location.pathname.split('/frontend/')[0].replace(/\/$/, '');
    const sameOriginApiBase = `${window.location.origin}${appMount}/api`;
    return String(config.API_BASE_URL || config.API_URL || config.apiBaseUrl || config.apiUrl || window.IMPACTA_API_URL || sameOriginApiBase).replace(/\/$/, '');
  }

  function authHeaders() {
    const headers = { Accept: 'application/json' };
    try {
      // A API autentica o pedido através do cookie de sessão HttpOnly.
    } catch (_) { /* localStorage pode estar indisponível em alguns contextos */ }
    return headers;
  }

  async function getTrendingTopics() {
    const api = window.ImpactaApi || window.impactaApi;
    if (api && typeof api.getTrendingTopics === 'function') {
      const data = await api.getTrendingTopics();
      return data.topics || data;
    }
    if (api && typeof api.get === 'function') {
      const data = await api.get('/discovery/trending-topics');
      return data.topics || data;
    }
    const response = await fetch(`${apiBase()}/discovery/trending-topics`, { headers: authHeaders(), credentials: 'include' });
    if (!response.ok) throw new Error('Não foi possível carregar os tópicos.');
    const data = await response.json();
    return data.topics || [];
  }

  function makeModal(title, content) {
    $('.discovery-modal-backdrop')?.remove();
    const backdrop = document.createElement('div');
    backdrop.className = 'discovery-modal-backdrop';
    backdrop.innerHTML = `<section class="discovery-modal" role="dialog" aria-modal="true" aria-label="${title}"><header><h2>${title}</h2><button type="button" data-discovery-close aria-label="Fechar">×</button></header><div class="discovery-modal-content"></div></section>`;
    $('.discovery-modal-content', backdrop).append(content);
    backdrop.addEventListener('click', (event) => {
      if (event.target === backdrop || event.target.closest('[data-discovery-close]')) backdrop.remove();
    });
    document.body.append(backdrop);
    $('[data-discovery-close]', backdrop).focus();
    return backdrop;
  }

  async function showAllTopics() {
    const content = document.createElement('div');
    content.className = 'discovery-topic-directory';
    const filters = document.createElement('div');
    filters.className = 'discovery-topic-filters';
    filters.setAttribute('aria-label', 'Filtrar tópicos por área temática');
    const list = document.createElement('div');
    list.className = 'discovery-topic-list';
    list.innerHTML = '<p class="discovery-search-empty">A carregar tópicos…</p>';
    content.append(filters, list);
    const modal = makeModal('Tópicos em Alta', content);
    try {
      let topics = await getTrendingTopics();
      if (!Array.isArray(topics)) topics = [];
      if (!topics.length) {
        topics = $$('a,button,[role="button"]', document).map((item) => {
          const match = textOf(item).match(/#([\p{L}\d_]+)/u);
          return match ? { tag: match[1], posts: 0, category: 'Outros', categories: ['Outros'] } : null;
        }).filter(Boolean);
      }
      list.replaceChildren();
      if (!topics.length) {
        list.innerHTML = '<p class="discovery-search-empty">Ainda não há tópicos publicados.</p>';
        return;
      }
      topics = topics.map((topic) => {
        const rawLabel = String(topic.label || topic.tag || topic.name || '').trim();
        const categories = Array.isArray(topic.categories) && topic.categories.length
          ? topic.categories.map((item) => String(item || '').trim()).filter(Boolean)
          : [String(topic.category || 'Outros')];
        return {
          ...topic,
          label: `#${rawLabel.replace(/^#/, '')}`,
          categories: [...new Set(categories)]
        };
      }).filter((topic) => topic.label && topic.label !== '#');
      const categoryOrder = ['Educação', 'Economia', 'Direito', 'Engenharia', 'Saúde', 'Tecnologia', 'Ciências', 'Agricultura', 'Humanidades', 'Artes e Comunicação', 'Outros'];
      const availableCategories = categoryOrder;
      let selectedCategory = 'Todas';

      const renderTopics = () => {
        const filtered = selectedCategory === 'Todas'
          ? topics
          : topics.filter((topic) => topic.categories.includes(selectedCategory));
        list.replaceChildren();
        if (!filtered.length) {
          list.innerHTML = '<p class="discovery-search-empty">Ainda não há hashtags nesta área. Usa hashtags relacionadas ao tema ao criar uma publicação.</p>';
          return;
        }
        filtered.forEach((topic) => {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'discovery-topic-result';
          const count = Number(topic.posts ?? topic.posts_count ?? topic.count ?? 0);
          const main = document.createElement('span'); main.className = 'discovery-result-main';
          const title = document.createElement('span'); title.className = 'discovery-result-title'; title.textContent = topic.label;
          const countKey = count === 1 ? 'discover.trendingPostsSingular' : 'discover.trendingPostsPlural';
          const countLabel = window.I18n?.t(countKey) || (count === 1 ? 'publicação' : 'publicações');
          const categoryLabel = topic.categories.join(' · ');
          const subtitle = document.createElement('span'); subtitle.className = 'discovery-result-subtitle'; subtitle.textContent = `${categoryLabel} · ${count} ${countLabel}`;
          const arrow = document.createElement('span'); arrow.setAttribute('aria-hidden', 'true'); arrow.textContent = '→';
          main.append(title, subtitle); button.append(main, arrow);
          button.addEventListener('click', () => {
            modal.remove();
            const input = findSearchInput();
            if (input) { input.value = topic.label; runSearch(input, topic.label); }
            else navigateToTopic(topic.label);
          });
          list.append(button);
        });
      };

      const categoryButtons = ['Todas', ...availableCategories].map((category) => {
        const count = category === 'Todas'
          ? topics.length
          : topics.filter((topic) => topic.categories.includes(category)).length;
        const button = document.createElement('button');
        button.type = 'button';
        button.className = `discovery-topic-filter${category === selectedCategory ? ' is-active' : ''}`;
        button.dataset.topicCategory = category;
        button.setAttribute('aria-pressed', String(category === selectedCategory));
        button.textContent = `${category} (${count})`;
        return button;
      });
      filters.replaceChildren(...categoryButtons);
      filters.addEventListener('click', (event) => {
        const button = event.target.closest('[data-topic-category]');
        if (!button || !filters.contains(button)) return;
        selectedCategory = button.dataset.topicCategory || 'Todas';
        filters.querySelectorAll('[data-topic-category]').forEach((filter) => {
          const active = filter === button;
          filter.classList.toggle('is-active', active);
          filter.setAttribute('aria-pressed', String(active));
        });
        renderTopics();
      });
      renderTopics();
    } catch (error) {
      list.replaceChildren();
      const message = document.createElement('p'); message.className = 'discovery-search-empty';
      message.textContent = error.message || 'Não foi possível carregar os tópicos.'; list.append(message);
    }
  }

  function showCommunities() {
    const app = window.ImpactaApp;
    if (app && typeof app._navigate === 'function') {
      app._navigate('communities', { force: true });
      return;
    }
    window.location.href = 'communities.html';
  }

  function navigateToTopic(query) {
    const app = window.ImpactaApp;
    if (app && typeof app._navigate === 'function') {
      app._navigate('explore', { query, force: true });
      return;
    }
    const link = $$('a,button').find((item) => /^explorar\b/i.test(textOf(item)));
    if (link?.href) {
      const destination = new URL(link.href, window.location.href);
      destination.searchParams.set('q', query);
      window.location.href = destination.toString();
    }
  }

  function findSearchInput() {
    return $$('input').find((input) => /pesquisar\s+(temas|conteúdos|conteudos)/i.test(input.placeholder || '')) || null;
  }

  function removeSearchBar() {
    const input = findSearchInput();
    if (!input) return;
    const topicHeading = $$('h1,h2,h3,h4').find((node) => /tópicos\s+em\s+alta/i.test(textOf(node)));
    let bar = input;
    for (let depth = 0; depth < 5 && bar.parentElement; depth += 1) {
      const parent = bar.parentElement;
      if (parent === document.body || parent.tagName === 'MAIN' || (topicHeading && parent.contains(topicHeading))) break;
      const otherText = Array.from(parent.children).filter((child) => child !== bar).some((child) => textOf(child).length > 30);
      if (otherText || parent.querySelectorAll('input').length > 1) break;
      bar = parent;
    }
    bar.remove();
    $('.discovery-search-panel')?.remove();
  }

  let topicFilterQuery = '';
  function setupTrendingList() {
    const widget = document.querySelector('.desktop-right-col .desktop-widget-card--trending');
    if (!widget) return null;
    const rows = Array.from(widget.querySelectorAll('.desktop-trend-item'))
      .filter((row) => /#[\p{L}\d_]+/u.test(textOf(row)));
    if (!rows.length) return null;
    rows.forEach((row) => {
      const tag = (textOf(row).match(/#([\p{L}\d_]+)/u) || [])[1];
      if (!tag) return;
      row.classList.add('community-topic-row');
      row.dataset.topicTag = tag;
    });
    const list = widget.querySelector('.desktop-trend-list') || rows[0].parentElement || widget;
    let more = $('.community-topics-more', widget);
    if (rows.length > 5 && !more) {
      more = document.createElement('button');
      more.type = 'button';
      more.className = 'community-topics-more';
      more.textContent = 'Ver mais t\u00f3picos';
      more.setAttribute('aria-expanded', 'false');
      list.insertAdjacentElement('afterend', more);
      more.addEventListener('click', () => {
        const expanded = more.getAttribute('aria-expanded') === 'true';
        more.setAttribute('aria-expanded', String(!expanded));
        more.textContent = expanded ? 'Ver mais t\u00f3picos' : 'Ver menos';
        rows.forEach((row, index) => { row.hidden = expanded && index >= 5; });
      });
    }
    if (more) {
      more.hidden = rows.length <= 5;
      rows.forEach((row, index) => {
        row.hidden = topicFilterQuery
          ? !textOf(row).toLocaleLowerCase('pt').includes(topicFilterQuery)
          : more.getAttribute('aria-expanded') !== 'true' && index >= 5;
      });
    }
    return { widget, rows };
  }

  function filterTrendingTopics(query) {
    const state = setupTrendingList();
    if (!state) return [];
    const needle = query.trim().replace(/^#/, '').toLocaleLowerCase('pt');
    topicFilterQuery = needle;
    const matches = [];
    state.rows.forEach((row) => {
      const found = !needle || textOf(row).toLocaleLowerCase('pt').includes(needle);
      row.hidden = !found;
      if (found) matches.push(row);
    });
    const more = $('.community-topics-more', state.widget);
    if (needle && more) more.hidden = true;
    if (!needle) setupTrendingList();
    return matches;
  }

  function setupFlyingBooks() {
    const state = setupTrendingList();
    if (!state) return;
    const card = state.widget;
    card.classList.add('community-topics-animated-bg');
    if ($('.community-flying-books', card)) return;
    const layer = document.createElement('div');
    layer.className = 'community-flying-books';
    layer.setAttribute('aria-hidden', 'true');
    for (let index = 1; index <= 4; index += 1) {
      const book = document.createElement('span');
      book.className = `community-flying-book book-${index}`;
      layer.append(book);
    }
    card.prepend(layer);
  }

  function getSearchPanel(input) {
    let panel = $('.discovery-search-panel');
    if (!panel) {
      panel = document.createElement('div');
      panel.className = 'discovery-search-panel';
      panel.setAttribute('role', 'listbox');
      document.body.append(panel);
    }
    const rect = input.getBoundingClientRect();
    panel.style.left = `${Math.max(8, rect.left)}px`;
    panel.style.top = `${rect.bottom + 8}px`;
    panel.style.width = `${Math.max(260, rect.width)}px`;
    return panel;
  }

  function flattenResults(data) {
    if (Array.isArray(data)) return data;
    if (!data || typeof data !== 'object') return [];
    return data.results || data.items || [...(data.posts || []), ...(data.users || []), ...(data.communities || []), ...(data.topics || [])];
  }

  async function runSearch(input, query) {
    filterTrendingTopics(query);
    const panel = getSearchPanel(input);
    panel.innerHTML = '<p class="discovery-search-empty">A pesquisar…</p>';
    try {
      const api = window.ImpactaApi || window.impactaApi;
      let data;
      if (api && typeof api.search === 'function') data = await api.search(query);
      else {
        const response = await fetch(`${apiBase()}/search?q=${encodeURIComponent(query)}`, { headers: authHeaders(), credentials: 'include' });
        if (!response.ok) throw new Error('Pesquisa indisponível.');
        data = await response.json();
      }
      const results = flattenResults(data);
      panel.replaceChildren();
      if (!results.length) { panel.innerHTML = '<p class="discovery-search-empty">Sem resultados para esta pesquisa.</p>'; return; }
      results.slice(0, 12).forEach((item) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'discovery-search-result';
        const kind = item.type || item.kind || (item.username ? 'user' : item.community_name ? 'community' : 'post');
        const title = item.title || item.name || item.username || item.content || item.text || 'Resultado';
        const subtitle = item.username ? `@${item.username}` : (item.subtitle || item.description || kind);
        const avatarUrl = kind === 'user' ? item.avatarUrl : kind === 'post' ? (item.post?.userAvatarUrl || item.userAvatarUrl) : null;
        if (kind === 'user' || kind === 'post') {
          const avatar = document.createElement(avatarUrl ? 'img' : 'span');
          avatar.className = `discovery-search-result__avatar${avatarUrl ? '' : ' discovery-search-result__avatar--fallback'}`;
          if (avatarUrl) {
            avatar.src = avatarUrl;
            avatar.alt = '';
            avatar.loading = 'lazy';
          } else {
            avatar.textContent = item.initials || item.post?.userInitials || title.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('') || '?';
          }
          button.append(avatar);
        }
        const main = document.createElement('span');
        main.className = 'discovery-result-main';
        const heading = document.createElement('span'); heading.className = 'discovery-result-title'; heading.textContent = title;
        const detail = document.createElement('span'); detail.className = 'discovery-result-subtitle'; detail.textContent = subtitle;
        main.append(heading, detail); button.append(main);
        button.addEventListener('click', () => openResult(item, kind));
        panel.append(button);
      });
      const close = document.createElement('button');
      close.type = 'button'; close.dataset.discoveryClose = ''; close.textContent = 'Fechar resultados';
      close.addEventListener('click', () => panel.remove()); panel.append(close);
    } catch (error) {
      const localMatches = filterTrendingTopics(query);
      panel.replaceChildren();
      if (localMatches.length) {
        localMatches.forEach((row) => {
          const tag = row.dataset.topicTag;
          const button = document.createElement('button');
          button.type = 'button'; button.className = 'discovery-topic-result';
          const main = document.createElement('span'); main.className = 'discovery-result-main';
          const title = document.createElement('span'); title.className = 'discovery-result-title'; title.textContent = `#${tag}`;
          const subtitle = document.createElement('span'); subtitle.className = 'discovery-result-subtitle'; subtitle.textContent = 'Abrir publicações deste tópico';
          main.append(title, subtitle); button.append(main);
          button.addEventListener('click', () => {
            $('.discovery-search-panel')?.remove();
            navigateToTopic(`#${tag}`);
          });
          panel.append(button);
        });
      } else {
        const message = document.createElement('p'); message.className = 'discovery-search-empty';
        message.textContent = 'Sem resultados nesta página para esta pesquisa.'; panel.append(message);
      }
    }
  }

  function openResult(item, kind) {
    $('.discovery-search-panel')?.remove();
    if (item.url || item.href) { window.location.href = item.url || item.href; return; }
    const app = window.ImpactaApp;
    if (/user|profile|utilizador|pessoa/i.test(kind)) {
      const id = item.user_id || item.id || item.username;
      if (app?._navigate) app._navigate('profile', { userId: id });
      else if (id) window.location.href = `profile.html?id=${encodeURIComponent(id)}`;
      return;
    }
    if (/community|comunidade/i.test(kind)) { showCommunities(); return; }
    const postId = item.post_id || item.id;
    const post = postId && $(`[data-post-id="${CSS.escape(String(postId))}"]`);
    if (post) post.scrollIntoView({ behavior: 'smooth', block: 'center' });
    else if (app?._navigate) app._navigate('home', { query: item.content || item.text || '' });
  }

  let searchTimer;
  document.addEventListener('input', (event) => {
    if (event.target !== findSearchInput()) return;
    clearTimeout(searchTimer);
    const query = event.target.value.trim();
    filterTrendingTopics(query);
    if (!query) { $('.discovery-search-panel')?.remove(); return; }
    searchTimer = setTimeout(() => runSearch(event.target, query), 280);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') $('.discovery-search-panel')?.remove();
    if (event.key === 'Enter' && event.target === findSearchInput() && event.target.value.trim()) {
      event.preventDefault(); clearTimeout(searchTimer); runSearch(event.target, event.target.value.trim());
    }
    if ((event.key === 'Enter' || event.key === ' ') && event.target.classList?.contains('community-topic-row')) {
      event.preventDefault(); event.target.click();
    }
  });
  document.addEventListener('click', (event) => {
    const topicRow = event.target.closest('.community-topic-row');
    if (topicRow?.matches('[data-action="search-topic"]')) return;
    if (topicRow) {
      event.preventDefault(); event.stopPropagation();
      const tag = topicRow.dataset.topicTag;
      const input = findSearchInput();
      if (input) { input.value = `#${tag}`; runSearch(input, `#${tag}`); }
      else navigateToTopic(`#${tag}`);
      return;
    }
    const control = event.target.closest('button,a,[role="button"]');
    if (!control) return;
    // Os cartões de tópico já abrem a pesquisa central da aplicação.
    // Impede que o antigo painel flutuante intercepte essa navegação.
    if (control.matches('[data-action="search-topic"]')) return;
    if (control.matches('[data-action="go-search"]')) return;
    const label = textOf(control).replace(/→|➜/g, '').trim().toLocaleLowerCase('pt');
    const widget = findWidgetInCard(control);
    const topicMatch = widget === 'topics' ? label.match(/#([\p{L}\d_]+)/u) : null;
    if (topicMatch && !/^ver tudo/.test(label)) {
      event.preventDefault(); event.stopPropagation();
      const query = `#${topicMatch[1]}`;
      const input = findSearchInput();
      if (input) { input.value = query; runSearch(input, query); }
      else window.ImpactaApp?._navigate?.('explore', { query });
      return;
    }
    if (!/^ver tudo$/.test(label)) return;
    if (widget === 'topics') { event.preventDefault(); event.stopPropagation(); showAllTopics(); }
    else if (widget === 'communities') { event.preventDefault(); event.stopPropagation(); showCommunities(); }
  }, true);

  cleanHeading();
  removeSearchBar();
  setupTrendingList();
  setupFlyingBooks();
  new MutationObserver(() => { cleanHeading(); removeSearchBar(); setupTrendingList(); setupFlyingBooks(); }).observe(document.documentElement, { childList: true, subtree: true });
})();
