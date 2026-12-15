/* Catálogo e leitor modal de vídeos curtos da Impactaao. */
(function () {
  'use strict';
  window.ReelsModule = {
    nextOffset: 0, activeIndex: -1, modal: null, previousFocus: null, notesWasPlaying: false,
    previousBodyOverflow: '', previewObserver: null, loadingMore: false, playbackGuardInstalled: false,

    render() {
      return this._renderCatalog(Array.isArray(IMPACTA_DATA.reels) ? IMPACTA_DATA.reels : []);
    },

    afterRender(container) {
      if (!container) return;
      this.nextOffset = (IMPACTA_DATA.reels || []).length;
      this._installPlaybackGuard();
      this._observePreviews(container);
      if (container.dataset.reelCatalogBound) return;
      container.dataset.reelCatalogBound = 'true';
      container.addEventListener('click', (event) => {
        const choice = event.target.closest('[data-reel-choice]');
        if (choice) { this._openPlayer(choice.dataset.postId, choice); return; }
        const more = event.target.closest('[data-reels-load-more]');
        if (more) void this._loadMore(container, more);
      });
    },

    _renderCatalog(reels) {
      const cards = reels.map((post, index) => this._renderPickerCard(post, index)).join('');
      return [
        '<section class="reels-catalog" aria-labelledby="reels-page-title"><div class="reels-picker">',
        '<header class="reels-picker-header"><div><h1 id="reels-page-title">Vídeos curtos</h1><p>Escolhe um vídeo para assistir.</p></div>',
        '<div class="reels-picker-header__actions" style="display:flex;align-items:center;justify-content:flex-end;flex-wrap:wrap;gap:12px;"><button type="button" class="feed-filters-button" data-action="open-feed-filters" aria-label="Personalizar o conteúdo do Feed e dos Vídeos curtos"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5h16l-6.2 7.1v5.2l-3.6 1.8v-7L4 5Z"/></svg><span>Filtros</span></button><span class="reels-loaded-count" data-reels-loaded-count>', reels.length, ' vídeos</span></div></header>',
        reels.length ? '<div class="reels-picker-grid" id="reels-picker-grid">' + cards + '</div>' :
          `<div class="reels-empty-state" role="status"><span class="reels-empty-icon">▶</span><h2>${this._hasActiveFeedFilters() ? 'Nenhum vídeo corresponde aos filtros' : 'Ainda não há vídeos curtos'}</h2><p>${this._hasActiveFeedFilters() ? 'Ajusta os critérios nas definições para ver mais vídeos.' : 'Os vídeos partilhados pela comunidade vão aparecer aqui.'}</p></div>`,
        '<p class="reels-load-status" data-reels-load-status hidden></p>',
        IMPACTA_DATA.reelsHasMore ? '<button type="button" class="reels-load-more" data-reels-load-more>Carregar mais vídeos</button>' : '',
        '</div></section>'
      ].join('');
    },

    _hasActiveFeedFilters() {
      const filters = IMPACTA_DATA.currentUser?.feedFilters;
      return Boolean(filters?.categories?.length || (filters?.contentType && filters.contentType !== 'all'));
    },

    _renderPickerCard(post, index) {
      const id = escapeHTML(post.id), url = this._videoUrl(post);
      const name = escapeHTML(post.userName || 'Utilizador');
      const description = escapeHTML(post.content || post.subjectArea || 'Vídeo curto partilhado pela comunidade');
      const avatar = post.userAvatarUrl
        ? '<img src="' + escapeHTML(post.userAvatarUrl) + '" alt="" loading="lazy">'
        : '<span>' + escapeHTML(post.userInitials || '▶') + '</span>';
      const videoMedia = (post.mediaItems || []).find((media) => String(media.mimeType || '').startsWith('video/') && media.id);
      const mediaId = videoMedia?.id || post.mediaAssetId || String(post.mediaUrl || '').match(/\/api\/media\/([^/?#]+)/)?.[1];
      const posterPath = mediaId ? `/api/media/${encodeURIComponent(mediaId)}/poster` : '';
      const posterUrl = posterPath && typeof window.ImpactaApi?.mediaUrl === 'function'
        ? window.ImpactaApi.mediaUrl(posterPath) : '';
      const preview = posterUrl
        ? '<img class="reel-choice-poster" data-preview-src="' + escapeHTML(posterUrl) + '" data-video-fallback="' + escapeHTML(url) + '" alt="" loading="lazy" decoding="async" aria-hidden="true">'
        : url ? '<video class="reel-choice-video" data-preview-src="' + escapeHTML(url) + '" muted playsinline preload="none" aria-hidden="true"></video>' : '';
      return [
        '<button type="button" class="reel-choice" data-reel-choice data-post-id="', id, '" aria-label="Assistir ao vídeo de ', name, '">',
        '<span class="reel-choice-fallback" aria-hidden="true"><span class="reel-choice-fallback-avatar">', avatar, '</span></span>',
        preview, '<span class="reel-choice-shade" aria-hidden="true"></span>',
        '<span class="reel-choice-play" aria-hidden="true">', ICONS.play, '</span>',
        '<span class="reel-choice-number">', String(index + 1).padStart(2, '0'), '</span>',
        '<span class="reel-choice-copy"><strong title="', name, '">', name, '</strong><span>', description, '</span></span></button>'
      ].join('');
    },

    async refreshForFilters() {
      if (!window.ImpactaApi?.reels) return;
      try {
        const result = await window.ImpactaApi.reels({ limit: 24, offset: 0 });
        IMPACTA_DATA.reels = result.reels || [];
        IMPACTA_DATA.reelsHasMore = Boolean(result.hasMore);
        this.nextOffset = Number.isInteger(result.nextOffset) ? result.nextOffset : IMPACTA_DATA.reels.length;
        const container = document.querySelector('#page-reels');
        if (!container) return;
        container.innerHTML = this._renderCatalog(IMPACTA_DATA.reels);
        this._observePreviews(container);
      } catch (_) {
        // Mantém o catálogo actual quando a ligação falhar.
      }
    },

    _videoUrl(post) {
      if (post?.mediaUrl) return post.mediaUrl;
      const item = (post?.mediaItems || []).find((media) => String(media.mimeType || '').startsWith('video/') && media.url);
      return item?.url || '';
    },

    _observePreviews(container) {
      const previews = Array.from(container.querySelectorAll('.reel-choice-poster[data-preview-src]:not([data-preview-observed]), .reel-choice-video[data-preview-src]:not([data-preview-observed])'));
      if (!previews.length) return;
      if (!('IntersectionObserver' in window)) {
        previews.forEach((preview) => this._loadPreview(preview));
        return;
      }
      if (!this.previewObserver) {
        this.previewObserver = new IntersectionObserver((entries) => entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          this._loadPreview(entry.target);
          this.previewObserver.unobserve(entry.target);
        }), { root: null, rootMargin: '220px 0px', threshold: 0.01 });
      }
      previews.forEach((preview) => { preview.dataset.previewObserved = 'true'; this.previewObserver.observe(preview); });
    },

    _loadPreview(preview) {
      if (!preview || preview.dataset.previewLoaded) return;
      preview.dataset.previewLoaded = 'true';
      if (preview instanceof HTMLImageElement) {
        preview.addEventListener('load', () => preview.classList.add('is-ready'), { once: true });
        preview.addEventListener('error', () => {
          preview.classList.add('preview-error');
          const fallbackUrl = preview.dataset.videoFallback;
          if (!fallbackUrl || preview.dataset.videoFallbackTried) return;
          preview.dataset.videoFallbackTried = 'true';
          const video = document.createElement('video');
          video.className = 'reel-choice-video';
          video.dataset.previewSrc = fallbackUrl;
          video.muted = true;
          video.playsInline = true;
          video.preload = 'none';
          video.setAttribute('aria-hidden', 'true');
          preview.parentElement?.insertBefore(video, preview.nextSibling);
          this._loadPreview(video);
        }, { once: true });
        preview.src = preview.dataset.previewSrc;
        return;
      }
      preview.src = preview.dataset.previewSrc;
      preview.preload = 'metadata';
      preview.addEventListener('loadeddata', () => { preview.classList.add('is-ready'); preview.pause(); }, { once: true });
      preview.addEventListener('error', () => preview.classList.add('preview-error'), { once: true });
      preview.load();
    },

    _installPlaybackGuard() {
      if (this.playbackGuardInstalled) return;
      this.playbackGuardInstalled = true;
      document.addEventListener('play', (event) => {
        const active = event.target;
        if (!(active instanceof HTMLVideoElement)) return;
        document.querySelectorAll('video').forEach((video) => { if (video !== active && !video.paused) video.pause(); });
      }, true);
    },

    async _loadMore(container, button) {
      if (this.loadingMore || !window.ImpactaApi?.reels) return 0;
      this.loadingMore = true;
      const status = container.querySelector('[data-reels-load-status]');
      if (button) { button.disabled = true; button.textContent = 'A carregar vídeos…'; }
      if (status) status.hidden = true;
      try {
        const result = await window.ImpactaApi.reels({ limit: 48, offset: this.nextOffset });
        const known = new Set((IMPACTA_DATA.reels || []).map((post) => String(post.id)));
        const added = (result.reels || []).filter((post) => !known.has(String(post.id)));
        const start = IMPACTA_DATA.reels.length;
        IMPACTA_DATA.reels.push(...added);
        this.nextOffset = Number.isInteger(result.nextOffset) ? result.nextOffset : this.nextOffset + added.length;
        IMPACTA_DATA.reelsHasMore = Boolean(result.hasMore);
        const grid = container.querySelector('#reels-picker-grid');
        if (grid && added.length) {
          grid.insertAdjacentHTML('beforeend', added.map((post, index) => this._renderPickerCard(post, start + index)).join(''));
          this._observePreviews(container);
        }
        const count = container.querySelector('[data-reels-loaded-count]');
        if (count) count.textContent = IMPACTA_DATA.reels.length + ' vídeos';
        if (button) {
          if (!IMPACTA_DATA.reelsHasMore) button.remove();
          else { button.disabled = false; button.textContent = 'Carregar mais vídeos'; }
        }
        return added.length;
      } catch (_) {
        if (button) { button.disabled = false; button.textContent = 'Tentar novamente'; }
        if (status) { status.textContent = 'Não foi possível carregar os vídeos. Tenta novamente.'; status.hidden = false; }
        return 0;
      } finally { this.loadingMore = false; }
    },

    _openPlayer(postId, trigger) {
      const index = (IMPACTA_DATA.reels || []).findIndex((post) => String(post.id) === String(postId));
      if (index < 0) return;
      this.closePlayer();
      document.querySelectorAll('video').forEach((video) => video.pause());
      this.previousFocus = trigger || document.activeElement;
      this.previousBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      const modal = document.createElement('div');
      modal.className = 'reel-player-modal';
      modal.setAttribute('role', 'presentation');
      modal.innerHTML = '<button type="button" class="reel-player-backdrop" data-player-dismiss aria-label="Fechar leitor de vídeo"></button><div class="reel-player-dialog-host" data-reel-player-host></div>';
      document.body.appendChild(modal);
      this.modal = modal;
      this.activeIndex = index;
      modal.addEventListener('click', (event) => this._onModalClick(event));
      modal.addEventListener('input', (event) => this._onModalInput(event));
      modal.addEventListener('change', (event) => this._onModalInput(event));
      this._modalKeyHandler = (event) => {
        if (!this.modal) return;
        const notesDialog = this.modal.querySelector('[data-reel-notes-modal]');
        const typing = event.target instanceof Element
          && event.target.closest('input, textarea, select, [contenteditable="true"]');
        if (event.key === 'Escape') {
          event.preventDefault();
          if (notesDialog?.open) this._closeNotesModal();
          else this.closePlayer();
        } else if (notesDialog?.open || typing) return;
        else if (event.key === 'ArrowRight') { event.preventDefault(); void this._stepPlayer(1); }
        else if (event.key === 'ArrowLeft') { event.preventDefault(); void this._stepPlayer(-1); }
      };
      document.addEventListener('keydown', this._modalKeyHandler);
      this._showModalIndex(index, true);
    },

    _renderModalContent(post, index) {
      const id = escapeHTML(post.id), name = escapeHTML(post.userName || 'Utilizador'), url = this._videoUrl(post);
      const video = url ? '<video class="reel-player-video" data-modal-video src="' + escapeHTML(url) + '" playsinline preload="auto" aria-label="Vídeo de ' + name + '"></video>' : '<div class="reel-player-unavailable">Este vídeo já não está disponível.</div>';
      const notesIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h6"/></svg>';
      const actions = [
        '<div class="reel-player-actions">',
        '<button type="button" class="reel-player-action reel-action--like ', post.liked ? 'liked' : '', '" data-action="like-post" aria-label="Gostar">', post.liked ? ICONS.heartFill : ICONS.heart, '<span>', formatCount(Number(post.likes || 0)), '</span></button>',
        '<button type="button" class="reel-player-action" data-action="comment-post" aria-label="Comentar">', ICONS.comment, '<span>', formatCount(Number(post.comments || 0)), '</span></button>',
        '<button type="button" class="reel-player-action reel-action--bookmark ', post.saved ? 'saved' : '', '" data-action="save-post" aria-label="Guardar">', post.saved ? ICONS.bookmarkFill : ICONS.bookmark, '</button>',
        '<button type="button" class="reel-player-action" data-action="share-post" aria-label="Partilhar">', ICONS.share, '<span>', formatCount(Number(post.shares || 0)), '</span></button>',
        '<button type="button" class="reel-player-action" data-open-reel-notes aria-label="Abrir as minhas notas">', notesIcon, '<span>Notas</span></button></div>'
      ].join('');
      const controls = url ? '<div class="reel-player-controls"><button type="button" class="reel-control-button" data-player-toggle aria-label="Reproduzir vídeo">' + ICONS.play + '</button><span class="reel-player-time" data-player-time>0:00 / 0:00</span><input class="reel-player-progress" data-player-progress type="range" min="0" max="100" value="0" step="0.1" aria-label="Progresso do vídeo"><button type="button" class="reel-control-button reel-volume-button" data-player-mute aria-label="Silenciar vídeo">◖))</button><input class="reel-player-volume" data-player-volume type="range" min="0" max="1" value="1" step="0.05" aria-label="Volume"><button type="button" class="reel-control-button" data-player-fullscreen aria-label="Ecrã inteiro">⛶</button></div>' : '';
      return [
        '<section class="reel-player-dialog" role="dialog" aria-modal="true" aria-label="Leitor de vídeo curto" tabindex="-1" data-post-id="', id, '">',
        '<div class="reel-player-stage">', video,
        '<button type="button" class="reel-player-close" data-player-dismiss aria-label="Fechar">', ICONS.close, '</button>',
        '<button type="button" class="reel-player-play-overlay" data-player-toggle aria-label="Reproduzir vídeo">', ICONS.play, '</button>',
        actions, controls, '</div></section>',
        '<dialog class="reel-notes-dialog" data-reel-notes-modal aria-labelledby="reel-notes-title">',
        '<div class="reel-notes-dialog__content">',
        '<header class="reel-notes-dialog__header"><div><span>Vídeo curto</span><h2 id="reel-notes-title">As minhas notas</h2></div><button type="button" data-close-reel-notes aria-label="Fechar notas">×</button></header>',
        '<label class="reel-player-notes-label" for="reel-player-notes">Guarda uma ideia ou apontamento</label>',
        '<textarea id="reel-player-notes" class="reel-player-notes" data-progress-notes maxlength="3000" placeholder="Escreve uma nota sobre este vídeo…"></textarea>',
        '<div class="reel-player-notes-actions"><button type="button" data-save-progress-notes>Guardar notas</button><button type="button" data-open-saved-notes>Ver notas guardadas</button></div>',
        '<p class="reel-player-notes-status" data-progress-notes-status role="status" aria-live="polite">As notas ficam associadas à tua conta.</p>',
        '<section class="reel-player-saved-notes" data-saved-notes-panel hidden aria-label="Notas guardadas">',
        '<div class="reel-player-saved-notes__header"><h3>Notas guardadas</h3><button type="button" class="reel-player-saved-notes__close" data-close-saved-notes aria-label="Fechar notas guardadas">×</button></div>',
        '<div class="reel-player-saved-notes__list" data-saved-notes-list></div></section>',
        '</div></dialog>'
      ].join('');
    },

    _showModalIndex(index, shouldPlay) {
      const post = IMPACTA_DATA.reels[index];
      if (!post || !this.modal) return;
      const oldVideo = this.modal.querySelector('[data-modal-video]');
      if (oldVideo) oldVideo.pause();
      this.activeIndex = index;
      const host = this.modal.querySelector('[data-reel-player-host]');
      host.innerHTML = this._renderModalContent(post, index);
      const dialog = host.querySelector('.reel-player-dialog'), video = host.querySelector('[data-modal-video]');
      dialog?.focus({ preventScroll: true });
      if (!video) return;
      video.addEventListener('play', () => this._syncPlayerControls());
      video.addEventListener('pause', () => this._syncPlayerControls());
      video.addEventListener('click', () => {
        if (video.paused) void video.play().catch(() => {});
        else video.pause();
      });
      const progressNotes = host.querySelector('[data-progress-notes]');
      video.addEventListener('timeupdate', () => {
        this._updatePlayerProgress();
        window.ImpactaLearningProgress?.checkpointVideo(video, post.id, progressNotes?.value || '');
      });
      video.addEventListener('pause', () => window.ImpactaLearningProgress?.checkpointVideo(video, post.id, progressNotes?.value || ''));
      video.addEventListener('loadedmetadata', () => {
        this._updatePlayerProgress();
        const resume = window.ImpactaLearningProgress?.prepareVideo(video, post.id, progressNotes);
        Promise.resolve(resume).finally(() => {
          if (shouldPlay && video.isConnected) void video.play().then(() => this._syncPlayerControls()).catch(() => this._syncPlayerControls());
        });
      }, { once: true });
      video.addEventListener('volumechange', () => this._syncPlayerControls());
      video.addEventListener('ended', () => this._syncPlayerControls());
      if (video.readyState >= 1) {
        const resume = window.ImpactaLearningProgress?.prepareVideo(video, post.id, progressNotes);
        Promise.resolve(resume).finally(() => {
          if (shouldPlay && video.isConnected) void video.play().then(() => this._syncPlayerControls()).catch(() => this._syncPlayerControls());
        });
      }
    },

    async _loadModalComments(postId, section) {
      const showMessage = (message) => {
        if (!section.isConnected) return;
        const row = document.createElement('p');
        row.className = 'impacta-reel-comments-message';
        row.textContent = message;
        section.querySelector('.impacta-reel-comments-message')?.replaceWith(row);
      };
      try {
        const response = await window.ImpactaApi?.comments?.(postId);
        if (!section.isConnected) return;
        const comments = Array.isArray(response?.comments) ? response.comments : [];
        const heading = section.querySelector('[data-reel-comments-heading]');
        if (heading) heading.textContent = `Comentários${comments.length ? ` (${comments.length})` : ''}`;
        if (!comments.length) {
          showMessage('Ainda não há comentários nesta publicação.');
          return;
        }

        const list = document.createElement('div');
        list.className = 'impacta-reel-comments-list';
        comments.slice(-5).reverse().forEach((comment) => {
          const row = document.createElement('article');
          row.className = 'impacta-reel-comment';
          const displayName = String(comment.userName || comment.author?.name || comment.authorName || 'Utilizador');
          const avatarUrl = comment.avatarUrl && typeof window.ImpactaApi?.mediaUrl === 'function'
            ? window.ImpactaApi.mediaUrl(comment.avatarUrl) : comment.avatarUrl;
          if (avatarUrl) {
            const avatar = document.createElement('img');
            avatar.src = avatarUrl;
            avatar.alt = '';
            avatar.loading = 'lazy';
            avatar.onerror = () => {
              const fallback = document.createElement('span');
              fallback.className = 'impacta-reel-comment-avatar';
              fallback.textContent = String(comment.initials || displayName).trim().split(/\s+/).slice(0, 2).map((part) => part[0] || '').join('').toUpperCase() || 'U';
              avatar.replaceWith(fallback);
            };
            row.append(avatar);
          } else {
            const avatar = document.createElement('span');
            avatar.className = 'impacta-reel-comment-avatar';
            avatar.textContent = String(comment.initials || displayName).trim().split(/\s+/).slice(0, 2).map((part) => part[0] || '').join('').toUpperCase() || 'U';
            row.append(avatar);
          }

          const body = document.createElement('div');
          const author = document.createElement('strong');
          author.textContent = displayName;
          body.append(author);
          const content = String(comment.content || comment.text || comment.body || '').trim();
          if (content) {
            const text = document.createElement('span');
            text.textContent = content;
            body.append(text);
          }
          if (comment.mediaUrl) {
            const image = document.createElement('img');
            image.className = 'impacta-reel-comment-media';
            image.alt = 'Imagem anexada ao comentário';
            image.loading = 'lazy';
            image.src = typeof window.ImpactaApi?.mediaUrl === 'function'
              ? window.ImpactaApi.mediaUrl(comment.mediaUrl) : comment.mediaUrl;
            body.append(image);
          }
          row.append(body);
          list.append(row);
        });
        section.querySelector('.impacta-reel-comments-message')?.remove();
        section.append(list);
      } catch (error) {
        showMessage(error?.message || 'Não foi possível carregar os comentários agora.');
      }
    },

    _onModalClick(event) {
      const dismiss = event.target.closest('[data-player-dismiss]');
      if (dismiss) { this.closePlayer(); return; }
      if (event.target.closest('[data-open-reel-notes]')) { this._openNotesModal(); return; }
      if (event.target.closest('[data-close-reel-notes]')) { this._closeNotesModal(); return; }
      if (event.target.closest('[data-save-progress-notes]')) { void this._saveModalNotes(); return; }
      if (event.target.closest('[data-open-saved-notes]')) { void this._showSavedNotes(); return; }
      if (event.target.closest('[data-close-saved-notes]')) {
        const panel = this.modal?.querySelector('[data-saved-notes-panel]');
        if (panel) panel.hidden = true;
        return;
      }
      const savedNote = event.target.closest('[data-open-saved-reel]');
      if (savedNote) {
        const index = (IMPACTA_DATA.reels || []).findIndex((post) => String(post.id) === String(savedNote.dataset.openSavedReel));
        if (index >= 0) {
          this._closeNotesModal({ resumeVideo: false, restoreFocus: false });
          this._showModalIndex(index, true);
        }
        return;
      }
      const step = event.target.closest('[data-player-step]');
      if (step) { void this._stepPlayer(Number(step.dataset.playerStep)); return; }
      const toggle = event.target.closest('[data-player-toggle]');
      if (toggle) {
        const video = this.modal?.querySelector('[data-modal-video]');
        if (video) { if (video.paused) void video.play().catch(() => {}); else video.pause(); }
        return;
      }
      const mute = event.target.closest('[data-player-mute]');
      if (mute) { const video = this.modal?.querySelector('[data-modal-video]'); if (video) video.muted = !video.muted; this._syncPlayerControls(); return; }
      const fullscreen = event.target.closest('[data-player-fullscreen]');
      if (fullscreen) { const stage = this.modal?.querySelector('.reel-player-stage'); if (stage?.requestFullscreen) void stage.requestFullscreen().catch(() => {}); return; }
      const action = event.target.closest('[data-action]');
      if (action && this.modal?.contains(action)) {
        event.preventDefault(); event.stopPropagation();
        if (['view-profile', 'comment-post', 'share-post'].includes(action.dataset.action)) this.closePlayer();
        window.ImpactaApp?._handleGlobalClick?.(event);
      }
    },

    _onModalInput(event) {
      const video = this.modal?.querySelector('[data-modal-video]');
      if (!video) return;
      if (event.target.matches('[data-progress-notes]')) return;
      if (event.target.matches('[data-player-progress]')) {
        const duration = Number(video.duration);
        if (Number.isFinite(duration) && duration > 0) video.currentTime = duration * Number(event.target.value) / 100;
      } else if (event.target.matches('[data-player-volume]')) {
        video.volume = Number(event.target.value); video.muted = video.volume === 0;
      }
      this._updatePlayerProgress(); this._syncPlayerControls();
    },

    _openNotesModal() {
      const dialog = this.modal?.querySelector('[data-reel-notes-modal]');
      if (!dialog || dialog.open) return;
      const video = this.modal?.querySelector('[data-modal-video]');
      this.notesWasPlaying = Boolean(video && !video.paused);
      if (this.notesWasPlaying) video.pause();
      this.modal.querySelector('.reel-player-dialog')?.setAttribute('aria-modal', 'false');
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
      dialog.querySelector('[data-progress-notes]')?.focus({ preventScroll: true });
    },

    _closeNotesModal(options = {}) {
      const dialog = this.modal?.querySelector('[data-reel-notes-modal]');
      if (!dialog) return;
      if (dialog.open && typeof dialog.close === 'function') dialog.close();
      else dialog.removeAttribute('open');
      this.modal?.querySelector('.reel-player-dialog')?.setAttribute('aria-modal', 'true');
      const shouldResume = options.resumeVideo !== false && this.notesWasPlaying;
      this.notesWasPlaying = false;
      if (options.restoreFocus !== false) this.modal?.querySelector('[data-open-reel-notes]')?.focus({ preventScroll: true });
      const video = this.modal?.querySelector('[data-modal-video]');
      if (shouldResume && video?.isConnected) void video.play().catch(() => {});
    },

    async _saveModalNotes() {
      const postId = this.modal?.querySelector('.reel-player-dialog')?.dataset.postId;
      const video = this.modal?.querySelector('[data-modal-video]');
      const notes = this.modal?.querySelector('[data-progress-notes]');
      const button = this.modal?.querySelector('[data-save-progress-notes]');
      const status = this.modal?.querySelector('[data-progress-notes-status]');
      if (!postId || !notes || !button) return;
      if (!String(notes.value || '').trim()) {
        if (status) status.textContent = 'Escreve uma nota antes de guardar.';
        notes.focus();
        return;
      }
      button.disabled = true;
      button.textContent = 'A guardar…';
      if (status) status.textContent = 'A guardar as notas na tua conta…';
      try {
        const result = await window.ImpactaLearningProgress?.saveNotes?.(postId, video, notes.value);
        if (!result?.saved) throw new Error(result?.syncError || 'Não foi possível guardar as notas. Inicia sessão e tenta novamente.');
        if (status) status.textContent = result.synced
          ? 'Notas guardadas na tua conta; disponíveis noutros dispositivos.'
          : 'Notas guardadas neste aparelho. Serão sincronizadas quando houver ligação.';
        if (!result.synced && result.syncError && status) status.textContent += ` (${result.syncError})`;
      } catch (error) {
        if (status) status.textContent = error?.message || 'Não foi possível guardar as notas. Tenta novamente.';
      } finally {
        if (button.isConnected) { button.disabled = false; button.textContent = 'Guardar notas'; }
      }
    },

    async _showSavedNotes() {
      const panel = this.modal?.querySelector('[data-saved-notes-panel]');
      const list = this.modal?.querySelector('[data-saved-notes-list]');
      if (!panel || !list) return;
      panel.hidden = false;
      list.replaceChildren();
      const loading = document.createElement('p');
      loading.className = 'reel-player-saved-notes__empty';
      loading.textContent = 'A carregar as tuas notas…';
      list.append(loading);
      const records = await window.ImpactaLearningProgress?.listSavedNotes?.() || [];
      if (!panel.isConnected || panel.hidden) return;
      list.replaceChildren();
      if (!records.length) {
        const empty = document.createElement('p');
        empty.className = 'reel-player-saved-notes__empty';
        empty.textContent = 'Ainda não guardaste notas de vídeos.';
        list.append(empty);
        return;
      }
      records.forEach((record) => {
        const postId = String(record.contentId || record.content_id || '');
        const post = (IMPACTA_DATA.reels || []).find((item) => String(item.id) === postId);
        const card = document.createElement(post ? 'button' : 'article');
        card.className = 'reel-player-saved-note';
        if (post) { card.type = 'button'; card.dataset.openSavedReel = postId; }
        const meta = document.createElement('span');
        meta.className = 'reel-player-saved-note__meta';
        const title = document.createElement('strong');
        title.textContent = post?.userName ? `Vídeo de ${post.userName}` : 'Vídeo curto';
        const date = document.createElement('time');
        const updated = record.updatedAt || record.updated_at;
        date.textContent = updated && Number.isFinite(Date.parse(updated))
          ? new Intl.DateTimeFormat('pt-PT', { dateStyle: 'medium' }).format(new Date(updated)) : '';
        meta.append(title, date);
        const text = document.createElement('span');
        text.className = 'reel-player-saved-note__text';
        text.textContent = record.notes;
        card.append(meta, text);
        if (record.pendingSync) {
          const pending = document.createElement('span');
          pending.className = 'reel-player-saved-note__meta';
          pending.textContent = 'Guardada neste aparelho; sincronização pendente';
          card.append(pending);
        }
        list.append(card);
      });
    },

    _updatePlayerProgress() {
      const video = this.modal?.querySelector('[data-modal-video]');
      const range = this.modal?.querySelector('[data-player-progress]');
      const time = this.modal?.querySelector('[data-player-time]');
      if (!video) return;
      const duration = Number(video.duration), current = Number(video.currentTime || 0);
      if (range) {
        const value = Number.isFinite(duration) && duration > 0 ? current / duration * 100 : 0;
        range.value = String(value); range.style.setProperty('--reel-progress', value + '%');
      }
      if (time) time.textContent = this._formatTime(current) + ' / ' + this._formatTime(duration);
    },

    _syncPlayerControls() {
      const video = this.modal?.querySelector('[data-modal-video]');
      const buttons = this.modal?.querySelectorAll('[data-player-toggle]');
      if (!video || !buttons) return;
      buttons.forEach((button) => {
        button.classList.toggle('is-playing', !video.paused);
        button.setAttribute('aria-label', video.paused ? 'Reproduzir vídeo' : 'Pausar vídeo');
        button.innerHTML = video.paused ? ICONS.play : '<span aria-hidden="true">Ⅱ</span>';
      });
      const mute = this.modal.querySelector('[data-player-mute]');
      if (mute) { mute.textContent = video.muted || video.volume === 0 ? '◖×' : '◖))'; mute.setAttribute('aria-label', video.muted || video.volume === 0 ? 'Activar som' : 'Silenciar vídeo'); }
      const volume = this.modal.querySelector('[data-player-volume]');
      if (volume && document.activeElement !== volume) volume.value = String(video.muted ? 0 : video.volume);
    },

    _formatTime(seconds) {
      if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
      const total = Math.floor(seconds);
      return Math.floor(total / 60) + ':' + String(total % 60).padStart(2, '0');
    },

    async _stepPlayer(direction) {
      if (!this.modal) return;
      let next = this.activeIndex + direction;
      if (next >= IMPACTA_DATA.reels.length && direction > 0 && IMPACTA_DATA.reelsHasMore) {
        const container = document.getElementById('page-reels');
        const added = container ? await this._loadMore(container, container.querySelector('[data-reels-load-more]')) : 0;
        if (added) next = this.activeIndex + direction;
      }
      if (next >= 0 && next < IMPACTA_DATA.reels.length) this._showModalIndex(next, true);
    },

    closePlayer() {
      if (!this.modal) return;
      const modal = this.modal, video = modal.querySelector('[data-modal-video]');
      const notesDialog = modal.querySelector('[data-reel-notes-modal]');
      if (notesDialog?.open && typeof notesDialog.close === 'function') notesDialog.close();
      this.notesWasPlaying = false;
      if (video) video.pause();
      modal.remove(); this.modal = null; this.activeIndex = -1;
      document.body.style.overflow = this.previousBodyOverflow;
      if (this._modalKeyHandler) { document.removeEventListener('keydown', this._modalKeyHandler); this._modalKeyHandler = null; }
      if (this.previousFocus?.isConnected) this.previousFocus.focus({ preventScroll: true });
      this.previousFocus = null;
    }
  };
  window.addEventListener('impacta:feed-filters-changed', () => { void window.ReelsModule.refreshForFilters(); });
})();
