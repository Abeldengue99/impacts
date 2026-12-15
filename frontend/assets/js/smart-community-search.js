(function () {
  'use strict';

  const clean = (value) => (value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  const filters = [
    { id: 'all', label: 'Tudo', tab: 'tudo' },
    { id: 'posts', label: 'Publicações', tab: 'publicacoes' },
    { id: 'people', label: 'Pessoas', tab: 'pessoas' },
    { id: 'communities', label: 'Comunidades', tab: 'comunidades' }
  ];
  const defaultTopics = ['#impacta', '#aprendizagem', '#apresentação', '#comunidade', '#dúvidas'];
  const states = new WeakMap();

  function findInput() {
    return Array.from(document.querySelectorAll('input'))
      .find((input) => {
        const placeholder = clean(input.placeholder);
        return placeholder.includes('pesquisar temas') && placeholder.includes('pessoas') && placeholder.includes('comunidades');
      }) || null;
  }

  function findShell(input) {
    let node = input;
    for (let depth = 0; node && node !== document.body && depth < 7; depth += 1, node = node.parentElement) {
      if (node.querySelector('button') && node.getBoundingClientRect().width > 320) return node;
    }
    return input.parentElement;
  }

  function recentSearches() {
    try { return JSON.parse(localStorage.getItem('impacta_search_recent') || '[]').filter((item) => typeof item === 'string').slice(0, 5); }
    catch (_) { return []; }
  }

  function saveRecent(value) {
    const term = (value || '').trim();
    if (!term) return;
    try {
      const list = recentSearches().filter((item) => clean(item) !== clean(term));
      localStorage.setItem('impacta_search_recent', JSON.stringify([term, ...list].slice(0, 5)));
    } catch (_) { /* O histórico local é opcional. */ }
  }

  function collectSuggestions(query) {
    const q = clean(query);
    const topics = Array.from(document.querySelectorAll('a, button, span, strong, [role="button"]'))
      .map((node) => (node.textContent || '').trim())
      .filter((text) => /^#[\p{L}\p{N}_-]{2,}$/u.test(text));
    const people = Array.from(document.querySelectorAll('.post-author, .author-name, .profile-name, [data-user-name], [data-author-name]'))
      .map((node) => (node.getAttribute('data-user-name') || node.getAttribute('data-author-name') || node.textContent || '').trim())
      .filter((text) => text.length > 1 && text.length < 70);
    const communities = Array.from(document.querySelectorAll('.community-name, [data-community-name]'))
      .map((node) => (node.getAttribute('data-community-name') || node.textContent || '').trim())
      .filter((text) => text.length > 1 && text.length < 80);
    const unique = (items) => Array.from(new Map(items.map((item) => [clean(item), item])).values());

    return {
      topics: unique(topics.length ? topics : defaultTopics).filter((item) => !q || clean(item).includes(q)).slice(0, 4),
      people: unique(people).filter((item) => !q || clean(item).includes(q)).slice(0, 3),
      communities: unique(communities).filter((item) => !q || clean(item).includes(q)).slice(0, 3)
    };
  }

  function rankMatch(value, query) {
    const candidate = clean(value);
    if (!query) return 1;
    if (candidate === query) return 100;
    if (candidate.startsWith(query)) return 85;
    if (candidate.includes(query)) return 70;
    const words = query.split(' ').filter(Boolean);
    if (words.length && words.every((word) => candidate.includes(word))) return 55;
    if (words.length && words.every((word) => candidate.split(' ').some((part) => part.startsWith(word)))) return 45;
    return 0;
  }

  function collectSmartSuggestions(rawQuery) {
    const raw = clean(rawQuery);
    const onlyTopics = raw.startsWith('#');
    const onlyPeople = raw.startsWith('@');
    const query = raw.replace(/^[#@]+/, '');
    const data = window.IMPACTA_DATA || {};
    const posts = Array.isArray(data.posts) ? data.posts : [];
    const trending = Array.isArray(data.discover?.trending) ? data.discover.trending : [];
    const topics = [
      ...trending.map((item) => {
        const count = Number(item.posts || 0);
        const unit = count === 1 ? 'publicação' : 'publicações';
        const category = item.categories?.join(' · ') || item.category || 'Outros';
        return { text: String(item.label || item.name || ''), meta: `${category} · ${count} ${unit}`, weight: count };
      }),
      ...posts.flatMap((post) => {
        const tags = Array.isArray(post.hashtags) ? post.hashtags : [];
        const bodyTags = String(post.content || post.body || '').match(/#[\p{L}\p{N}_-]{2,}/gu) || [];
        return [...tags, ...bodyTags].map((tag) => ({ text: String(tag).startsWith('#') ? String(tag) : `#${tag}`, meta: 'Tema da comunidade', weight: 0 }));
      }),
      ...defaultTopics.map((text) => ({ text, meta: 'Tema da comunidade', weight: 0 }))
    ].filter((item) => item.text);
    const people = (Array.isArray(data.users) ? data.users : []).map((user) => ({
      text: String(user.displayName || user.display_name || user.fullName || user.name || user.username || user.handle || ''),
      meta: user.university || user.institutionName || (user.handle ? `@${String(user.handle).replace(/^@/, '')}` : 'Pessoa na Impactaao'),
      weight: Number(user.followers || user.followerCount || 0)
    })).filter((item) => item.text);
    const sourceCommunities = [
      ...(Array.isArray(data.communities?.mine) ? data.communities.mine : []),
      ...(Array.isArray(data.communities?.popular) ? data.communities.popular : [])
    ];
    const communities = sourceCommunities.map((community) => ({
      text: String(community.name || community.title || ''),
      meta: community.category || community.description || `${Number(community.members || community.memberCount || 0)} membros`,
      weight: Number(community.members || community.memberCount || 0)
    })).filter((item) => item.text);
    const domTopics = Array.from(document.querySelectorAll('.trending-item__label, .impacta-explore-topic-chip'))
      .map((node) => ({ text: (node.textContent || '').trim().match(/#[\p{L}\p{N}_-]+/u)?.[0], meta: 'Tema da comunidade', weight: 0 }))
      .filter((item) => item.text);
    const domPeople = Array.from(document.querySelectorAll('.post-card__user-name, .user-card__profile-link, [data-user-name]'))
      .map((node) => ({ text: node.dataset.userName || node.textContent?.trim(), meta: 'Pessoa na Impactaao', weight: 0 }))
      .filter((item) => item.text);
    const domCommunities = Array.from(document.querySelectorAll('.community-card__name, [data-community-name]'))
      .map((node) => ({ text: node.dataset.communityName || node.textContent?.trim(), meta: 'Comunidade de estudantes', weight: 0 }))
      .filter((item) => item.text);
    const select = (items, limit) => Array.from(new Map(items.map((item) => [clean(item.text), item])).values())
      .map((item) => ({ ...item, score: rankMatch(item.text, query) }))
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score || b.weight - a.weight || a.text.localeCompare(b.text, 'pt-AO'))
      .slice(0, limit);

    return {
      topics: onlyPeople ? [] : select([...topics, ...domTopics], 4),
      people: onlyTopics ? [] : select([...people, ...domPeople], 3),
      communities: onlyTopics || onlyPeople ? [] : select([...communities, ...domCommunities], 3)
    };
  }

  function locateResultTab(tabName) {
    const aliases = { tudo: 'tudo', publicacoes: 'publicacoes', pessoas: 'pessoas', comunidades: 'comunidades' };
    return Array.from(document.querySelectorAll('[role="tab"], button, a'))
      .find((node) => !node.closest('.impacta-smart-search-filters, .impacta-smart-search-suggestions') && normalizeTab(node.textContent) === aliases[tabName]);
  }

  function normalizeTab(value) { return clean(value).replace(/\s*\(\d+\)$/, ''); }

  function applyFilter(tabName, attempts) {
    const tab = locateResultTab(tabName);
    if (tab) { tab.click(); return; }
    if (attempts > 0) window.setTimeout(() => applyFilter(tabName, attempts - 1), 250);
  }

  function dispatchSearch(state, term, tabName) {
    const { input } = state;
    input.value = term;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    saveRecent(term);
    closePanels(state);

    if (input.form && typeof input.form.requestSubmit === 'function') input.form.requestSubmit();
    else {
      const submit = Array.from(state.shell.querySelectorAll('button, input[type="submit"]'))
        .find((button) => button !== state.filterButton && (button.type === 'submit' || /pesquisar|buscar|search/i.test((button.getAttribute('aria-label') || '') + ' ' + button.textContent)));
      if (submit) submit.click();
      else input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    }
    if (tabName && tabName !== 'tudo') window.setTimeout(() => applyFilter(tabName, 10), 300);
  }

  function closePanels(state) {
    state.suggestions.hidden = true;
    state.filters.hidden = true;
    state.filterButton.setAttribute('aria-expanded', 'false');
    state.input.setAttribute('aria-expanded', 'false');
    state.activeIndex = -1;
    state.input.removeAttribute('aria-activedescendant');
  }

  function addSuggestionGroup(state, label, items, category) {
    if (!items.length) return;
    const group = document.createElement('div');
    group.className = 'impacta-search-group';
    const heading = document.createElement('div');
    heading.className = 'impacta-search-group-title';
    heading.textContent = label;
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', label);
    heading.setAttribute('aria-hidden', 'true');
    group.appendChild(heading);
    items.forEach((item) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'impacta-search-suggestion';
      button.setAttribute('role', 'option');
      const copy = document.createElement('span');
      copy.className = 'impacta-search-suggestion-copy';
      const name = document.createElement('span');
      name.className = 'impacta-search-suggestion-name';
      name.textContent = item.text;
      copy.appendChild(name);
      if (item.meta) {
        const detail = document.createElement('small');
        detail.className = 'impacta-search-suggestion-meta';
        detail.textContent = item.meta;
        copy.appendChild(detail);
      }
      const mark = document.createElement('span');
      mark.className = 'impacta-search-suggestion-mark';
      mark.setAttribute('aria-hidden', 'true');
      mark.textContent = category === 'topics' ? '#' : category === 'people' ? '↗' : '⌂';
      button.append(copy, mark);
      button.dataset.query = item.text;
      button.dataset.category = category;
      const targetTab = category === 'people' ? 'pessoas' : category === 'communities' ? 'comunidades' : 'tudo';
      button.addEventListener('click', () => dispatchSearch(state, item.text, targetTab));
      group.appendChild(button);
    });
    state.suggestions.appendChild(group);
  }

  function renderSuggestions(state) {
    const query = state.input.value.trim();
    const suggestions = collectSmartSuggestions(query);
    state.suggestions.replaceChildren();
    const quick = document.createElement('div');
    quick.className = 'impacta-search-group-title';
    quick.textContent = query ? 'Pesquisa rápida' : 'Sugestões para descobrir';
    state.suggestions.appendChild(quick);

    if (query) {
      const search = document.createElement('button');
      search.type = 'button';
      search.className = 'impacta-search-suggestion impacta-search-suggestion-primary';
      search.setAttribute('role', 'option');
      search.textContent = `Pesquisar “${query}”`;
      search.dataset.query = query;
      search.dataset.category = state.selectedFilter;
      search.addEventListener('click', () => dispatchSearch(state, query, state.selectedFilter));
      state.suggestions.appendChild(search);
    } else {
      const recent = recentSearches();
      if (recent.length) addSuggestionGroup(state, 'Pesquisas recentes', recent.slice(0, 3).map((text) => ({ text, meta: 'Pesquisa recente' })), 'all');
    }
    addSuggestionGroup(state, 'Temas', suggestions.topics, 'topics');
    addSuggestionGroup(state, 'Pessoas', suggestions.people, 'people');
    addSuggestionGroup(state, 'Comunidades', suggestions.communities, 'communities');
    if (!state.suggestions.querySelector('.impacta-search-suggestion')) {
      const empty = document.createElement('p');
      empty.className = 'impacta-search-no-suggestions';
      empty.textContent = 'Escreve para pesquisar temas, pessoas e comunidades.';
      state.suggestions.appendChild(empty);
    }
    Array.from(state.suggestions.querySelectorAll('.impacta-search-suggestion')).forEach((option, index) => {
      option.id = `impacta-search-option-${index}`;
      option.setAttribute('aria-selected', 'false');
    });
    state.activeIndex = -1;
    state.input.removeAttribute('aria-activedescendant');
    state.suggestions.hidden = false;
    state.input.setAttribute('aria-expanded', 'true');
  }

  function renderFilters(state) {
    state.filters.replaceChildren();
    const title = document.createElement('div');
    title.className = 'impacta-search-filter-heading';
    title.textContent = 'Mostrar resultados';
    state.filters.appendChild(title);
    filters.forEach((filter) => {
      const option = document.createElement('button');
      option.type = 'button';
      option.className = 'impacta-search-filter-option';
      option.setAttribute('role', 'menuitemradio');
      option.setAttribute('aria-checked', String(state.selectedFilter === filter.tab));
      option.textContent = filter.label;
      if (state.selectedFilter === filter.tab) option.classList.add('is-selected');
      option.addEventListener('click', () => {
        state.selectedFilter = filter.tab;
        state.filterButton.dataset.filter = filter.id;
        state.filterButton.setAttribute('aria-label', `Filtro: ${filter.label}`);
        state.filters.querySelectorAll('.impacta-search-filter-option').forEach((item) => {
          const selected = item === option;
          item.classList.toggle('is-selected', selected);
          item.setAttribute('aria-checked', String(selected));
        });
        state.filters.hidden = true;
        state.filterButton.setAttribute('aria-expanded', 'false');
        if (state.input.value.trim()) dispatchSearch(state, state.input.value.trim(), filter.tab);
        else if (filter.tab !== 'tudo') applyFilter(filter.tab, 4);
      });
      state.filters.appendChild(option);
    });
  }

  function setup(input) {
    if (states.has(input)) return;
    const shell = findShell(input);
    if (!shell) return;
    const buttons = Array.from(shell.querySelectorAll('button'));
    const filterButton = buttons.find((button) => /filtro|filtrar/i.test((button.getAttribute('aria-label') || '') + ' ' + button.title)) || buttons[buttons.length - 1];
    if (!filterButton) return;

    shell.classList.add('impacta-smart-search-shell');
    shell.style.position = 'relative';
    shell.style.overflow = 'visible';
    input.closest('.page-content')?.classList.add('impacta-search-overflow');
    input.classList.add('impacta-smart-search-input');
    input.setAttribute('autocomplete', 'off');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-haspopup', 'listbox');

    filterButton.classList.add('impacta-smart-search-filter-button');
    filterButton.setAttribute('aria-label', 'Filtros de pesquisa');
    filterButton.setAttribute('aria-haspopup', 'menu');
    filterButton.setAttribute('aria-expanded', 'false');

    const suggestions = document.createElement('div');
    suggestions.className = 'impacta-smart-search-suggestions';
    suggestions.id = 'impacta-smart-search-suggestions';
    suggestions.setAttribute('role', 'listbox');
    suggestions.hidden = true;
    const filterMenu = document.createElement('div');
    filterMenu.className = 'impacta-smart-search-filters';
    filterMenu.id = 'impacta-search-filter-menu';
    filterMenu.setAttribute('role', 'menu');
    filterMenu.hidden = true;
    shell.append(suggestions, filterMenu);

    const state = { input, shell, filterButton, suggestions, filters: filterMenu, activeIndex: -1, selectedFilter: 'tudo' };
    states.set(input, state);
    filterButton.dataset.filter = 'all';
    input.setAttribute('aria-controls', suggestions.id);
    input.setAttribute('aria-expanded', 'false');
    filterButton.setAttribute('aria-controls', filterMenu.id);
    renderFilters(state);

    input.addEventListener('focus', () => renderSuggestions(state));
    input.addEventListener('input', () => renderSuggestions(state));
    input.addEventListener('keydown', (event) => {
      const options = Array.from(suggestions.querySelectorAll('.impacta-search-suggestion'));
      if (event.key === 'Escape') { closePanels(state); return; }
      if (event.key === 'ArrowDown' && !suggestions.hidden && options.length) {
        event.preventDefault();
        state.activeIndex = (state.activeIndex + 1) % options.length;
        options.forEach((option, index) => {
          const active = index === state.activeIndex;
          option.classList.toggle('is-active', active);
          option.setAttribute('aria-selected', String(active));
        });
        input.setAttribute('aria-activedescendant', `impacta-search-option-${state.activeIndex}`);
        options[state.activeIndex].scrollIntoView({ block: 'nearest' });
      } else if (event.key === 'ArrowUp' && !suggestions.hidden && options.length) {
        event.preventDefault();
        state.activeIndex = (state.activeIndex - 1 + options.length) % options.length;
        options.forEach((option, index) => {
          const active = index === state.activeIndex;
          option.classList.toggle('is-active', active);
          option.setAttribute('aria-selected', String(active));
        });
        input.setAttribute('aria-activedescendant', `impacta-search-option-${state.activeIndex}`);
        options[state.activeIndex].scrollIntoView({ block: 'nearest' });
      } else if (event.key === 'Enter' && state.activeIndex >= 0 && options[state.activeIndex]) {
        event.preventDefault();
        options[state.activeIndex].click();
      } else if (event.key === 'Enter') {
        const term = input.value.trim();
        const searchPage = document.getElementById('page-search');
        const searchModule = window.SearchModule;
        if (term.length >= 2 && searchPage && searchModule?._search) {
          event.preventDefault();
          window.clearTimeout(searchModule.timer);
          searchModule.query = term;
          saveRecent(term);
          closePanels(state);
          void searchModule._search(searchPage);
        } else saveRecent(term);
      }
    });
    input.addEventListener('blur', () => window.setTimeout(() => {
      if (!shell.contains(document.activeElement)) suggestions.hidden = true;
    }, 140));

    filterButton.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      filterMenu.hidden = !filterMenu.hidden;
      suggestions.hidden = true;
      input.setAttribute('aria-expanded', 'false');
      filterButton.setAttribute('aria-expanded', String(!filterMenu.hidden));
      if (!filterMenu.hidden) filterMenu.querySelector('.impacta-search-filter-option.is-selected')?.focus();
    }, true);
    document.addEventListener('click', (event) => {
      if (!shell.contains(event.target)) closePanels(state);
    });
    if (document.activeElement === input) renderSuggestions(state);
  }

  document.addEventListener('keydown', (event) => {
    if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k') return;
    if (event.target.closest?.('input, textarea, select, [contenteditable="true"], [role="textbox"]')) return;
    event.preventDefault();
    const app = window.ImpactaApp;
    if (app && app.currentPage !== 'search') app._navigate('search');
    window.requestAnimationFrame(() => findInput()?.focus({ preventScroll: true }));
  });

  let queued = false;
  function schedule() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      const input = findInput();
      if (input) setup(input);
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', schedule, { once: true });
  else schedule();
  new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true });
})();
