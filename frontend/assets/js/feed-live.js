(function () {
  'use strict';

  let feedVideoObserver = null;

  function hasActiveFeedFilters() {
    const filters = IMPACTA_DATA.currentUser?.feedFilters;
    return Boolean(filters?.categories?.length || (filters?.contentType && filters.contentType !== 'all'));
  }

  function observeFeedVideos(root) {
    if (!root?.querySelectorAll) return;
    const videos = Array.from(root.querySelectorAll('video[data-video-src]:not([data-video-loaded])'));
    if (!videos.length) return;
    const loadVideo = (video) => {
      if (video.dataset.videoLoaded) return;
      video.dataset.videoLoaded = 'true';
      video.preload = 'metadata';
      video.src = video.dataset.videoSrc;
      video.load();
      feedVideoObserver?.unobserve(video);
    };
    if (!('IntersectionObserver' in window)) {
      videos.forEach(loadVideo);
      return;
    }
    if (!feedVideoObserver) {
      feedVideoObserver = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) loadVideo(entry.target);
        });
      }, { rootMargin: '900px 0px', threshold: 0.01 });
    }
    videos.forEach((video) => feedVideoObserver.observe(video));
  }

  document.addEventListener('play', (event) => {
    if (!(event.target instanceof HTMLVideoElement)) return;
    document.querySelectorAll('video').forEach((video) => {
      if (video !== event.target && !video.paused) video.pause();
    });
  }, true);

  function formatPublicationDateTime(value) {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return '';
    const locale = window.I18n?.currentLang || document.documentElement.lang || 'pt-AO';
    return new Intl.DateTimeFormat(locale, {
      day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
    }).format(date);
  }
  function isRepeatedPublicationDate(label, date) {
    const value = String(label || '').trim();
    const match = value.match(/^(\d{1,2})[./-](\d{1,2})(?:[./-](\d{2,4}))?$/);
    if (!match || !(date instanceof Date) || !Number.isFinite(date.getTime())) return false;
    const day = Number(match[1]);
    const month = Number(match[2]);
    const year = match[3] ? Number(match[3]) : null;
    const fullYear = year === null ? null : (year < 100 ? 2000 + year : year);
    return day === date.getDate() && month === date.getMonth() + 1
      && (fullYear === null || fullYear === date.getFullYear());
  }
  window.formatPublicationDateTime = formatPublicationDateTime;
  function engagementScore(post) {
    return ['likes', 'comments', 'shares', 'materialDownloads', 'materialReaders', 'materialOfflineSaves']
      .reduce((total, key) => total + Math.max(0, Number(post?.[key] || 0)), 0);
  }

  const postImageViewer = {
    overlay: null,
    images: [],
    index: 0,
    previousFocus: null,

    init() {
      if (this.overlay) return;
      this.overlay = document.createElement('div');
      this.overlay.className = 'post-image-viewer';
      this.overlay.hidden = true;
      this.overlay.setAttribute('role', 'dialog');
      this.overlay.setAttribute('aria-modal', 'true');
      this.overlay.setAttribute('aria-label', 'Visualizar imagem');
      this.overlay.innerHTML = `<div class="post-image-viewer__stage">
        <button class="post-image-viewer__close" type="button" aria-label="Fechar imagem">${ICONS.close}</button>
        <button class="post-image-viewer__nav post-image-viewer__nav--prev" type="button" aria-label="Imagem anterior">${ICONS.arrowLeft}</button>
        <img class="post-image-viewer__image" alt="" />
        <button class="post-image-viewer__nav post-image-viewer__nav--next" type="button" aria-label="Próxima imagem"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg></button>
        <span class="post-image-viewer__count" aria-live="polite"></span>
      </div>`;
      document.body.appendChild(this.overlay);
      this.image = this.overlay.querySelector('.post-image-viewer__image');
      this.count = this.overlay.querySelector('.post-image-viewer__count');
      this.closeButton = this.overlay.querySelector('.post-image-viewer__close');
      this.overlay.addEventListener('click', (event) => {
        if (event.target === this.overlay || event.target.closest('.post-image-viewer__close')) this.close();
        else if (event.target.closest('.post-image-viewer__nav--prev')) this.show(this.index - 1);
        else if (event.target.closest('.post-image-viewer__nav--next')) this.show(this.index + 1);
      });
      this.overlay.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') { event.preventDefault(); this.close(); }
        else if (event.key === 'ArrowLeft' && this.images.length > 1) { event.preventDefault(); this.show(this.index - 1); }
        else if (event.key === 'ArrowRight' && this.images.length > 1) { event.preventDefault(); this.show(this.index + 1); }
      });
      let startX = null;
      const stage = this.overlay.querySelector('.post-image-viewer__stage');
      stage.addEventListener('pointerdown', (event) => { startX = event.clientX; });
      stage.addEventListener('pointerup', (event) => {
        if (startX === null || this.images.length < 2) return;
        const distance = event.clientX - startX;
        startX = null;
        if (Math.abs(distance) > 55) this.show(this.index + (distance < 0 ? 1 : -1));
      });
      stage.addEventListener('pointercancel', () => { startX = null; });
    },

    open(images, index, alt, trigger) {
      this.init();
      this.images = images.filter((url) => typeof url === 'string' && url);
      if (!this.images.length) return;
      this.alt = alt || 'Imagem da publicação';
      this.previousFocus = trigger || document.activeElement;
      this.gallery = trigger?.closest('[data-media-carousel]') || null;
      this.overlay.hidden = false;
      document.body.classList.add('post-image-viewer-open');
      this.show(index);
      this.closeButton.focus();
    },

    show(index) {
      if (!this.images.length) return;
      this.index = (index + this.images.length) % this.images.length;
      this.image.src = this.images[this.index];
      this.image.alt = `${this.alt} (${this.index + 1} de ${this.images.length})`;
      this.count.textContent = this.images.length > 1 ? `${this.index + 1} / ${this.images.length}` : '';
      this.overlay.querySelector('.post-image-viewer__nav--prev').hidden = this.images.length < 2;
      this.overlay.querySelector('.post-image-viewer__nav--next').hidden = this.images.length < 2;
    },

    close() {
      if (!this.overlay || this.overlay.hidden) return;
      if (this.gallery && window.FeedModule?._setCarouselSlide) {
        window.FeedModule._setCarouselSlide(this.gallery, this.index);
        this.previousFocus = this.gallery.querySelector(`[data-image-index="${this.index}"]`) || this.previousFocus;
      }
      this.overlay.hidden = true;
      this.image.removeAttribute('src');
      document.body.classList.remove('post-image-viewer-open');
      this.previousFocus?.focus?.();
    }
  };

  window.ImpactaPostImageViewer = postImageViewer;
  let postMediaEventsBound = false;

  function formatMaterialSize(value) {
    const bytes = Number(value || 0);
    if (!bytes) return 'Ficheiro de estudo';
    if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  window.FeedModule = {
    _topEngagedRequest: 0,
    _topEngagedSwapTimer: null,
    _topEngagedSwapObserver: null,
    _topEngagedSwapCleanup: null,
    _topEngagedSwapStep: 0,
    render() {
      const user = IMPACTA_DATA.currentUser;
      return `<div class="page-content feed-page">
        <header class="feed-intro"><div><h1>A tua comunidade</h1><p>Partilha ideias e acompanha o que se aprende por aqui.</p></div>
          <div class="feed-intro__actions">
          <button class="feed-intro__explore" type="button" data-action="go-search">${ICONS.search}<span>Explorar conteúdos</span></button>
          </div>
        </header>
        ${this._renderTopEngaged()}
        ${this._renderTabs()}
        <div class="create-post"><div class="avatar avatar--sm">${user.avatarUrl ? `<img src="${escapeHTML(user.avatarUrl)}" alt="" />` : `<div class="avatar-placeholder">${escapeHTML(user.initials)}</div>`}</div>
          <button class="create-post__input" type="button" data-action="open-create-post">Escreve uma publicação para a comunidade…</button>
          <div class="create-post__actions"><button class="create-post__action" type="button" data-action="open-create-post" aria-label="Nova publicação">${ICONS.plus}</button></div>
        </div>
        <div id="feed-list">${IMPACTA_DATA.posts.length ? IMPACTA_DATA.posts.map((post) => this._renderPost(post)).join('') : renderEmptyState(
          hasActiveFeedFilters() ? 'Ainda não há publicações para estes filtros' : 'Ainda não há publicações',
          hasActiveFeedFilters() ? 'Experimenta ajustar os critérios nas definições do Feed.' : 'Quando alguém partilhar uma ideia ou material, vai aparecer aqui.'
        )}</div>
      </div>`;
    },

    afterRender(container) {
      observeFeedVideos(container);
      container.dataset.feedTab = 'foryou';
      container.querySelectorAll('.feed-tabs [data-tab]').forEach((button) => button.addEventListener('click', () => {
        container.querySelectorAll('.feed-tabs [data-tab]').forEach((tab) => { tab.classList.remove('active'); tab.setAttribute('aria-selected', 'false'); });
        button.classList.add('active');
        button.setAttribute('aria-selected', 'true');
        container.dataset.feedTab = button.dataset.tab;
        void this._refreshFeed(container, button.dataset.tab);
        void this.refreshTopEngaged(container);
      }));
      container.addEventListener('click', (event) => {
        const button = event.target.closest('[data-top-engaged-post]');
        if (button && container.contains(button)) void this._openTopEngagedPost(container, button.dataset.topEngagedPost);
      });
      this._setupTopEngagedSwap(container);
      void this.refreshTopEngaged(container);
    },

    _renderTopEngaged() {
      const posts = IMPACTA_DATA.discover?.topEngagedPosts || [];
      const cards = posts.slice(0, 5).map((post, index) => {
        const score = engagementScore(post);
        const authorAvatar = post.userAvatarUrl
          ? `<img src="${escapeHTML(post.userAvatarUrl)}" alt="" loading="lazy" />`
          : `<span class="avatar-placeholder">${escapeHTML(post.userInitials || '?')}</span>`;
        const authorName = String(post.userName || '').trim().replace(/\s+/g, ' ') || 'Membro da comunidade';
        const nameParts = authorName.split(' ').filter(Boolean);
        const compactAuthorName = post.userName && nameParts.length > 1
          ? `${Array.from(nameParts[0])[0].toLocaleUpperCase(window.I18n?.currentLang || 'pt-AO')}.${nameParts[nameParts.length - 1].toLocaleUpperCase(window.I18n?.currentLang || 'pt-AO')}`
          : authorName;
        return `<li><button class="feed-top-engaged__item" type="button" data-top-engaged-post="${escapeHTML(post.id)}" aria-label="Abrir publicação de ${escapeHTML(authorName)}, posição ${index + 1}, ${formatCount(score)} ${score === 1 ? 'interação' : 'interações'}">
          <span class="feed-top-engaged__rank">${String(index + 1).padStart(2, '0')}</span><span class="feed-top-engaged__copy"><strong><span class="feed-top-engaged__avatar">${authorAvatar}</span><span class="feed-top-engaged__author-name feed-top-engaged__author-name--desktop">${escapeHTML(compactAuthorName)}</span><span class="feed-top-engaged__author-name feed-top-engaged__author-name--mobile">${escapeHTML(authorName)}</span>${post.verified ? `<span class="profile-verified-badge" role="img" aria-label="Conta verificada">${ICONS.verified}</span>` : ''}</strong></span><span class="feed-top-engaged__score"><b>${formatCount(score)}</b><small>${score === 1 ? 'interação' : 'interações'}</small></span>
        </button></li>`;
      }).join('');
      return `<section class="feed-top-engaged" aria-labelledby="feed-top-engaged-title">
        <header class="feed-top-engaged__header"><h2 id="feed-top-engaged-title">Publicações em alta</h2></header>
        ${cards ? `<ol class="feed-top-engaged__list" data-card-count="${Math.min(posts.length, 5)}">${cards}</ol>` : '<p class="feed-top-engaged__empty">Ainda não há publicações com interações suficientes para o ranking.</p>'}
      </section>`;
    },

    async refreshTopEngaged(container = document.querySelector('#page-home')) {
      if (!window.ImpactaApi?.topEngaged) return;
      const requestId = ++this._topEngagedRequest;
      try {
        const response = await window.ImpactaApi.topEngaged();
        if (requestId !== this._topEngagedRequest) return;
        IMPACTA_DATA.discover = IMPACTA_DATA.discover || {};
        IMPACTA_DATA.discover.topEngagedPosts = response.posts || [];
        if (!container?.isConnected) return;
        const section = container.querySelector('.feed-top-engaged');
        if (section) section.outerHTML = this._renderTopEngaged();
        else container.querySelector('.feed-intro')?.insertAdjacentHTML('afterend', this._renderTopEngaged());
        this._setupTopEngagedSwap(container);
      } catch (_) {
        // Mantém a classificação dos dados iniciais caso a actualização falhe.
      }
    },

    _stopTopEngagedSwap() {
      window.clearTimeout(this._topEngagedSwapTimer);
      this._topEngagedSwapTimer = null;
      this._topEngagedSwapObserver?.disconnect();
      this._topEngagedSwapObserver = null;
      this._topEngagedSwapCleanup?.();
      this._topEngagedSwapCleanup = null;
    },

    _setupTopEngagedSwap(container) {
      this._stopTopEngagedSwap();
      const list = container.querySelector('.feed-top-engaged__list');
      const motionPreference = window.matchMedia?.('(prefers-reduced-motion: reduce)');
      if (!list || list.children.length < 2 || motionPreference?.matches ||
          !('IntersectionObserver' in window) || typeof Element.prototype.animate !== 'function') return;

      let isVisible = false;
      const pause = () => {
        window.clearTimeout(this._topEngagedSwapTimer);
        this._topEngagedSwapTimer = null;
      };
      const schedule = (delay = 4200) => {
        pause();
        if (isVisible && !document.hidden && !motionPreference?.matches) {
          this._topEngagedSwapTimer = window.setTimeout(swapNext, delay);
        }
      };
      const swapNext = () => {
        if (!isVisible || document.hidden || motionPreference?.matches) return;
        if (list.matches(':hover, :focus-within')) return schedule(900);
        const cards = Array.from(list.children);
        if (cards.length < 2) return;
        const before = new Map(cards.map((card) => [card, card.getBoundingClientRect()]));
        list.append(cards[0]);
        Array.from(list.children).forEach((card) => {
          const previous = before.get(card);
          const after = card.getBoundingClientRect();
          const x = previous.left - after.left;
          const y = previous.top - after.top;
          if (x || y) card.animate(
            [{ transform: `translate(${x}px, ${y}px)` }, { transform: 'translate(0, 0)' }],
            { duration: 850, easing: 'cubic-bezier(.2,.75,.25,1)' }
          );
        });
        schedule();
      };
      const observer = new IntersectionObserver(([entry]) => {
        isVisible = entry.isIntersecting;
        if (isVisible) schedule(1600);
        else pause();
      }, { threshold: 0.2 });
      observer.observe(list);
      this._topEngagedSwapObserver = observer;
      const onPointerEnter = pause;
      const onPointerLeave = () => schedule(900);
      const onFocusIn = pause;
      const onFocusOut = () => schedule(900);
      const onVisibilityChange = () => document.hidden ? pause() : schedule(900);
      const onMotionChange = (event) => event.matches ? pause() : schedule(900);
      list.addEventListener('pointerenter', onPointerEnter);
      list.addEventListener('pointerleave', onPointerLeave);
      list.addEventListener('focusin', onFocusIn);
      list.addEventListener('focusout', onFocusOut);
      document.addEventListener('visibilitychange', onVisibilityChange);
      motionPreference?.addEventListener?.('change', onMotionChange);
      this._topEngagedSwapCleanup = () => {
        list.removeEventListener('pointerenter', onPointerEnter);
        list.removeEventListener('pointerleave', onPointerLeave);
        list.removeEventListener('focusin', onFocusIn);
        list.removeEventListener('focusout', onFocusOut);
        document.removeEventListener('visibilitychange', onVisibilityChange);
        motionPreference?.removeEventListener?.('change', onMotionChange);
      };
    },

    syncEngagement() {
      const container = document.querySelector('#page-home');
      const list = container?.querySelector('#feed-list');
      if (list && container.dataset.feedTab !== 'latest') {
        const cards = Array.from(list.children).filter((item) => item.matches('.post-card'));
        cards.sort((left, right) => {
          const leftPost = IMPACTA_DATA.posts.find((post) => post.id === left.dataset.postId);
          const rightPost = IMPACTA_DATA.posts.find((post) => post.id === right.dataset.postId);
          return engagementScore(rightPost) - engagementScore(leftPost) ||
            new Date(rightPost?.createdAt || 0) - new Date(leftPost?.createdAt || 0);
        }).forEach((card) => list.appendChild(card));
      }
      void this.refreshTopEngaged(container);
    },

    async _openTopEngagedPost(container, postId) {
      const list = container.querySelector('#feed-list');
      if (!list || !postId) return;
      let card = Array.from(list.querySelectorAll('[data-post-id]')).find((item) => item.dataset.postId === postId);
      if (!card) {
        try {
          const response = await window.ImpactaApi.post(postId);
          if (!response?.post) return;
          if (!IMPACTA_DATA.posts.some((post) => post.id === response.post.id)) IMPACTA_DATA.posts.push(response.post);
          list.insertAdjacentHTML('beforeend', this._renderPost(response.post));
          observeFeedVideos(list);
          card = Array.from(list.querySelectorAll('[data-post-id]')).find((item) => item.dataset.postId === postId);
        } catch (error) {
          window.Toast?.error(error.message || 'Não foi possível abrir esta publicação.');
          return;
        }
      }
      card?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      card?.setAttribute('tabindex', '-1');
      card?.focus({ preventScroll: true });
    },

    _renderTabs() {
      return `<div class="feed-tabs-row"><div class="tabs feed-tabs" role="tablist" aria-label="Filtrar publicações">
        <button class="tab-btn active" type="button" role="tab" aria-selected="true" data-tab="foryou">Para ti</button>
        <button class="tab-btn" type="button" role="tab" aria-selected="false" data-tab="following">A seguir</button>
        <button class="tab-btn" type="button" role="tab" aria-selected="false" data-tab="popular">Populares</button>
        <button class="tab-btn" type="button" role="tab" aria-selected="false" data-tab="latest">Recentes</button>
      </div><div class="feed-tabs-actions"><button class="feed-filters-button" type="button" data-action="open-feed-filters" aria-label="Personalizar o conteúdo do Feed e dos Vídeos curtos" title="Personalizar o conteúdo do Feed e dos Vídeos curtos"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5h16l-6.2 7.1v5.2l-3.6 1.8v-7L4 5Z"/></svg><span>Filtros</span></button><button class="feed-library-shortcut" type="button" data-material-action="library" aria-label="Abrir biblioteca offline"><span>Biblioteca offline</span><b data-offline-library-count hidden>0</b></button></div></div>`;
    },

    async _refreshFeed(container, tab, replaceCache = false) {
      const list = container.querySelector('#feed-list');
      if (!list) return;
      container.dataset.feedTab = tab;
      list.innerHTML = renderEmptyState('A carregar publicações', '');
      try {
        const response = await window.ImpactaApi.feed(tab);
        const received = response.posts || [];
        if (replaceCache) IMPACTA_DATA.posts = received;
        received.forEach((post) => {
          const index = IMPACTA_DATA.posts.findIndex((item) => item.id === post.id);
          if (index < 0) IMPACTA_DATA.posts.push(post);
          else IMPACTA_DATA.posts[index] = { ...IMPACTA_DATA.posts[index], ...post };
        });
        const hasFeedFilters = hasActiveFeedFilters();
        list.innerHTML = received.length ? received.map((post) => this._renderPost(post)).join('') : renderEmptyState(
          tab === 'following' ? 'Ainda não acompanhas ninguém' : hasFeedFilters ? 'Ainda não há publicações para estes filtros' : 'Ainda não há publicações',
          tab === 'following' ? 'Segue colegas para veres aqui o que partilham.' : hasFeedFilters ? 'Experimenta ajustar os critérios nas definições do Feed.' : 'As publicações novas vão aparecer aqui.'
        );
        observeFeedVideos(list);
        } catch (error) {
        list.innerHTML = renderEmptyState('Não foi possível carregar as publicações', error.message);
      }
    },

    async refreshForFilters() {
      const container = document.querySelector('#page-home');
      if (container) {
        await this._refreshFeed(container, container.dataset.feedTab || 'foryou', true);
        await this.refreshTopEngaged(container);
        return;
      }
      try {
        const [feed, top] = await Promise.all([window.ImpactaApi.feed('foryou'), window.ImpactaApi.topEngaged()]);
        IMPACTA_DATA.posts = feed.posts || [];
        IMPACTA_DATA.discover = IMPACTA_DATA.discover || {};
        IMPACTA_DATA.discover.topEngagedPosts = top.posts || [];
      } catch (_) {
        // A próxima abertura do Feed voltará a pedir os dados à API.
      }
    },

    _renderPost(post) {
      const avatar = post.userAvatarUrl
        ? `<img src="${escapeHTML(post.userAvatarUrl)}" alt="" class="sidebar-avatar-img" />`
        : `<div class="avatar-placeholder">${escapeHTML(post.userInitials)}</div>`;
      const isOnline = post.userOnline === true || post.userId === IMPACTA_DATA.currentUser?.id;
      const publishedDate = post.createdAt ? new Date(post.createdAt) : null;
      const hasPublishedDate = publishedDate && Number.isFinite(publishedDate.getTime());
      const publishedDateTime = hasPublishedDate ? publishedDate.toISOString() : '';
      const publishedLabel = hasPublishedDate ? formatPublicationDateTime(publishedDate) : '';
      const showRelativeTime = post.time && !(hasPublishedDate && isRepeatedPublicationDate(post.time, publishedDate));
      const isOwn = String(post.userId) === String(IMPACTA_DATA.currentUser?.id || '');
      return `<article class="post-card" data-post-id="${escapeHTML(post.id)}" data-author-id="${escapeHTML(post.userId)}" data-author-name="${escapeHTML(post.userName)}" data-author-handle="${escapeHTML(post.handle || '')}" data-is-own="${isOwn}">
        <div class="post-card__header"><div class="post-card__user">
          <button class="post-card__avatar-link" type="button" data-action="view-profile" data-user-id="${escapeHTML(post.userId)}" aria-label="Ver perfil de ${escapeHTML(post.userName)}">
            <span class="avatar avatar--md">${avatar}</span>${isOnline ? '<span class="avatar-status avatar-status--online" title="Online agora" aria-label="Online agora"></span>' : ''}
          </button>
          <div class="post-card__user-info">
            <button class="post-card__user-name" type="button" data-action="view-profile" data-user-id="${escapeHTML(post.userId)}">
              <span>${escapeHTML(post.userName)}</span>${post.verified ? `<span class="profile-verified-badge" role="img" aria-label="Conta verificada">${ICONS.verified}</span>` : ''}
            </button>
            <div class="post-card__user-meta">
              ${post.userFaculty ? `<span>${escapeHTML(post.userFaculty)}</span>` : ''}
              ${hasPublishedDate ? `<time class="post-card__published-at" datetime="${publishedDateTime}">${escapeHTML(publishedLabel)}</time>` : ''}
              ${showRelativeTime ? `<span class="post-card__relative-time">${escapeHTML(post.time)}</span>` : ''}
            </div>
          </div></div><button type="button" class="post-card__more" aria-label="Opções da publicação" title="Opções da publicação">⋮</button></div>
        ${post.sharedFrom ? this._renderSharedPost(post.sharedFrom) : ''}
        ${post.content ? `<p class="post-card__content" data-post-content>${escapeHTML(post.content).replace(/\n/g, '<br>')}</p>` : ''}
        ${post.hashtags?.length ? `<div class="post-card__hashtags" data-post-hashtags>${post.hashtags.map((tag) => `<span class="hashtag">${escapeHTML(tag)}</span>`).join('')}</div>` : ''}
        ${post.sharedFrom ? '' : this._renderMedia(post)}
        <div class="post-card__actions"><button class="post-action post-action--like ${post.liked ? 'liked' : ''}" data-action="like-post" aria-label="Gostar">${post.liked ? ICONS.heartFill : ICONS.heart}<span class="action-count">${formatCount(Number(post.likes || 0))}</span></button>
          <button class="post-action" data-action="comment-post" aria-label="Comentar">${ICONS.comment}<span class="action-count">${formatCount(Number(post.comments || 0))}</span></button>
          <button class="post-action" data-action="share-post" aria-label="Partilhar">${ICONS.share}<span class="action-count">${formatCount(Number(post.shares || 0))}</span></button><span class="post-action--spacer"></span>
          <button class="post-action post-action--bookmark ${post.saved ? 'saved' : ''}" data-action="save-post" aria-label="${post.saved ? 'Retirar dos guardados' : 'Guardar'}">${post.saved ? ICONS.bookmarkFill : ICONS.bookmark}</button></div>
      </article>`;
    },

    _renderSharedPost(source) {
      const published = source.createdAt ? new Date(source.createdAt) : null;
      const publishedLabel = published && Number.isFinite(published.getTime()) ? formatPublicationDateTime(published) : '';
      const avatar = source.avatarUrl
        ? `<img src="${escapeHTML(source.avatarUrl)}" alt="" class="sidebar-avatar-img" />`
        : `<div class="avatar-placeholder">${escapeHTML(source.initials || '')}</div>`;
      return `<div class="post-card__shared-wrap"><p class="post-card__shared-label">↻ Partilhou esta publicação</p>
        <article class="post-card__shared" data-post-id="${escapeHTML(source.id)}" data-author-id="${escapeHTML(source.userId || '')}">
          <header class="post-card__shared-header"><span class="avatar avatar--sm">${avatar}</span><div><strong>${escapeHTML(source.userName || 'Membro da comunidade')}${source.verified ? `<span class="profile-verified-badge" role="img" aria-label="Conta verificada">${ICONS.verified}</span>` : ''}</strong>
            ${source.faculty ? `<span>${escapeHTML(source.faculty)}</span>` : ''}</div>${publishedLabel ? `<time datetime="${escapeHTML(published?.toISOString() || '')}">${escapeHTML(publishedLabel)}</time>` : ''}</header>
          ${source.content ? `<p class="post-card__content">${escapeHTML(source.content).replace(/\n/g, '<br>')}</p>` : ''}
          ${source.mediaUrl || source.mediaItems?.length ? this._renderMedia(source) : ''}
        </article></div>`;
    },

    _bindMedia(container) {
      if (postMediaEventsBound) return;
      postMediaEventsBound = true;
      let ignoreImageClickUntil = 0;
      container.addEventListener('click', (event) => {
        if (Date.now() < ignoreImageClickUntil && event.target.closest('[data-image-view]')) {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        const imageButton = event.target.closest('[data-image-view]');
        if (imageButton && container.contains(imageButton)) {
          const gallery = imageButton.closest('[data-media-carousel]');
          let images = [];
          try { images = JSON.parse(gallery?.dataset.imageList || '[]'); } catch (_) {}
          window.ImpactaPostImageViewer.open(images, Number(imageButton.dataset.imageIndex || 0), imageButton.querySelector('img')?.alt, imageButton);
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        const control = event.target.closest('[data-carousel-step], [data-carousel-index]');
        if (!control || !container.contains(control)) return;
        const gallery = control.closest('[data-media-carousel]');
        if (!gallery) return;
        const current = Number(gallery.dataset.currentIndex || 0);
        const next = control.hasAttribute('data-carousel-index')
          ? Number(control.dataset.carouselIndex)
          : current + Number(control.dataset.carouselStep || 0);
        this._setCarouselSlide(gallery, next);
        event.preventDefault();
        event.stopPropagation();
      });
      let swipeStart = null;
      container.addEventListener('pointerdown', (event) => {
        const gallery = event.target.closest('[data-media-carousel]');
        if (!gallery || gallery.querySelectorAll('[data-image-view]').length < 2 || event.target.closest('[data-carousel-step], [data-carousel-index]')) return;
        swipeStart = { x: event.clientX, gallery };
      });
      container.addEventListener('pointerup', (event) => {
        if (!swipeStart || !container.contains(swipeStart.gallery)) return;
        const distance = event.clientX - swipeStart.x;
        const gallery = swipeStart.gallery;
        swipeStart = null;
        if (Math.abs(distance) > 55) {
          ignoreImageClickUntil = Date.now() + 450;
          this._setCarouselSlide(gallery, Number(gallery.dataset.currentIndex || 0) + (distance < 0 ? 1 : -1));
        }
      });
      container.addEventListener('pointercancel', () => { swipeStart = null; });
    },

    _setCarouselSlide(gallery, index) {
      const slides = Array.from(gallery.querySelectorAll('[data-image-view]'));
      if (!slides.length) return;
      const current = (index + slides.length) % slides.length;
      gallery.dataset.currentIndex = String(current);
      slides.forEach((slide, slideIndex) => {
        slide.hidden = slideIndex !== current;
        slide.classList.toggle('is-current', slideIndex === current);
      });
      const count = gallery.querySelector('[data-carousel-count]');
      if (count) count.textContent = `${current + 1} / ${slides.length}`;
      gallery.querySelectorAll('[data-carousel-index]').forEach((dot, dotIndex) => {
        dot.classList.toggle('is-active', dotIndex === current);
        dot.setAttribute('aria-current', dotIndex === current ? 'true' : 'false');
      });
    },

    _renderImageGallery(images, postId) {
      const urls = images.map((image) => image.url);
      const imageList = escapeHTML(JSON.stringify(urls));
      const isCarousel = images.length > 1;
      return `<div class="post-card__media${isCarousel ? ' post-image-carousel' : ''}" data-media-carousel data-current-index="0" data-image-list="${imageList}" aria-roledescription="${isCarousel ? 'carrossel' : 'imagem'}">
        <div class="post-image-carousel__track">${images.map((image, index) => `<button class="post-image-carousel__slide${index ? '' : ' is-current'}" type="button" data-image-view data-image-index="${index}" aria-label="Ampliar imagem ${index + 1} de ${images.length}" ${index ? 'hidden' : ''}>
          <img src="${escapeHTML(image.url)}" alt="Imagem ${index + 1} da publicação ${escapeHTML(postId || '')}" loading="lazy" />
        </button>`).join('')}</div>
        ${isCarousel ? `<button class="post-image-carousel__arrow post-image-carousel__arrow--prev" type="button" data-carousel-step="-1" aria-label="Imagem anterior">${ICONS.arrowLeft}</button>
          <button class="post-image-carousel__arrow post-image-carousel__arrow--next" type="button" data-carousel-step="1" aria-label="Próxima imagem"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg></button>
          <span class="post-image-carousel__count" data-carousel-count aria-live="polite">1 / ${images.length}</span>
          <div class="post-image-carousel__dots" role="group" aria-label="Escolher imagem">${images.map((_, index) => `<button type="button" data-carousel-index="${index}" class="${index ? '' : 'is-active'}" aria-current="${index ? 'false' : 'true'}" aria-label="Imagem ${index + 1} de ${images.length}"></button>`).join('')}</div>` : ''}
      </div>`;
    },

    _renderMedia(post) {
      const readyImages = (Array.isArray(post.mediaItems) ? post.mediaItems : [])
        .filter((item) => item.status === 'ready' && String(item.mimeType || '').startsWith('image/') && item.url)
        .map((item) => ({ url: item.url }));
      if (post.mediaType === 'image' && readyImages.length) return this._renderImageGallery(readyImages, post.id);
      if (post.mediaStatus === 'quarantined' || post.mediaPending) {
        const kind = post.mediaType === 'video' ? 'vídeo' : post.mediaType === 'audio' ? 'áudio' : post.mediaType === 'image' ? 'imagem' : 'ficheiro';
        return `<div class="post-media-processing" role="status"><span class="post-media-processing__spinner" aria-hidden="true"></span><span><strong>A preparar o ${kind}</strong><small>Fica disponível nesta publicação assim que terminar.</small></span></div>`;
      }
      if (post.mediaStatus === 'rejected') {
        return '<div class="post-media-processing post-media-processing--error" role="status"><span aria-hidden="true">!</span><span><strong>Não foi possível validar o anexo</strong><small>Edita a publicação e escolhe outro ficheiro.</small></span></div>';
      }
      if (!post.mediaUrl) return '';
      const url = escapeHTML(post.mediaUrl);
      if (post.mediaType === 'image') return this._renderImageGallery([{ url: post.mediaUrl }], post.id);
      if (post.mediaType === 'video') {
        const mediaId = post.mediaAssetId || (post.mediaItems || []).find((item) => String(item.mimeType || '').startsWith('video/'))?.id;
        const posterPath = mediaId ? `/api/media/${encodeURIComponent(mediaId)}/poster` : '';
        const posterUrl = posterPath ? (window.ImpactaApi?.mediaUrl?.(posterPath) || posterPath) : '';
        return `<div class="post-video-card"><video data-video-src="${url}"${posterUrl ? ` poster="${escapeHTML(posterUrl)}"` : ''} controls playsinline preload="none" aria-label="Vídeo da publicação" style="width:100%;border-radius:14px;"></video></div>`;
      }
      if (post.mediaType === 'audio') return `<div class="post-card__audio"><audio src="${url}" controls preload="metadata"></audio></div>`;
      if (post.mediaType === 'document' && post.mediaAssetId) {
        const filename = post.mediaName || 'Material de estudo.pdf';
        const extension = /\.epub$/i.test(filename) || post.mediaMimeType === 'application/epub+zip' ? 'EPUB' : 'PDF';
        const isPdf = extension === 'PDF';
        const userId = IMPACTA_DATA.currentUser?.id || '';
        const materialNote = isPdf ? '' : 'E-book pronto para guardar e ler no teu dispositivo';
        return `<section class="post-doc-card material-card" data-material-card data-material-post-id="${escapeHTML(post.id)}" data-material-id="${escapeHTML(post.mediaAssetId)}" data-material-user-id="${escapeHTML(userId)}" data-material-name="${escapeHTML(filename)}" data-material-format="${extension}" data-material-url="${url}">
          <div class="material-card__top"><div class="post-doc-badge material-card__badge"><span class="post-doc-type-tag">${extension}</span></div>
            <div class="post-doc-info"><strong class="post-doc-title">${escapeHTML(filename)}</strong><p class="post-doc-subtitle">Material de estudo · ${formatMaterialSize(post.mediaSizeBytes)}</p>
              <div class="material-card__stats" aria-label="Estatísticas do material"><span><b data-material-readers>${formatCount(post.materialReaders || 0)}</b> ${Number(post.materialReaders || 0) === 1 ? 'leitura' : 'leituras'}</span><i></i><span><b data-material-downloads>${formatCount(post.materialDownloads || 0)}</b> ${Number(post.materialDownloads || 0) === 1 ? 'download' : 'downloads'}</span></div>
            </div>
          </div>
          <div class="material-card__actions${isPdf ? ' material-card__actions--pdf' : ''}">
            ${isPdf ? '' : `<button class="material-action material-action--read" type="button" data-material-action="read" data-external-reader="true">Abrir e-book</button>`}
            <button class="material-action material-action--offline" type="button" data-material-action="offline"><span data-offline-label>Guardar offline</span></button>
            <button class="material-action material-action--download" type="button" data-material-action="download">Transferir</button>
          </div>
          ${materialNote ? `<p class="material-card__note">${materialNote}</p>` : ''}
        </section>`;
      }
      return `<div class="post-doc-card"><div class="post-doc-info"><strong>${escapeHTML(post.mediaName || 'Ficheiro partilhado')}</strong><p>Ficheiro anexado a esta publicação.</p></div><a class="btn-doc-download" href="${url}" target="_blank" rel="noopener">Abrir ficheiro</a></div>`;
    }
  };
  window.FeedModule._bindMedia(document);
  window.addEventListener('impacta:feed-filters-changed', () => {
    void window.FeedModule.refreshForFilters();
  });
})();
