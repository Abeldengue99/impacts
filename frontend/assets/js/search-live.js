(function () {
  'use strict';

  window.SearchModule = {
    query: '',
    type: 'all',
    showAllTopics: false,
    timer: null,
    sequence: 0,
    topicResults: [],
    topicOffset: 0,
    topicHasMore: false,

    _topicTag(query) {
      const match = String(query || '').trim().match(/^#[\p{L}\p{N}_]{1,64}$/u);
      return match ? match[0] : null;
    },

    _syncTopicHeader(container) {
      const topic = this._topicTag(this.query);
      const header = container.querySelector('.search-results-header');
      const tabs = container.querySelector('.tabs');
      if (!header) return topic;
      container.classList.toggle('impacta-topic-search', Boolean(topic));
      if (tabs) tabs.hidden = Boolean(topic);
      header.innerHTML = topic
        ? `<div class="impacta-topic-results-heading"><div><h1>Publicações em ${escapeHTML(topic)}</h1><p>Todas as publicações associadas a este tópico.</p></div><span id="results-count" aria-live="polite"></span></div>`
        : `<div class="impacta-results-heading"><h1>Resultados</h1><span class="impacta-results-count" id="results-count" aria-live="polite" ${this.query.length < 2 ? 'hidden' : ''}>${this.query.length >= 2 ? 'A pesquisar…' : ''}</span></div>`;
      return topic;
    },

    _browseResults() {
      const posts = (IMPACTA_DATA.posts || []).map((post) => ({ type: 'post', id: post.id, title: post.subject || post.content || 'Publicação', post }));
      const users = (IMPACTA_DATA.users || []).map((user) => {
        const title = user.displayName || user.display_name || user.name || user.handle || 'Estudante';
        return {
          type: 'user', id: user.id, title,
          author: user.handle ? `@${String(user.handle).replace(/^@/, '')}` : '',
          meta: user.institutionName || user.institution || user.academicMajor || user.academic_major || '',
          followed: Boolean(user.followed), initials: user.initials || title.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase(),
          verified: Boolean(user.verified || user.isVerified || user.is_verified), avatarUrl: user.avatarUrl || null
        };
      });
      const communityData = IMPACTA_DATA.communities || {};
      const communities = (Array.isArray(communityData) ? communityData : [...(communityData.mine || []), ...(communityData.popular || [])])
        .filter((community, index, list) => community?.id && list.findIndex((item) => item.id === community.id) === index)
        .map((community) => ({
          type: 'community', id: community.id, title: community.name || community.title || 'Comunidade',
          meta: community.description || `${Number(community.memberCount || community.membersCount || 0)} membros`,
          joined: Boolean(community.joined), visibility: community.visibility || 'public',
          membershipStatus: community.membershipStatus || null
        }));
      if (this.type === 'post') return posts;
      if (this.type === 'user') return users;
      if (this.type === 'community') return communities;
      return [...posts, ...users, ...communities];
    },

    _showEmptySearch(container, query) {
      const results = container.querySelector('#search-results');
      const count = container.querySelector('#results-count');
      if (!results) return;
      if (query.length < 2) {
        const items = this._browseResults();
        if (count) { count.textContent = `${items.length} resultado${items.length === 1 ? '' : 's'}`; count.hidden = false; }
        const label = { post: 'publicações', user: 'pessoas', community: 'comunidades', all: 'conteúdos' }[this.type] || 'conteúdos';
        results.innerHTML = items.length
          ? `<div class="impacta-search-result-list">${items.map((item) => this._renderResult(item)).join('')}</div>`
          : renderEmptyState(`Ainda não há ${label}`, `Quando houver ${label} disponíveis, vão aparecer aqui.`);
        return;
      }
      if (count) count.textContent = 'A pesquisar…';
      results.innerHTML = renderEmptyState('A pesquisar…', '');
    },

    render() {
      return `<div class="page-content"><div class="search-bar impacta-search-bar"><button class="topbar__btn" type="button" data-action="go-back" aria-label="Voltar">${ICONS.arrowLeft}</button>
        <label class="search-input-wrap" style="flex:1">${ICONS.search}<input id="search-input" class="search-input" type="search" maxlength="120" autocomplete="off" aria-label="Pesquisar temas, pessoas e comunidades" placeholder="Pesquisar temas, pessoas e comunidades" value="${escapeHTML(this.query)}" /></label>
        <button class="search-clear impacta-search-clear" type="button" aria-label="Limpar pesquisa" title="Limpar pesquisa" hidden>×</button>
        <button id="search-filter-btn" class="search-filter-btn impacta-search-filter-trigger" type="button" aria-label="Filtrar resultados" title="Filtrar resultados">${ICONS.filter}</button>
        </div>
        <div class="search-results-header"><div class="impacta-results-heading"><h1>Resultados</h1><span class="impacta-results-count" id="results-count" aria-live="polite" ${this.query.length < 2 ? 'hidden' : ''}>${this.query.length >= 2 ? 'A pesquisar…' : ''}</span></div></div>
        <div class="tabs" role="tablist"><button class="tab-btn active" type="button" data-type="all">Tudo</button><button class="tab-btn" type="button" data-type="post">Publicações</button><button class="tab-btn" type="button" data-type="user">Pessoas</button><button class="tab-btn" type="button" data-type="community">Comunidades</button></div>
        <div id="search-results">${this.query.length >= 2 ? renderEmptyState('A pesquisar…', '') : renderEmptyState('Pesquisa na Impactaao', 'Escreve pelo menos duas letras para encontrar publicações, pessoas e comunidades.')}</div>
      </div>`;
    },

    afterRender(container) {
      this._syncTopicHeader(container);
      window.CommunityChatUI?.attach(container);
      if (this.showAllTopics && !this.query) {
        const topics = [...(IMPACTA_DATA.discover?.trending || [])]
          .sort((a, b) => (Number(b.posts) || 0) - (Number(a.posts) || 0)
            || String(a.label || '').localeCompare(String(b.label || ''), 'pt'));
        if (topics.length) {
          const directory = document.createElement('section');
          directory.className = 'search-topic-directory search-topic-directory--footer';
          directory.setAttribute('aria-labelledby', 'search-topic-directory-title');
          directory.innerHTML = `<header class="search-topic-directory__header"><h2 id="search-topic-directory-title">Tópicos em alta</h2><p>Hashtags mais usadas nas publicações da comunidade.</p></header>
            <div class="search-topic-directory__list">${topics.map((item, index) => {
              const count = Math.max(0, Math.trunc(Number(item.posts) || 0));
              const countLabel = count === 1 ? 'publicação' : 'publicações';
              const topicCategory = item.categories?.join(' · ') || item.category || 'Outros';
              return `
              <button class="desktop-trend-item" type="button" data-action="search-topic" data-query="${escapeHTML(item.label)}">
                <span class="desktop-trend-rank" aria-hidden="true">${String(index + 1).padStart(2, '0')}</span>
                <span class="desktop-trend-copy"><span class="desktop-trend-name">${escapeHTML(item.label)}</span>
                  <span class="desktop-trend-meta">${escapeHTML(topicCategory)} · ${count} ${countLabel}</span></span>
                <span class="desktop-trend-arrow" aria-hidden="true">&#8594;</span>
              </button>`;
            }).join('')}</div>`;
          const results = container.querySelector('#search-results');
          if (results?.parentElement) results.insertAdjacentElement('afterend', directory);
          else container.querySelector('.page-content')?.append(directory);
        }
        this.showAllTopics = false;
      }
      const input = container.querySelector('#search-input');
      const clearButton = container.querySelector('.impacta-search-clear');
      const syncClearButton = () => { if (clearButton) clearButton.hidden = !input?.value; };
      syncClearButton();
      container.querySelectorAll('[data-type]').forEach((button) => {
        const selected = button.dataset.type === this.type;
        button.classList.toggle('active', selected);
        button.setAttribute('aria-selected', String(selected));
        button.setAttribute('role', 'tab');
      });
      input?.addEventListener('input', () => {
        this.query = input.value.trim();
        this._syncTopicHeader(container);
        syncClearButton();
        clearTimeout(this.timer);
        if (this.query.length < 2) {
          this.topicResults = []; this.topicOffset = 0; this.topicHasMore = false;
          this._showEmptySearch(container, this.query);
          return;
        }
        const count = container.querySelector('#results-count');
        count.textContent = 'A pesquisar…';
        count.hidden = false;
        this.timer = setTimeout(() => void this._search(container), 250);
      });
      clearButton?.addEventListener('click', () => {
        if (!input) return;
        input.value = '';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.focus({ preventScroll: true });
      });
      container.querySelectorAll('[data-type]').forEach((button) => button.addEventListener('click', () => {
        this.type = button.dataset.type;
        container.querySelectorAll('[data-type]').forEach((item) => {
          const selected = item === button;
          item.classList.toggle('active', selected);
          item.setAttribute('aria-selected', String(selected));
        });
        void this._search(container);
      }));
      if (this.query.length >= 2) void this._search(container);
      else this._showEmptySearch(container, this.query);
      if (!this._topicTag(this.query)) window.requestAnimationFrame(() => input?.focus({ preventScroll: true }));
    },

    async _search(container, { append = false } = {}) {
      const query = this.query.trim();
      const topic = this._topicTag(query);
      const sequence = ++this.sequence;
      const resultsElement = container.querySelector('#search-results');
      if (!resultsElement) return;
      if (query.length < 2) {
        this._showEmptySearch(container, query);
        return;
      }
      if (topic && !append) { this.topicResults = []; this.topicOffset = 0; this.topicHasMore = false; }
      const offset = topic && append ? this.topicOffset : 0;
      try {
        const response = await window.ImpactaApi.search(query, topic ? { offset } : undefined);
        if (sequence !== this.sequence) return;
        const allResults = response.results || [];
        if (topic) {
          this.topicResults = append ? [...this.topicResults, ...allResults] : allResults;
          this.topicOffset = offset + allResults.length;
          this.topicHasMore = Boolean(response.hasMore);
          const count = `${this.topicResults.length}${this.topicHasMore ? '+' : ''} ${this.topicResults.length === 1 && !this.topicHasMore ? 'publicação' : 'publicações'}`;
          container.querySelector('#results-count').textContent = count;
          if (!this.topicResults.length) {
            resultsElement.innerHTML = renderEmptyState('Ainda não há publicações neste tópico', `Não encontrámos publicações associadas a ${topic}.`);
            return;
          }
          resultsElement.innerHTML = `<div class="impacta-topic-results-list">${this.topicResults.map((item) => this._renderResult(item)).join('')}</div>${this.topicHasMore ? '<button class="impacta-topic-load-more" type="button">Carregar mais publicações</button>' : ''}`;
          resultsElement.querySelector('.impacta-topic-load-more')?.addEventListener('click', (event) => {
            event.currentTarget.disabled = true;
            event.currentTarget.textContent = 'A carregar…';
            void this._search(container, { append: true });
          });
          return;
        }
        const results = this.type === 'all' ? allResults : allResults.filter((item) => item.type === this.type);
        container.querySelector('#results-count').textContent = `${results.length} resultado${results.length === 1 ? '' : 's'}`;
        resultsElement.innerHTML = results.length ? `<div class="impacta-search-result-list">${results.map((item) => this._renderResult(item)).join('')}</div>` : renderEmptyState('Não encontrámos resultados', 'Experimenta outra palavra ou escreve menos termos.');
      } catch (error) {
        if (sequence !== this.sequence) return;
        container.querySelector('#results-count').textContent = '';
        resultsElement.innerHTML = renderEmptyState('A pesquisa não ficou disponível', error.message);
      }
    },

    _renderResult(item) {
      if (item.type === 'post' && item.post) return window.FeedModule._renderPost(item.post);
      if (item.type === 'user') return `<article class="user-card"><div class="avatar avatar--md">${item.avatarUrl ? `<img src="${escapeHTML(item.avatarUrl)}" alt="" class="sidebar-avatar-img" />` : `<div class="avatar-placeholder">${escapeHTML(item.initials || item.title.slice(0, 1))}</div>`}</div>
        <div class="user-card__info"><button class="user-card__name user-card__profile-link" type="button" data-action="view-profile" data-user-id="${escapeHTML(item.id)}" data-user-name="${escapeHTML(item.title)}" data-user-handle="${escapeHTML(item.author || '')}" data-user-initials="${escapeHTML(item.initials || '')}" data-user-avatar="${escapeHTML(item.avatarUrl || '')}" data-user-verified="${Boolean(item.verified)}"><span data-translate-ignore>${escapeHTML(item.title)}</span> ${item.verified ? `<span class="profile-verified-badge" role="img" aria-label="Conta verificada">${ICONS.verified}</span>` : ''}</button><div class="user-card__uni">${escapeHTML(item.author || '')}${item.meta ? ` · ${escapeHTML(item.meta)}` : ''}</div></div>
        <button class="btn btn--sm ${item.followed ? 'btn--joined following' : 'btn--primary'}" type="button" data-action="follow-user" data-user-id="${escapeHTML(item.id)}">${item.followed ? 'A seguir' : 'Seguir'}</button></article>`;
      if (item.type === 'community') return `<article class="community-card"><div class="community-icon" aria-hidden="true">${escapeHTML(item.title.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase())}</div>
        <div class="community-card__info"><div class="community-card__name">${escapeHTML(item.title)}</div>
          ${item.institutionName ? `<div class="community-card__members">${escapeHTML(item.institutionName)}</div>` : ''}
          <span class="community-visibility-pill community-visibility-pill--${item.visibility === 'private' ? 'private' : 'public'}">${item.visibility === 'private' ? 'Privada · acesso após aprovação' : 'Aberta · adesão imediata'}</span>
          <div class="community-card__members">${escapeHTML(item.meta || '')}</div></div>
        <div class="community-card__actions">${item.joined ? `<button class="community-chat-open-btn" type="button" data-open-community-chat="${escapeHTML(item.id)}">Abrir chat</button>` : ''}
          <button class="btn btn--sm ${item.joined ? 'btn--joined' : item.membershipStatus === 'pending' ? 'community-join-pending' : 'btn--primary'}" type="button" data-action="join-community" data-community-id="${escapeHTML(item.id)}" data-membership-status="${item.membershipStatus || ''}">${item.joined ? 'Aderiste' : item.membershipStatus === 'pending' ? 'Verificar pedido' : 'Aderir'}</button></div></article>`;
      return '';
    }
  };
})();
