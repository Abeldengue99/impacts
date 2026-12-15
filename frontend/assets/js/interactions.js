/* ============================================================
   IMPACTA — Interacções: avisos, janelas, vibração e instalação da aplicação
   ============================================================ */

/* ════════════════════════════════════════════
   AVISOS TEMPORÁRIOS
   ════════════════════════════════════════════ */
const Toast = {
  container: null,
  timer: null,
  returnFocus: null,

  init() {
    if (this.container) return;

    if (!document.getElementById('impacta-toast-modal-styles')) {
      const styles = document.createElement('style');
      styles.id = 'impacta-toast-modal-styles';
      styles.textContent = `
        .impacta-toast-dialog {
          width: min(460px, calc(100vw - 32px));
          max-width: 460px;
          max-height: min(80vh, 520px);
          margin: auto;
          padding: 0;
          overflow-y: auto;
          overscroll-behavior: contain;
          border: 1px solid rgba(91, 75, 219, .16);
          border-radius: 22px;
          color: #26234f;
          background: #fff;
          box-shadow: 0 24px 80px rgba(22, 18, 61, .24);
          font-family: var(--font-family, Inter, system-ui, sans-serif);
        }
        .impacta-toast-dialog::backdrop {
          background: rgba(28, 25, 61, .34);
          -webkit-backdrop-filter: blur(4px);
          backdrop-filter: blur(4px);
        }
        .impacta-toast-card {
          display: grid;
          grid-template-columns: 48px minmax(0, 1fr) 36px;
          align-items: center;
          gap: 14px;
          padding: 22px;
          border-left: 4px solid var(--toast-accent, #5b4bdb);
        }
        .impacta-toast-icon {
          display: grid;
          width: 46px;
          height: 46px;
          place-items: center;
          border-radius: 15px;
          color: var(--toast-accent, #5b4bdb);
          background: var(--toast-tint, #f0edff);
          font-size: 25px;
          font-weight: 800;
          line-height: 1;
        }
        .impacta-toast-message {
          margin: 0;
          color: #26234f;
          font-size: 16px;
          font-weight: 650;
          line-height: 1.5;
          overflow-wrap: anywhere;
        }
        .impacta-toast-close {
          display: grid;
          width: 36px;
          height: 36px;
          place-items: center;
          border: 0;
          border-radius: 50%;
          color: #77758e;
          background: #f3f1fb;
          font: 500 24px/1 system-ui, sans-serif;
          cursor: pointer;
        }
        .impacta-toast-close:hover { color: #5145cf; background: #ebe8ff; }
        .impacta-toast-close:focus-visible { outline: 3px solid #7565f1; outline-offset: 2px; }
        @media (max-width: 480px) {
          .impacta-toast-dialog { width: calc(100vw - 28px); border-radius: 20px; }
          .impacta-toast-card { grid-template-columns: 42px minmax(0, 1fr) 34px; gap: 11px; padding: 18px 16px; }
          .impacta-toast-icon { width: 42px; height: 42px; border-radius: 13px; font-size: 23px; }
          .impacta-toast-message { font-size: 15px; }
          .impacta-toast-close { width: 34px; height: 34px; }
        }
      `;
      document.head.appendChild(styles);
    }

    this.container = document.createElement('dialog');
    this.container.id = 'toast-container';
    this.container.className = 'impacta-toast-dialog';
    this.container.setAttribute('aria-modal', 'true');
    document.body.appendChild(this.container);
  },

  close(restoreFocus = true) {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;

    const dialog = this.container;
    this.container = null;
    if (dialog) {
      if (dialog.open) dialog.close();
      dialog.remove();
    }

    const target = this.returnFocus;
    if (restoreFocus) {
      this.returnFocus = null;
      if (target?.isConnected && typeof target.focus === 'function') {
        requestAnimationFrame(() => target.focus({ preventScroll: true }));
      }
    }
  },

  show(message, type = 'info', duration = 4500) {
    const replacing = Boolean(this.container?.open);
    if (replacing) this.close(false);
    if (!this.container) this.init();
    if (!replacing) this.returnFocus = document.activeElement;

    const appearance = {
      success: { icon: '\u2713', accent: '#10a879', tint: '#e7f8f0' },
      error: { icon: '\u00d7', accent: '#e54862', tint: '#fff0f2' },
      warning: { icon: '!', accent: '#d28b16', tint: '#fff6df' },
      info: { icon: 'i', accent: '#5b4bdb', tint: '#f0edff' },
      like: { icon: '\u2665', accent: '#e54862', tint: '#fff0f2' },
      saved: { icon: '\u25a3', accent: '#5b4bdb', tint: '#f0edff' },
      follow: { icon: '\u2197', accent: '#5b4bdb', tint: '#f0edff' },
    };
    const item = appearance[type] || appearance.info;
    const source = String(message ?? '');
    const copy = window.I18n?.translateText ? window.I18n.translateText(source) : source;
    const dialog = this.container;
    dialog.replaceChildren();
    dialog.style.setProperty('--toast-accent', item.accent);
    dialog.style.setProperty('--toast-tint', item.tint);
    dialog.setAttribute('role', type === 'error' || type === 'warning' ? 'alertdialog' : 'dialog');
    dialog.setAttribute('aria-label', copy || 'Aviso');

    const card = document.createElement('div');
    card.className = 'impacta-toast-card';
    const icon = document.createElement('span');
    icon.className = 'impacta-toast-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = item.icon;
    const text = document.createElement('p');
    text.className = 'impacta-toast-message';
    text.textContent = copy;
    const closeButton = document.createElement('button');
    closeButton.className = 'impacta-toast-close';
    closeButton.type = 'button';
    closeButton.setAttribute('aria-label', 'Fechar aviso');
    closeButton.textContent = '\u00d7';
    closeButton.addEventListener('click', () => this.close());
    card.append(icon, text, closeButton);
    dialog.appendChild(card);

    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      this.close();
    }, { once: true });
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) this.close();
    });

    dialog.showModal();
    closeButton.focus({ preventScroll: true });

    const delay = Number.isFinite(Number(duration)) ? Math.max(1200, Number(duration)) : 4500;
    this.timer = setTimeout(() => this.close(), delay);
  },

  success(msg, d) { this.show(msg, 'success', d); },
  error(msg, d)   { this.show(msg, 'error', d); },
  warning(msg, d) { this.show(msg, 'warning', d); },
  info(msg, d)    { this.show(msg, 'info', d); },
  like(msg, d)    { this.show(msg, 'like', d); },
  saved(msg, d)   { this.show(msg, 'saved', d); },
};

window.Toast = Toast;

const ImpactaDialogs = {
  overlay: null,
  resolveCurrent: null,

  open({ title, message = '', fields = [], confirmLabel = 'Continuar', cancelLabel = 'Cancelar', danger = false, stickyActions = true }) {
    this.close(null);
    const controls = fields.map((field) => {
      const name = escapeHTML(field.name);
      const label = escapeHTML(field.label || '');
      const placeholder = escapeHTML(field.placeholder || '');
      const value = escapeHTML(field.value ?? '');
      const required = field.required ? ' required' : '';
      const maxLength = Number.isInteger(field.maxLength) ? ` maxlength="${field.maxLength}"` : '';
      if (field.type === 'select') {
        const options = (field.options || []).map((option) =>
          `<option value="${escapeHTML(option.value)}">${escapeHTML(option.label)}</option>`
        ).join('');
        return `<label class="impacta-dialog-field"><span>${label}</span><select name="${name}"${required}>${options}</select></label>`;
      }
      if (field.type === 'textarea') {
        return `<label class="impacta-dialog-field"><span>${label}</span><textarea name="${name}" rows="${field.rows || 4}" placeholder="${placeholder}"${maxLength}${required}>${value}</textarea></label>`;
      }
      return `<label class="impacta-dialog-field"><span>${label}</span><input name="${name}" type="${field.type || 'text'}" placeholder="${placeholder}" value="${value}"${maxLength}${required} /></label>`;
    }).join('');

    this.overlay = document.createElement('div');
    this.overlay.className = 'modal-overlay impacta-dialog-overlay';
    this.overlay.innerHTML = `<form class="bottom-sheet impacta-dialog-sheet${stickyActions ? '' : ' impacta-dialog-sheet--inline-actions'}" role="dialog" aria-modal="true" aria-label="${escapeHTML(title)}">
      <div class="bottom-sheet__handle"></div>
      <header class="impacta-dialog-header"><div><h2>${escapeHTML(title)}</h2>${message ? `<p>${escapeHTML(message)}</p>` : ''}</div>
        <button type="button" class="filter-panel__close" data-dialog-close aria-label="Fechar">${ICONS.close}</button>
      </header>
      ${controls ? `<div class="impacta-dialog-fields">${controls}</div>` : ''}
      <footer class="impacta-dialog-actions"><button type="button" class="btn btn--outline" data-dialog-close>${escapeHTML(cancelLabel)}</button>
        <button type="submit" class="btn ${danger ? 'btn--danger' : 'btn--primary'}">${escapeHTML(confirmLabel)}</button></footer>
    </form>`;
    document.body.appendChild(this.overlay);
    document.body.classList.add('modal-open');
    requestAnimationFrame(() => this.overlay?.classList.add('open'));

    return new Promise((resolve) => {
      this.resolveCurrent = resolve;
      const finish = (value) => this.close(value);
      const form = this.overlay.querySelector('form');
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        const values = {};
        fields.forEach((field) => { values[field.name] = form.elements[field.name]?.value ?? ''; });
        finish(values);
      });
      this.overlay.addEventListener('click', (event) => {
        if (event.target === this.overlay || event.target.closest('[data-dialog-close]')) finish(null);
      });
      this._escapeHandler = (event) => { if (event.key === 'Escape') finish(null); };
      document.addEventListener('keydown', this._escapeHandler);
      setTimeout(() => form.querySelector('input,textarea,select,button[type="submit"]')?.focus(), 80);
    });
  },

  async prompt(title, message, field = {}) {
    const result = await this.open({
      title, message,
      fields: [{ name: 'value', label: field.label || '', placeholder: field.placeholder || '',
        value: field.value ?? '', type: field.type || 'text', options: field.options || [], maxLength: field.maxLength, rows: field.rows || 3, required: Boolean(field.required) }],
      confirmLabel: field.confirmLabel || 'Guardar',
      stickyActions: field.stickyActions !== false
    });
    return result ? result.value : null;
  },

  async confirm(title, message, options = {}) {
    const result = await this.open({ title, message, confirmLabel: options.confirmLabel || 'Confirmar', danger: Boolean(options.danger) });
    return result !== null;
  },

  close(result) {
    if (!this.overlay) return;
    const overlay = this.overlay;
    this.overlay = null;
    overlay.remove();
    document.body.classList.remove('modal-open');
    if (this._escapeHandler) document.removeEventListener('keydown', this._escapeHandler);
    this._escapeHandler = null;
    const resolve = this.resolveCurrent;
    this.resolveCurrent = null;
    resolve?.(result);
  }
};

window.ImpactaDialogs = ImpactaDialogs;

/* ════════════════════════════════════════════
   RESPOSTA TÁCTIL (API de vibração)
   ════════════════════════════════════════════ */
const Haptic = {
  light()    { if (navigator.vibrate) navigator.vibrate(10); },
  medium()   { if (navigator.vibrate) navigator.vibrate(30); },
  heavy()    { if (navigator.vibrate) navigator.vibrate([30, 10, 30]); },
  success()  { if (navigator.vibrate) navigator.vibrate([10, 30, 10]); },
  error()    { if (navigator.vibrate) navigator.vibrate([50, 20, 50]); },
};

window.Haptic = Haptic;

/* ════════════════════════════════════════════
   JANELA DE COMENTÁRIOS
   ════════════════════════════════════════════ */
const CommentModal = {
  el: null,
  overlay: null,
  pendingImage: null,
  pendingImageUrl: null,
  maxCommentLength: 1000,

  init() {
    this.overlay = document.createElement('div');
    this.overlay.className = 'modal-overlay';
    this.overlay.id = 'comment-modal-overlay';
    const emojis = ['😀', '😂', '🥰', '❤️', '👍', '🙌', '🤔', '🎉'];
    const emojiButtons = emojis.map((emoji) =>
      '<button type="button" data-comment-emoji="' + emoji + '" aria-label="Inserir ' + emoji + '">' + emoji + '</button>'
    ).join('');
    this.overlay.innerHTML =
      '<div class="bottom-sheet comment-sheet" id="comment-sheet">' +
        '<div class="bottom-sheet__handle"></div>' +
        '<div class="comment-sheet__header"><h2>💬 Comentários</h2>' +
          '<button id="comment-close" type="button" class="comment-close" aria-label="Fechar comentários">' +
            '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>' +
          '</button>' +
        '</div>' +
        '<div id="comment-list" class="comment-list"></div>' +
        '<div class="comment-compose">' +
          '<div class="avatar avatar--sm comment-compose__avatar"><div class="avatar-placeholder" id="comment-current-avatar"></div></div>' +
          '<div class="comment-compose__main">' +
            '<textarea id="comment-input" rows="3" maxlength="1000" placeholder="Escreve um comentário…" aria-label="Escreve um comentário"></textarea>' +
            '<div class="comment-compose__toolbar">' +
              '<div class="comment-compose__tools">' +
                '<button id="comment-emoji-toggle" type="button" aria-label="Adicionar emoji" title="Adicionar emoji">😊</button>' +
                '<button id="comment-image-button" type="button" aria-label="Adicionar imagem" title="Adicionar imagem">🖼️</button>' +
              '</div>' +
              '<span id="comment-char-count" class="comment-char-count" aria-live="polite">0 / 1000</span>' +
            '</div>' +
            '<div id="comment-emoji-panel" class="comment-emoji-panel" hidden>' + emojiButtons + '</div>' +
            '<div id="comment-image-preview" class="comment-image-preview" hidden>' +
              '<img id="comment-image-preview-img" alt="Pré-visualização da imagem anexada" />' +
              '<span id="comment-image-preview-name"></span>' +
              '<button id="comment-image-remove" type="button" aria-label="Remover imagem">×</button>' +
            '</div>' +
            '<input id="comment-image-input" type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden />' +
          '</div>' +
          '<button id="comment-send" type="button" aria-label="Publicar comentário" disabled>' +
            '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z"/></svg>' +
          '</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(this.overlay);

    this.overlay.addEventListener('click', (event) => {
      if (event.target === this.overlay) this.close();
      const emoji = event.target.closest('[data-comment-emoji]')?.dataset.commentEmoji;
      if (emoji) {
        this._insertEmoji(emoji);
        document.getElementById('comment-emoji-panel').hidden = true;
      }
    });
    this.overlay.addEventListener('error', (event) => {
      const image = event.target;
      if (!(image instanceof HTMLImageElement) || !image.matches('.comment-item__avatar-image')) return;
      const avatar = image.closest('.comment-item__avatar');
      if (avatar) avatar.innerHTML = '<div class="avatar-placeholder">' + escapeHTML(image.dataset.initials || '') + '</div>';
    }, true);
    document.getElementById('comment-close').addEventListener('click', () => this.close());
    document.getElementById('comment-send').addEventListener('click', () => this._sendComment());
    document.getElementById('comment-input').addEventListener('input', () => this._updateCounter());
    document.getElementById('comment-input').addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); this._sendComment(); }
    });
    document.getElementById('comment-emoji-toggle').addEventListener('click', () => {
      const panel = document.getElementById('comment-emoji-panel');
      panel.hidden = !panel.hidden;
    });
    document.getElementById('comment-image-button').addEventListener('click', () => {
      document.getElementById('comment-image-input').click();
    });
    document.getElementById('comment-image-input').addEventListener('change', (event) => {
      const file = event.target.files?.[0];
      if (!file) return;
      const maxImageBytes = window.ImpactaApi?.mediaLimits?.photo;
      if (maxImageBytes && file.size > maxImageBytes) {
        if (window.Toast) window.Toast.error('A foto deve ter no máximo 5 MB.');
        event.target.value = '';
        return;
      }
      if (this.pendingImageUrl) URL.revokeObjectURL(this.pendingImageUrl);
      this.pendingImage = file;
      this.pendingImageUrl = URL.createObjectURL(file);
      document.getElementById('comment-image-preview-img').src = this.pendingImageUrl;
      document.getElementById('comment-image-preview-name').textContent = file.name;
      document.getElementById('comment-image-preview').hidden = false;
      this._updateCounter();
    });
    document.getElementById('comment-image-remove').addEventListener('click', () => {
      this._clearPendingImage();
      this._updateCounter();
    });
    this._updateCounter();
  },

  _updateCounter() {
    const input = document.getElementById('comment-input');
    const counter = document.getElementById('comment-char-count');
    const button = document.getElementById('comment-send');
    if (!input) return;
    const length = Array.from(input.value).length;
    if (counter) {
      counter.textContent = length + ' / ' + this.maxCommentLength;
      counter.classList.toggle('is-near-limit', length >= this.maxCommentLength * 0.9);
    }
    if (button) button.disabled = (length === 0 && !this.pendingImage) || length > this.maxCommentLength;
  },

  _insertEmoji(emoji) {
    const input = document.getElementById('comment-input');
    if (!input) return;
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? start;
    input.setRangeText(emoji, start, end, 'end');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.focus();
  },

  _clearPendingImage() {
    if (this.pendingImageUrl) URL.revokeObjectURL(this.pendingImageUrl);
    this.pendingImage = null;
    this.pendingImageUrl = null;
    const fileInput = document.getElementById('comment-image-input');
    if (fileInput) fileInput.value = '';
    const preview = document.getElementById('comment-image-preview');
    if (preview) preview.hidden = true;
    const image = document.getElementById('comment-image-preview-img');
    if (image) image.removeAttribute('src');
  },

  _formatDate(value) {
    if (!value || Number.isNaN(new Date(value).getTime())) return '';
    return new Intl.DateTimeFormat(window.I18n?.currentLang || 'pt-AO', {
      day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
    }).format(new Date(value));
  },

  async open(postId) {
    this._currentPostId = postId;
    this._clearPendingImage();
    const input = document.getElementById('comment-input');
    if (input) input.value = '';
    this._updateCounter();
    const currentUser = IMPACTA_DATA.currentUser || {};
    const avatar = document.getElementById('comment-current-avatar');
    if (avatar) {
      avatar.textContent = currentUser.initials || '';
      if (currentUser.avatarUrl) avatar.innerHTML = '<img src="' + escapeHTML(currentUser.avatarUrl) + '" alt="" class="sidebar-avatar-img" />';
    }
    const list = document.getElementById('comment-list');
    list.innerHTML = renderEmptyState('A carregar comentários', '');
    this.overlay.classList.add('open');
    document.body.classList.add('modal-open');
    try {
      const response = await window.ImpactaApi.comments(postId);
      list.innerHTML = response.comments.length
        ? response.comments.map((comment) => this._renderComment({
            id: comment.userId, commentId: comment.commentId, name: comment.userName, handle: comment.handle, initials: comment.initials,
            verified: comment.verified, avatarUrl: window.ImpactaApi.mediaUrl(comment.avatarUrl),
            mentions: (comment.mentions || []).map((mention) => ({ ...mention, avatarUrl: window.ImpactaApi.mediaUrl(mention.avatarUrl) })),
            time: comment.time, createdAt: comment.createdAt, text: comment.content,
            mediaUrl: window.ImpactaApi.mediaUrl(comment.mediaUrl), mediaType: comment.mediaType
          })).join('')
        : renderEmptyState('Ainda não há comentários', 'Sê a primeira pessoa a comentar esta publicação.');
    } catch (error) {
      list.innerHTML = renderEmptyState('Não foi possível carregar os comentários', error.message);
    }
    window.I18n?.applyDOM(this.overlay);
    setTimeout(() => document.getElementById('comment-input')?.focus(), 350);
    Haptic.light();
  },

  close() {
    this._clearPendingImage();
    this.overlay.classList.remove('open');
    document.body.classList.remove('modal-open');
    Haptic.light();
  },

  async _sendComment() {
    const input = document.getElementById('comment-input');
    const text = input?.value.trim() || '';
    if ((!text && !this.pendingImage) || !this._currentPostId) return;
    if (Array.from(text).length > this.maxCommentLength) {
      Toast.error('O comentário pode ter no máximo 1.000 caracteres.');
      return;
    }
    const queueComment = async (mediaAssetId = null) => {
      let files = [];
      if (this.pendingImage && !mediaAssetId) {
        const compressed = await window.ImpactaCompressor.compressImage(this.pendingImage, 0.82);
        if (!compressed?.file) throw new Error('N\u00e3o foi poss\u00edvel preparar a imagem para guardar offline.');
        files = [compressed.file];
      }
      return window.ImpactaActionQueue.enqueue('comment', {
        postId: this._currentPostId, content: text, ...(mediaAssetId ? { mediaAssetId } : {})
      }, files);
    };
    const finishQueuedComment = () => {
      input.value = '';
      this._clearPendingImage();
      this._updateCounter();
      Toast.info('Coment\u00e1rio guardado neste aparelho. Ser\u00e1 enviado quando a liga\u00e7\u00e3o regressar.');
    };
    if (!navigator.onLine) {
      try { await queueComment(); finishQueuedComment(); }
      catch (error) { Toast.error(error.message); }
      return;
    }
    const button = document.getElementById('comment-send');
    if (button) { button.disabled = true; button.textContent = '…'; }
    try {
      let mediaAssetId = null;
      let imageReady = false;
      if (this.pendingImage) {
        if (button) button.textContent = 'A enviar imagem…';
        const compressed = await window.ImpactaCompressor.compressImage(this.pendingImage, 0.82);
        if (!compressed?.file) throw new Error('Não foi possível preparar a imagem escolhida.');
        const uploaded = await window.ImpactaApi.uploadMedia(compressed.file, 'photo', 'post');
        mediaAssetId = uploaded?.id || null;
        imageReady = uploaded?.status === 'ready';
        if (!mediaAssetId) throw new Error('O servidor não confirmou o envio da imagem.');
      }
      const response = await window.ImpactaApi.addComment(this._currentPostId, text, mediaAssetId);
      if (response?.queued) { finishQueuedComment(); return; }
      const user = IMPACTA_DATA.currentUser || {};
      const list = document.getElementById('comment-list');
      const row = {
        id: user.id, commentId: response.comment.id, name: user.name, handle: user.handle, initials: user.initials,
        verified: user.verified, avatarUrl: user.avatarUrl, time: 'Agora',
        createdAt: response.comment.createdAt, text: response.comment.content,
        mentions: (response.comment.mentions || []).map((mention) => ({ ...mention, avatarUrl: window.ImpactaApi.mediaUrl(mention.avatarUrl) })),
        mediaUrl: imageReady ? window.ImpactaApi.mediaUrl(response.comment.mediaUrl) : null,
        mediaPending: Boolean(mediaAssetId && !imageReady)
      };
      const empty = list.querySelector('.empty-state');
      if (empty) list.innerHTML = '';
      const wrapper = document.createElement('div');
      wrapper.innerHTML = this._renderComment(row);
      list.appendChild(wrapper.firstElementChild);
      list.scrollTop = list.scrollHeight;
      if (mediaAssetId && !imageReady) void this._watchCommentImage(mediaAssetId, response.comment.id);
      input.value = '';
      this._clearPendingImage();
      this._updateCounter();
      const post = IMPACTA_DATA.posts.find((item) => item.id === this._currentPostId);
      if (post) post.comments = Number(post.comments || 0) + 1;
      document.querySelectorAll('[data-post-id="' + this._currentPostId + '"] [data-action="comment-post"] .action-count').forEach((count) => {
        if (post) count.textContent = formatCount(post.comments);
      });
      window.FeedModule?.syncEngagement?.();
      Haptic.success();
      Toast.success(mediaAssetId && !imageReady ? 'Comentário publicado; a imagem está a ser processada.' : 'Comentário publicado.');
    } catch (error) {
      if (window.ImpactaActionQueue?.isConnectionFailure?.(error)) {
        try { await queueComment(mediaAssetId); finishQueuedComment(); }
        catch (queueError) { Toast.error(queueError.message); }
      } else Toast.error(error.message);
    } finally {
      if (button) {
        button.innerHTML = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z"/></svg>';
        this._updateCounter();
      }
    }
  },

  async _watchCommentImage(mediaAssetId, commentId) {
    for (let attempt = 0; attempt < 90; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      try {
        const result = await window.ImpactaApi.mediaStatus(mediaAssetId);
        const article = document.querySelector('[data-comment-id="' + CSS.escape(commentId) + '"]');
        if (result.status === 'ready') {
          if (article) {
            const image = document.createElement('img');
            image.className = 'comment-item__image';
            image.alt = 'Imagem no comentÃ¡rio';
            image.loading = 'lazy';
            image.src = window.ImpactaApi.mediaUrl('/api/media/' + mediaAssetId);
            article.querySelector('.comment-item__pending')?.replaceWith(image);
          }
          return;
        }
        if (result.status === 'rejected') {
          article?.querySelector('.comment-item__pending')?.replaceWith(document.createTextNode('A imagem nÃ£o passou na validaÃ§Ã£o.'));
          return;
        }
      } catch (_) {
        // Falhas temporárias na consulta não impedem o envio do comentário.
      }
    }
  },

  _renderComment(comment) {
    const exactDate = this._formatDate(comment.createdAt) || (comment.time || '');
    const avatar = comment.avatarUrl
      ? '<img class="comment-item__avatar-image" src="' + escapeHTML(comment.avatarUrl) + '" data-initials="' + escapeHTML(comment.initials || '') + '" alt="" loading="lazy" />'
      : '<div class="avatar-placeholder">' + escapeHTML(comment.initials || '') + '</div>';
    const image = comment.mediaUrl
      ? '<img class="comment-item__image" src="' + escapeHTML(comment.mediaUrl) + '" alt="Imagem no comentário" loading="lazy" />'
      : comment.mediaPending ? '<span class="comment-item__pending">A validar imagem…</span>' : '';
    const verified = comment.verified
      ? '<span class="profile-verified-badge" role="img" aria-label="Conta verificada">' + ICONS.verified + '</span>' : '';
    return '<article class="comment-item" data-comment-id="' + escapeHTML(comment.commentId || '') + '">' +
      '<div class="avatar avatar--sm comment-item__avatar">' + avatar + '</div>' +
      '<div class="comment-item__body"><div class="comment-item__meta">' +
      '<button type="button" class="comment-author-link" data-action="view-profile" data-user-id="' + escapeHTML(comment.id) +
      '" data-user-name="' + escapeHTML(comment.name || '') + '" data-user-handle="' + escapeHTML(comment.handle || '') +
      '" data-user-initials="' + escapeHTML(comment.initials || '') + '" data-user-avatar="' + escapeHTML(comment.avatarUrl || '') +
      '" data-user-verified="' + Boolean(comment.verified) + '"><span data-translate-ignore>' + escapeHTML(comment.name || '') + '</span>' + verified + '</button>' +
      '<time datetime="' + escapeHTML(comment.createdAt || '') + '" title="' + escapeHTML(comment.time || exactDate) + '">' + escapeHTML(exactDate) + '</time>' +
      '</div>' + (comment.text ? '<p class="comment-body-text">' + this._renderCommentText(comment.text, comment.mentions) + '</p>' : '') + image + '</div></article>';
  },

  _renderCommentText(value, mentions = []) {
    const text = String(value || '');
    const profiles = new Map((Array.isArray(mentions) ? mentions : [])
      .filter((mention) => mention?.id && mention?.handle)
      .map((mention) => [String(mention.handle).replace(/^@/, '').toLowerCase(), mention]));
    if (!profiles.size) return escapeHTML(text);

    const pattern = /(^|[\s([{])@([a-zA-Z0-9._]{2,30})/g;
    let output = '';
    let lastIndex = 0;
    let match;
    while ((match = pattern.exec(text)) !== null) {
      const handle = match[2].replace(/\.+$/, '');
      const mention = profiles.get(handle.toLowerCase());
      if (!mention) continue;

      const start = match.index + match[1].length;
      const end = start + handle.length + 1;
      output += escapeHTML(text.slice(lastIndex, start));
      output += '<button type="button" class="comment-mention-link" data-action="view-profile" data-user-id="' + escapeHTML(mention.id) +
        '" data-user-name="' + escapeHTML(mention.name || handle) + '" data-user-handle="@' + escapeHTML(mention.handle || handle) +
        '" data-user-initials="' + escapeHTML(mention.initials || '') + '" data-user-avatar="' + escapeHTML(mention.avatarUrl || '') +
        '" data-user-verified="' + Boolean(mention.verified) + '" title="Ver perfil de @' + escapeHTML(handle) + '"><span data-translate-ignore>@' + escapeHTML(handle) + '</span></button>';
      lastIndex = end;
    }
    return output + escapeHTML(text.slice(lastIndex));
  },
};

window.CommentModal = CommentModal;


/* ════════════════════════════════════════════
   COMPRESSOR WEBP PARA DOCUMENTOS E IMAGENS
   Reduz o consumo de megas convertendo imagens pesadas para WebP leve
   ════════════════════════════════════════════ */
const ImpactaCompressor = {
  async compressImage(file, quality = 0.82) {
    if (!file || !file.type.startsWith('image/')) return null;
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          let w = img.width;
          let h = img.height;
          const maxDim = 1920;
          if (w > maxDim || h > maxDim) {
            if (w > h) {
              h = Math.round((h * maxDim) / w);
              w = maxDim;
            } else {
              w = Math.round((w * maxDim) / h);
              h = maxDim;
            }
          }
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);

          canvas.toBlob((blob) => {
            if (blob) {
              const origKb = Math.round(file.size / 1024);
              const compKb = Math.round(blob.size / 1024);
              const percent = Math.max(0, Math.round((1 - blob.size / file.size) * 100));
              const webpFile = new File([blob], file.name.replace(/\.[^/.]+$/, "") + ".webp", { type: 'image/webp' });
              
              resolve({
                file: webpFile,
                blob: blob,
                dataUrl: canvas.toDataURL('image/webp', quality),
                name: webpFile.name,
                origSizeStr: origKb >= 1024 ? (origKb / 1024).toFixed(1) + ' MB' : origKb + ' KB',
                compSizeStr: compKb >= 1024 ? (compKb / 1024).toFixed(1) + ' MB' : compKb + ' KB',
                savedPercent: percent
              });
            } else {
              resolve(null);
            }
          }, 'image/webp', quality);
        };
        img.onerror = () => resolve(null);
        img.src = e.target.result;
      };
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(file);
    });
  },

  /**
   * Comprime e recorta ao centro a fotografia de perfil quadrada (máx. 400 px, WebP).
   * @param {File} file - Ficheiro de imagem
   * @param {number} quality - Qualidade WebP entre 0 e 1; valor predefinido: 0,80.
   * @param {number} maxDim - Dimensão máxima do lado; valor predefinido: 400 px.
   * @returns {Promise<{dataUrl: string, file: File, blob: Blob}|null>}
   */
  async compressAvatar(file, quality = 0.80, maxDim = 400) {
    if (!file || !file.type.startsWith('image/')) return null;
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          const w = img.width;
          const h = img.height;
          const minSide = Math.min(w, h);
          const sx = Math.floor((w - minSide) / 2);
          const sy = Math.floor((h - minSide) / 2);
          const size = Math.min(minSide, maxDim);
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
          canvas.toBlob((blob) => {
            if (blob) {
              const webpFile = new File([blob], file.name.replace(/\.[^/.]+$/, '') + '_avatar.webp', { type: 'image/webp' });
              resolve({ dataUrl: canvas.toDataURL('image/webp', quality), file: webpFile, blob });
            } else {
              resolve(null);
            }
          }, 'image/webp', quality);
        };
        img.onerror = () => resolve(null);
        img.src = e.target.result;
      };
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(file);
    });
  },
};

window.ImpactaCompressor = ImpactaCompressor;

/* ════════════════════════════════════════════
   JANELA DE CRIAÇÃO DE PUBLICAÇÃO (com gravador MediaRecorder)
   ════════════════════════════════════════════ */
const CreatePostModal = {
  overlay: null,
  activeMediaType: null,
  attachedFileData: null,
  pendingImageUploads: [],
  mediaRecorder: null,
  audioChunks: [],
  recordInterval: null,
  recordSeconds: 0,
  audioPreviewAudio: null,

  init() {
    this.overlay = document.createElement('div');
    this.overlay.className = 'modal-overlay';
    this.overlay.id = 'full-create-modal';
    this.overlay.innerHTML = `
      <div class="bottom-sheet" style="max-height:92dvh; display:flex; flex-direction:column;">
        <div class="bottom-sheet__handle"></div>
        <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:18px; flex-shrink:0;">
          <div style="display:flex; align-items:center; gap:8px;">
            <span style="font-size:22px;">🎓</span>
            <h2 style="font-size:18px; font-weight:800; color:var(--color-text-primary);">Criar uma publicação</h2>
          </div>
          <button id="create-post-close" class="filter-panel__close" aria-label="Fechar">
            ${ICONS.close}
          </button>
        </div>

        <!-- Dados do utilizador -->
        <div style="display:flex; align-items:center; gap:12px; margin-bottom:16px; flex-shrink:0;">
          <div class="avatar avatar--md" id="create-post-avatar"></div>
          <div>
            <div id="create-post-name" style="font-size:15px; font-weight:700; color:var(--color-text-primary);"></div>
            <div id="create-post-meta" style="font-size:12px; color:var(--color-primary); font-weight:600;"></div>
          </div>
        </div>

        <label class="create-post-topic-field" for="create-post-subject">
          <span>Área temática (opcional)</span>
          <select class="create-post-topic-select" id="create-post-subject">
            <option value="">Escolhe a área do conteúdo</option>
            <option value="Educação">Educação</option>
            <option value="Economia">Economia</option>
            <option value="Direito">Direito</option>
            <option value="Engenharia">Engenharia</option>
            <option value="Saúde">Saúde</option>
            <option value="Tecnologia">Tecnologia</option>
            <option value="Ciências">Ciências</option>
            <option value="Agricultura">Agricultura</option>
            <option value="Humanidades">Humanidades</option>
            <option value="Artes e Comunicação">Artes e Comunicação</option>
            <option value="Outros">Outros</option>
          </select>
        </label>

        <!-- Campo de texto -->
        <textarea id="create-post-text" placeholder="Qual é a dúvida, reflexão ou dica de estudo para hoje? Usa hashtags para organizar por matéria..." style="flex:1; min-height:110px; resize:none; background:var(--color-surface); border:1.5px solid var(--color-border); border-radius:16px; padding:16px; font-size:15px; font-family:var(--font-family); color:var(--color-text-primary); line-height:1.6; margin-bottom:12px; transition:all 0.2s;"></textarea>

        <!-- Caixa de Pré-visualização de Anexo -->
        <div id="create-post-attachment-box" class="create-post-attachment-box" style="display:none;">
          <div class="create-post-attachment-info">
            <span id="attachment-icon">📎</span>
            <span id="attachment-label" class="create-post-attachment-name">Ficheiro seleccionado</span>
          </div>
          <div id="create-post-image-previews" class="create-post-image-previews" hidden></div>
          <button type="button" id="attachment-remove-btn" class="create-post-attachment-remove" title="Remover anexo">✕</button>
        </div>

        <!-- Indicador de optimização WebP. -->
        <div id="create-post-webp-badge" class="create-post-webp-badge" style="display:none;"></div>

        <!-- Interface de Gravação Nativa MediaRecorder -->
        <div id="create-post-audio-recorder" class="create-post-audio-recorder" style="display:none;">
          <div class="recorder-top-bar">
            <div class="recorder-status-wrap">
              <span class="rec-pulse-dot" id="rec-pulse-indicator"></span>
              <span id="recorder-status-text" class="recorder-status-text">Pronto para gravar áudio</span>
            </div>
            <span id="recorder-timer" class="recorder-timer">00:00</span>
          </div>

          <!-- Visualização das ondas sonoras durante a gravação -->
          <div class="recorder-waveform" id="recorder-waveform">
            ${Array.from({length: 22}, () => '<div class="rec-bar"></div>').join('')}
          </div>

          <div class="recorder-actions">
            <button type="button" class="btn-rec-control btn-rec-record" id="btn-start-record">
              🎙️ Gravar no Navegador
            </button>
            <button type="button" class="btn-rec-control btn-rec-stop" id="btn-stop-record" style="display:none;">
              ⏹️ Parar & Anexar
            </button>
            <button type="button" class="btn-rec-control btn-rec-play" id="btn-preview-record" style="display:none;">
              ▶️ Ouvir Gravação
            </button>
            <button type="button" class="btn-rec-control btn-rec-file" id="btn-upload-audio-file">
              📁 Ficheiro MP3
            </button>
          </div>
        </div>

        <!-- Inputs de arquivo escondidos -->
        <input type="file" id="create-post-file-image" accept="image/*" multiple style="display:none;">
        <input type="file" id="create-post-file-video" accept="video/*" style="display:none;">
        <input type="file" id="create-post-file-pdf" accept=".pdf,.epub,application/pdf,application/epub+zip" style="display:none;">
        <input type="file" id="create-post-file-audio" accept="audio/*,.mp3,.wav,.m4a" style="display:none;">

        <section class="create-post-hashtag-guide" aria-label="Ajuda para usar hashtags">
          <button type="button" class="create-post-hashtag-guide__toggle" data-hashtag-guide-toggle aria-expanded="false" aria-controls="create-post-hashtag-guide-details">
            <span>Dica: usa hashtags para organizar por tema</span><span class="create-post-hashtag-guide__more" data-hashtag-guide-label>Ver mais</span>
          </button>
          <div class="create-post-hashtag-guide__details" id="create-post-hashtag-guide-details" hidden>
        <!-- Hashtags temáticas sugeridas -->
        <div class="create-post-hashtag-suggestions" aria-label="Sugestões de hashtags">
          <button type="button" class="create-hashtag-chip" data-tag="#EconomiaAngola">#EconomiaAngola</button>
          <button type="button" class="create-hashtag-chip" data-tag="#DireitoAngolano">#DireitoAngolano</button>
          <button type="button" class="create-hashtag-chip" data-tag="#EngenhariaCivil">#EngenhariaCivil</button>
          <button type="button" class="create-hashtag-chip" data-tag="#Educacao">#Educacao</button>
          <button type="button" class="create-hashtag-chip" data-tag="#Saude">#Saude</button>
          <button type="button" class="create-hashtag-chip" data-tag="#Tecnologia">#Tecnologia</button>
          <button type="button" class="create-hashtag-chip" data-tag="#ExamesNacionais">#ExamesNacionais</button>
          <button type="button" class="create-hashtag-chip" data-tag="#MaterialDeEstudo">#MaterialDeEstudo</button>
        </div>
        <p class="create-post-hashtag-help">Dica: escolhe a área e usa hashtags que descrevam o conteúdo, como <strong>#EconomiaAngola</strong>, <strong>#DireitoAngolano</strong> ou <strong>#EngenhariaCivil</strong>. Evita nomes pessoais e tags sem relação com a publicação.</p>

          </div>
        </section>

        <!-- Opções de anexos com ícones consistentes com a interface -->
        <div class="create-post-media-grid" style="grid-template-columns: repeat(4, 1fr);">
          <button type="button" class="create-post-media-btn" id="create-media-img" data-media="image">
            <span class="media-icon">📷</span> Imagem
          </button>
          <button type="button" class="create-post-media-btn" id="create-media-vid" data-media="video">
            <span class="media-icon">🎥</span> Vídeo
          </button>
          <button type="button" class="create-post-media-btn" id="create-media-pdf" data-media="pdf">
            <span class="media-icon">📄</span> E-book / PDF
          </button>
          <button type="button" class="create-post-media-btn" id="create-media-audio" data-media="audio">
            <span class="media-icon">🎙️</span> Áudio-Aula
          </button>
        </div>
        <p class="create-post-media-limits">Vídeos curtos: até 1 minuto (60 segundos) e 25 MB · foto 5 MB · PDF 20 MB.</p>

        <!-- Botão Publicar -->
        <button id="create-post-submit" class="btn btn--primary btn--full btn--lg" style="padding:15px; border-radius:var(--radius-lg); font-size:16px; font-weight:700; box-shadow:0 6px 20px rgba(91,75,219,0.35);">
          Publicar na Impactaao
        </button>
      </div>
    `;
    document.body.appendChild(this.overlay);

    // Eventos de fecho da janela.
    this.overlay.addEventListener('click', (e) => { if (e.target === this.overlay) this.close(); });
    document.getElementById('create-post-close').addEventListener('click', () => this.close());
    document.getElementById('create-post-submit').addEventListener('click', () => this._submit());

    // Botões de anexos.
    const mediaBtns = this.overlay.querySelectorAll('.create-post-media-btn');
    mediaBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        const type = btn.dataset.media;
        if (this.activeMediaType === type) {
          if (type === 'audio') {
            const recEl = document.getElementById('create-post-audio-recorder');
            if (recEl) recEl.style.display = recEl.style.display === 'none' ? 'block' : 'none';
          } else {
            const fileInput = document.getElementById(`create-post-file-${type}`);
            if (fileInput) fileInput.click();
          }
        } else {
          this.setMediaType(type, type !== 'audio');
        }
      });
    });

    const rejectOversizeFile = (file, kind, input) => {
      const limit = window.ImpactaApi?.mediaLimits?.[kind];
      if (!limit || file.size <= limit) return false;
      const maxMb = Math.round(limit / (1024 * 1024));
      const label = { photo: 'A foto', video: 'O vídeo curto', ebook: 'O PDF/e-book' }[kind] || 'O ficheiro';
      if (window.Toast) window.Toast.error(`${label} deve ter no máximo ${maxMb} MB.`);
      input.value = '';
      this.attachedFileData = null;
      this.setMediaType(null);
      return true;
    };

    // Envia os originais; só usa conversões sem perdas quando reduzem o tamanho.
    const imageInput = document.getElementById('create-post-file-image');
    if (imageInput) {
      imageInput.addEventListener('change', (e) => {
        const files = Array.from(e.target.files || []);
        imageInput.value = '';
        if (!files.length) return;
        const existing = this.attachedFileData?.type === 'image' ? (this.attachedFileData.previews || []) : [];
        const previews = existing.slice();
        const existingKeys = new Set(existing.map((entry) => `${entry.file.name}|${entry.file.size}|${entry.file.lastModified}`));
        const limit = window.ImpactaApi?.mediaLimits?.photo || 5 * 1024 * 1024;
        let rejectedSize = false;
        let reachedLimit = false;
        for (const file of files) {
          if (file.size > limit) { rejectedSize = true; continue; }
          const key = `${file.name}|${file.size}|${file.lastModified}`;
          if (existingKeys.has(key)) continue;
          if (previews.length >= 10) { reachedLimit = true; break; }
          existingKeys.add(key);
          previews.push({ file, previewUrl: URL.createObjectURL(file) });
        }
        if (rejectedSize && window.Toast) window.Toast.error('Cada imagem deve ter no máximo 5 MB. As imagens válidas foram mantidas.');
        if (reachedLimit && window.Toast) window.Toast.warning('Uma publicação pode ter no máximo 10 imagens.');
        if (!previews.length) return;
        const totalBytes = previews.reduce((sum, entry) => sum + entry.file.size, 0);
        const sizeLabel = totalBytes < 1024 * 1024 ? `${Math.max(1, Math.round(totalBytes / 1024))} KB` : `${(totalBytes / (1024 * 1024)).toFixed(1)} MB`;
        this.attachedFileData = {
          name: previews.length === 1 ? previews[0].file.name : `${previews.length} imagens selecionadas`,
          size: sizeLabel,
          type: 'image',
          file: previews.length === 1 ? previews[0].file : null,
          files: previews.map((entry) => entry.file),
          previews
        };
        const previewBox = document.getElementById('create-post-attachment-box');
        if (previewBox) previewBox.style.display = 'flex';
        const previewLabel = document.getElementById('attachment-label');
        if (previewLabel) previewLabel.textContent = `${previews.length} ${previews.length === 1 ? 'imagem' : 'imagens'} · ${sizeLabel}`;
        const imagePreviews = document.getElementById('create-post-image-previews');
        if (imagePreviews) {
          imagePreviews.innerHTML = previews.map((entry, index) => `<img src="${escapeHTML(entry.previewUrl)}" alt="Pré-visualização da imagem ${index + 1}" />`).join('');
          imagePreviews.hidden = false;
        }
        previewBox?.classList.add('has-image-previews');
        const webpBadge = document.getElementById('create-post-webp-badge');
        if (webpBadge) {
          webpBadge.style.display = 'block';
          webpBadge.textContent = 'A imagem original será preservada; o servidor tentará optimização sem perdas.';
        }
      });
    }

    ['video', 'pdf', 'audio'].forEach((type) => {
      const input = document.getElementById('create-post-file-' + type);
      if (!input) return;
      input.addEventListener('change', (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const uploadKind = type === 'pdf' ? 'ebook' : type;
        if (uploadKind !== 'audio' && rejectOversizeFile(file, uploadKind, input)) return;
        this.attachedFileData = {
          name: file.name,
          size: (file.size / (1024 * 1024)).toFixed(1) + ' MB',
          type,
          file
        };
        const previewLabel = document.getElementById('attachment-label');
        if (previewLabel) previewLabel.textContent = file.name + ' (' + this.attachedFileData.size + ')';
      });
    });
    // Controlos do gravador de áudio MediaRecorder.
    this._bindAudioRecorderEvents();

    // Remover anexo
    const removeBtn = document.getElementById('attachment-remove-btn');
    if (removeBtn) {
      removeBtn.addEventListener('click', () => {
        this.setMediaType(null);
        ['image', 'video', 'pdf', 'audio'].forEach(t => {
          const input = document.getElementById(`create-post-file-${t}`);
          if (input) input.value = '';
        });
        const webpBadge = document.getElementById('create-post-webp-badge');
        if (webpBadge) webpBadge.style.display = 'none';
        this._stopAudioRecording(true);
      });
    }

    const hashtagGuideToggle = this.overlay.querySelector('[data-hashtag-guide-toggle]');
    const hashtagGuideDetails = this.overlay.querySelector('#create-post-hashtag-guide-details');
    hashtagGuideToggle?.addEventListener('click', () => {
      const expanded = hashtagGuideToggle.getAttribute('aria-expanded') !== 'true';
      hashtagGuideToggle.setAttribute('aria-expanded', String(expanded));
      if (hashtagGuideDetails) hashtagGuideDetails.hidden = !expanded;
      const label = hashtagGuideToggle.querySelector('[data-hashtag-guide-label]');
      if (label) label.textContent = expanded ? 'Ver menos' : 'Ver mais';
    });

    // Etiquetas de hashtags.
    this.overlay.querySelectorAll('.create-hashtag-chip').forEach(chip => {
      chip.addEventListener('click', () => {
        const ta = document.getElementById('create-post-text');
        if (ta) {
          const tag = chip.dataset.tag;
          if (!ta.value.includes(tag)) {
            ta.value = (ta.value ? ta.value.trim() + ' ' : '') + tag + ' ';
            ta.focus();
          }
        }
      });
    });

    // Estilo de foco do campo de texto.
    const ta = document.getElementById('create-post-text');
    if (ta) {
      ta.addEventListener('focus', () => ta.style.borderColor = 'var(--color-primary)');
      ta.addEventListener('blur',  () => ta.style.borderColor = 'var(--color-border)');
    }
  },

  _bindAudioRecorderEvents() {
    const btnStart = document.getElementById('btn-start-record');
    const btnStop = document.getElementById('btn-stop-record');
    const btnPreview = document.getElementById('btn-preview-record');
    const btnUpload = document.getElementById('btn-upload-audio-file');

    if (btnStart) btnStart.addEventListener('click', () => this._startAudioRecording());
    if (btnStop) btnStop.addEventListener('click', () => this._stopAudioRecording(false));
    if (btnPreview) btnPreview.addEventListener('click', () => this._previewAudioRecording());
    if (btnUpload) {
      btnUpload.addEventListener('click', () => {
        const input = document.getElementById('create-post-file-audio');
        if (input) input.click();
      });
    }
  },

  async _startAudioRecording() {
    try {
      this.audioChunks = [];
      this.recordSeconds = 0;

      const timerEl = document.getElementById('recorder-timer');
      const statusText = document.getElementById('recorder-status-text');
      const pulse = document.getElementById('rec-pulse-indicator');
      const btnStart = document.getElementById('btn-start-record');
      const btnStop = document.getElementById('btn-stop-record');
      const btnPreview = document.getElementById('btn-preview-record');
      const waveform = document.getElementById('recorder-waveform');

      if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        this.mediaStream = stream;
        this.mediaRecorder = new MediaRecorder(stream);

        this.mediaRecorder.ondataavailable = (e) => {
          if (e.data.size > 0) this.audioChunks.push(e.data);
        };
        this.mediaRecorder.onstop = () => {
          const audioBlob = new Blob(this.audioChunks, { type: 'audio/webm' });
          const audioUrl = URL.createObjectURL(audioBlob);
          this.recordedAudioUrl = audioUrl;

          const durationStr = `0:${this.recordSeconds < 10 ? '0' : ''}${this.recordSeconds}`;
          this.attachedFileData = {
            name: `Audio_Aula_${Date.now()}.webm`,
            size: `${(audioBlob.size / 1024).toFixed(0)} KB`,
            type: 'audio',
            duration: durationStr,
            blob: audioBlob,
            url: audioUrl
          };
          const previewLabel = document.getElementById('attachment-label');
          const previewBox = document.getElementById('create-post-attachment-box');
          if (previewLabel) previewLabel.textContent = `🎙️ Áudio gravado com microfone (${durationStr} · ${this.attachedFileData.size})`;
          if (previewBox) previewBox.style.display = 'flex';

          if (btnPreview) {
            btnPreview.style.display = 'inline-flex';
            btnPreview.textContent = '▶️ Ouvir Gravação';
          }
          if (statusText) statusText.textContent = `✅ Áudio-aula gravada (${durationStr})`;
        };
        this.mediaRecorder.start();
      } else {
        // Usa um exemplo simulado se o navegador bloquear o microfone em ambiente local.
        this._isSimulatedRecording = true;
      }

      if (btnStart) btnStart.style.display = 'none';
      if (btnStop) btnStop.style.display = 'inline-flex';
      if (btnPreview) btnPreview.style.display = 'none';
      if (pulse) pulse.classList.add('recording');
      if (statusText) statusText.textContent = 'A gravar áudio do microfone...';
      if (waveform) waveform.classList.add('active');

      this.recordInterval = setInterval(() => {
        this.recordSeconds++;
        const mins = Math.floor(this.recordSeconds / 60);
        const secs = this.recordSeconds % 60;
        if (timerEl) {
          timerEl.textContent = `${mins < 10 ? '0' : ''}${mins}:${secs < 10 ? '0' : ''}${secs}`;
        }
      }, 1000);

      if (window.Haptic) window.Haptic.medium();
      if (window.Toast) window.Toast.info('🎙️ Gravação iniciada! Fala diretamente ao microfone.', 3000);

    } catch (err) {
      console.warn('[IMPACTA AudioRecorder] Permissão de microfone não autorizada ou indisponível:', err);
      // Usa um exemplo demonstrativo sem interromper a aplicação.
      if (window.Toast) window.Toast.warning('Microfone não acessível. Podes anexar um ficheiro MP3 gravado!', 4000);
      const input = document.getElementById('create-post-file-audio');
      if (input) input.click();
    }
  },

  _stopAudioRecording(discard = false) {
    if (this.recordInterval) {
      clearInterval(this.recordInterval);
      this.recordInterval = null;
    }

    const pulse = document.getElementById('rec-pulse-indicator');
    const waveform = document.getElementById('recorder-waveform');
    const btnStart = document.getElementById('btn-start-record');
    const btnStop = document.getElementById('btn-stop-record');
    const statusText = document.getElementById('recorder-status-text');

    if (pulse) pulse.classList.remove('recording');
    if (waveform) waveform.classList.remove('active');
    if (btnStart) btnStart.style.display = 'inline-flex';
    if (btnStop) btnStop.style.display = 'none';

    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      this.mediaRecorder.stop();
      if (this.mediaStream) {
        this.mediaStream.getTracks().forEach(track => track.stop());
      }
    } else if (this._isSimulatedRecording && !discard) {
      const durationStr = `0:${this.recordSeconds < 10 ? '0' : ''}${Math.max(15, this.recordSeconds)}`;
      this.attachedFileData = {
        name: `Audio_Aula_Exame_${Date.now()}.mp3`,
        size: '180 KB',
        type: 'audio',
        duration: durationStr
      };
      const previewLabel = document.getElementById('attachment-label');
      const previewBox = document.getElementById('create-post-attachment-box');
      if (previewLabel) previewLabel.textContent = `🎙️ Áudio gravado (${durationStr} · 180 KB)`;
      if (previewBox) previewBox.style.display = 'flex';
      if (statusText) statusText.textContent = `✅ Áudio-aula gravada (${durationStr})`;
    }

    if (discard) {
      this.attachedFileData = null;
      if (this.audioPreviewAudio) {
        this.audioPreviewAudio.pause();
        this.audioPreviewAudio = null;
      }
      const previewBox = document.getElementById('create-post-attachment-box');
      if (previewBox) previewBox.style.display = 'none';
      if (statusText) statusText.textContent = 'Pronto para gravar áudio';
      const timerEl = document.getElementById('recorder-timer');
      if (timerEl) timerEl.textContent = '00:00';
    } else {
      if (window.Toast) window.Toast.success('Áudio-aula pronta para publicar! 🎙️');
      if (window.Haptic) window.Haptic.success();
    }
  },

  _previewAudioRecording() {
    if (!this.recordedAudioUrl) {
      if (window.Toast) window.Toast.info('▶️ A reproduzir prévia da gravação...', 2500);
      return;
    }

    if (this.audioPreviewAudio && !this.audioPreviewAudio.paused) {
      this.audioPreviewAudio.pause();
      const btnPreview = document.getElementById('btn-preview-record');
      if (btnPreview) btnPreview.textContent = '▶️ Ouvir Gravação';
    } else {
      this.audioPreviewAudio = new Audio(this.recordedAudioUrl);
      this.audioPreviewAudio.play();
      const btnPreview = document.getElementById('btn-preview-record');
      if (btnPreview) btnPreview.textContent = '⏸️ Pausar Prévia';
      this.audioPreviewAudio.onended = () => {
        if (btnPreview) btnPreview.textContent = '▶️ Ouvir Gravação';
      };
    }
  },

  _clearImageAttachmentPreview() {
    this.pendingImageUploads = [];
    (this.attachedFileData?.previews || []).forEach((entry) => {
      if (entry.previewUrl) URL.revokeObjectURL(entry.previewUrl);
    });
    const imagePreviews = document.getElementById('create-post-image-previews');
    if (imagePreviews) {
      imagePreviews.replaceChildren();
      imagePreviews.hidden = true;
    }
    document.getElementById('create-post-attachment-box')?.classList.remove('has-image-previews');
  },

  setMediaType(type, promptFile = false) {
    if (this.attachedFileData && this.attachedFileData.type !== type) {
      if (this.attachedFileData.type === 'image') this._clearImageAttachmentPreview();
      this.attachedFileData = null;
    }
    this.activeMediaType = type;
    const mediaBtns = this.overlay.querySelectorAll('.create-post-media-btn');
    mediaBtns.forEach(b => b.classList.toggle('active', b.dataset.media === type));

    const previewBox = document.getElementById('create-post-attachment-box');
    const previewLabel = document.getElementById('attachment-label');
    const previewIcon = document.getElementById('attachment-icon');
    const ta = document.getElementById('create-post-text');
    const audioRecBox = document.getElementById('create-post-audio-recorder');
    const webpBadge = document.getElementById('create-post-webp-badge');

    if (webpBadge && type !== 'image') webpBadge.style.display = 'none';

    if (!type || type === 'text') {
      this.activeMediaType = null;
      this.attachedFileData = null;
      if (previewBox) previewBox.style.display = 'none';
      if (audioRecBox) audioRecBox.style.display = 'none';
      if (ta) ta.placeholder = 'Qual é a dúvida, reflexão ou dica de estudo para hoje? Usa hashtags para organizar por matéria...';
      return;
    }

    if (audioRecBox) {
      audioRecBox.style.display = (type === 'audio') ? 'block' : 'none';
    }

    if (previewBox && (this.attachedFileData || type !== 'audio')) {
      previewBox.style.display = 'flex';
    } else if (previewBox && type === 'audio' && !this.attachedFileData) {
      previewBox.style.display = 'none';
    }

    if (type === 'image') {
      if (previewIcon) previewIcon.textContent = '📷';
      if (previewLabel) previewLabel.textContent = this.attachedFileData?.name || 'Imagem seleccionada · Toca para escolher uma foto ou imagem';
      if (ta) ta.placeholder = 'Descreve a imagem, o material de estudo ou o esquema...';
    } else if (type === 'video') {
      if (previewIcon) previewIcon.textContent = '🎥';
      if (previewLabel) previewLabel.textContent = this.attachedFileData?.name || 'Vídeo curto de estudo · Toca para escolher um vídeo';
      if (ta) ta.placeholder = 'Partilha uma breve explicação em vídeo ou dica rápida de estudo...';
    } else if (type === 'pdf') {
      if (previewIcon) previewIcon.textContent = '📄';
      if (previewLabel) previewLabel.textContent = this.attachedFileData?.name || 'Material de estudo ou ficheiro de exame (PDF)';
      if (ta) ta.placeholder = 'Descreve este material (ex.: resumo de Cálculo I, UAN 2024)...';
    } else if (type === 'audio') {
      if (previewIcon) previewIcon.textContent = '🎙️';
      if (previewLabel) previewLabel.textContent = this.attachedFileData?.name || 'Áudio-Aula ou Nota de Voz (MP3)';
      if (ta) ta.placeholder = 'Explica brevemente o conteúdo deste áudio gravado...';
    }

    if (promptFile && type !== 'audio') {
      const fileInput = document.getElementById(`create-post-file-${type}`);
      if (fileInput) fileInput.click();
    }
    window.I18n?.applyDOM(this.overlay);
  },

  open(initialType = 'text') {
    const user = IMPACTA_DATA.currentUser || {};
    const avatar = document.getElementById('create-post-avatar');
    if (avatar) {
      avatar.innerHTML = user.avatarUrl
        ? `<img src="${escapeHTML(user.avatarUrl)}" alt="" class="sidebar-avatar-img" />`
        : `<div class="avatar-placeholder">${escapeHTML(user.initials || '')}</div>`;
    }
    const name = document.getElementById('create-post-name');
    const meta = document.getElementById('create-post-meta');
    if (name) {
      name.textContent = user.name || '';
      if (user.verified && ICONS.verified) {
        const badge = document.createElement('span');
        badge.className = 'profile-verified-badge';
        badge.setAttribute('role', 'img');
        badge.setAttribute('aria-label', 'Conta verificada');
        badge.innerHTML = ICONS.verified;
        name.append(document.createTextNode(' '), badge);
      }
    }
    if (meta) meta.textContent = user.faculty || user.academicMajor || user.academic_major || '';
    this.overlay.classList.add('open');
    document.body.classList.add('modal-open');
    if (window.Haptic) window.Haptic.light();

    if (initialType && initialType !== 'text') {
      this.setMediaType(initialType, false);
    } else {
      this.setMediaType(null);
    }

    setTimeout(() => {
      const ta = document.getElementById('create-post-text');
      if (ta) ta.focus();
    }, 350);
  },

  close() {
    this.overlay.classList.remove('open');
    document.body.classList.remove('modal-open');
    if (window.Haptic) window.Haptic.light();
  },

  async _watchMediaProcessing(mediaAssetId) {
    const mediaAssetIds = (Array.isArray(mediaAssetId) ? mediaAssetId : [mediaAssetId]).filter(Boolean);
    if (!mediaAssetIds.length) return;
    const refreshPostViews = async () => {
      const freshData = await window.ImpactaApi.bootstrap();
      Object.assign(IMPACTA_DATA, freshData);
      const pageId = window.ImpactaApp?.currentPage;
      const page = pageId ? document.getElementById('page-' + pageId) : null;
      if (page && ['home', 'discover', 'search', 'profile', 'reels'].includes(pageId)) {
        if (pageId !== 'home') delete page.dataset.rendered;
        window.ImpactaApp._renderPage(pageId, page);
      }
    };
    try {
      for (let attempt = 0; attempt < 120; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 3000));
        const states = await Promise.all(mediaAssetIds.map((id) => window.ImpactaApi.mediaStatus(id)));
        const state = {
          status: states.every((item) => item.status === 'ready' || item.status === 'rejected')
            ? (states.some((item) => item.status === 'rejected') ? 'rejected' : 'ready')
            : 'quarantined'
        };
        if (state.status === 'ready') {
          if (window.Toast) window.Toast.success('O anexo foi validado e já está disponível na publicação.');
          await refreshPostViews();
          return;
        }
        if (state.status === 'rejected') {
          await refreshPostViews();
          if (window.Toast) window.Toast.error('A publicação está feita, mas o anexo não passou na validação.');
          return;
        }
      }
      if (window.Toast) window.Toast.info('A publicação já está feita. O anexo continua em processamento e ficará disponível quando estiver pronto.');
    } catch (_) {
      // A publicação continua disponível; o estado do anexo pode ser consultado numa visita posterior.
    }
  },

  async _waitForVideoReady(mediaAssetId, button) {
    for (let attempt = 0; attempt < 90; attempt += 1) {
      if (button) button.textContent = 'A preparar o vídeo…';
      const state = await window.ImpactaApi.mediaStatus(mediaAssetId);
      if (state.status === 'ready') return state;
      if (state.status === 'rejected') {
        this.pendingMediaUpload = null;
        throw new Error('O vídeo não passou na validação. Escolhe outro ficheiro.');
      }
      if (state.status !== 'quarantined') throw new Error('Não foi possível validar o vídeo. Tenta novamente.');
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    throw new Error('O vídeo continua a ser preparado. O ficheiro ficou guardado; tenta publicar novamente dentro de momentos.');
  },

  async _submit() {
    const text = document.getElementById('create-post-text')?.value.trim() || '';
    const subject = document.getElementById('create-post-subject')?.value.trim() || '';
    const attachment = this.attachedFileData;
    let file = attachment?.file || attachment?.blob || null;
    const imageFiles = attachment?.type === 'image' && Array.isArray(attachment.files) ? attachment.files : [];
    const filesToUpload = imageFiles.length ? imageFiles : (file ? [file] : []);
    const selectedType = attachment?.type || this.activeMediaType;
    if (file && typeof Blob !== 'undefined' && file instanceof Blob && !(file instanceof File)) {
      file = new File([file], attachment?.name || 'audio-aula.webm', { type: file.type || 'audio/webm' });
    }
    if ((this.activeMediaType || attachment) && !filesToUpload.length) {
      if (window.Toast) window.Toast.error('Escolhe um ficheiro ou grava o áudio antes de publicar.');
      return;
    }
    if (!text && !filesToUpload.length) {
      if (window.Toast) window.Toast.error('Escreve o conteúdo ou anexa um ficheiro.');
      return;
    }

    const btn = document.getElementById('create-post-submit');
    const previous = btn?.textContent;
    if (btn) { btn.disabled = true; btn.textContent = filesToUpload.length ? 'A enviar ficheiro…' : 'A publicar…'; }
    let mediaAssetId = null;
    const mediaAssetIds = [];
    let mediaPending = false;
    let postType = 'standard';
    if (selectedType === 'video') postType = 'reel';
    else if (selectedType === 'audio') postType = 'audio_note';
    else if (selectedType === 'pdf') postType = 'resource';
    const queuePost = () => window.ImpactaActionQueue.enqueue('post', {
      content: text, subject, postType,
      ...(mediaAssetId ? { mediaAssetId } : {}),
      ...(mediaAssetIds.length ? { mediaAssetIds: [...mediaAssetIds] } : {})
    }, filesToUpload);
    const clearQueuedPost = () => {
      this.pendingMediaUpload = null;
      this.pendingImageUploads = [];
      this.close();
      const textarea = document.getElementById('create-post-text');
      if (textarea) textarea.value = '';
      const subjectSelect = document.getElementById('create-post-subject');
      if (subjectSelect) subjectSelect.value = '';
      this.setMediaType(null);
      ['image', 'video', 'pdf', 'audio'].forEach((type) => {
        const input = document.getElementById('create-post-file-' + type);
        if (input) input.value = '';
      });
      const webpBadge = document.getElementById('create-post-webp-badge');
      if (webpBadge) webpBadge.style.display = 'none';
    };
    if (!navigator.onLine) {
      try {
        await queuePost();
        clearQueuedPost();
        window.Toast?.info('Publica\u00e7\u00e3o guardada neste aparelho. Ser\u00e1 enviada quando a liga\u00e7\u00e3o regressar.');
      } catch (error) { window.Toast?.error(error.message); }
      finally { if (btn) { btn.disabled = false; if (previous) btn.textContent = previous; } }
      return;
    }
    try {
      if (filesToUpload.length > 1) {
        if (selectedType !== 'image') throw new Error('O carrossel aceita apenas imagens.');
        this.pendingImageUploads ||= [];
        const uploadedImages = [];
        for (const [index, imageFile] of filesToUpload.entries()) {
          if (btn) btn.textContent = `A enviar imagem ${index + 1}/${filesToUpload.length}…`;
          const pending = this.pendingImageUploads.find((item) => item.file === imageFile);
          let uploaded;
          if (pending) {
            uploaded = await window.ImpactaApi.mediaStatus(pending.id);
            uploaded.id = pending.id;
          } else {
            uploaded = await window.ImpactaApi.uploadMedia(imageFile, 'photo');
            if (uploaded?.id) this.pendingImageUploads.push({ file: imageFile, id: uploaded.id });
          }
          if (!uploaded?.id) throw new Error('O servidor não confirmou o envio de uma das imagens.');
          if (!['ready', 'quarantined'].includes(uploaded.status)) throw new Error('Uma das imagens não pôde ser preparada para publicação.');
          mediaAssetIds.push(uploaded.id);
          uploadedImages.push(uploaded);
        }
        mediaAssetId = mediaAssetIds[0];
        mediaPending = uploadedImages.some((item) => item.status === 'quarantined');
      } else if (file) {
        const uploadKind = selectedType === 'image' ? 'photo'
          : selectedType === 'video' ? 'video'
            : selectedType === 'audio' ? 'audio'
              : selectedType === 'pdf' ? 'ebook' : null;
        if (!uploadKind) throw new Error('Escolhe Imagem, Vídeo, Áudio ou E-book / PDF para anexar este ficheiro.');
        let uploaded;
        if (this.pendingMediaUpload?.file === file && this.pendingMediaUpload?.kind === uploadKind) {
          uploaded = await window.ImpactaApi.mediaStatus(this.pendingMediaUpload.id);
          uploaded.id = this.pendingMediaUpload.id;
        } else {
          uploaded = await window.ImpactaApi.uploadMedia(file, uploadKind);
          if (uploaded?.id) this.pendingMediaUpload = { file, kind: uploadKind, id: uploaded.id };
        }
        if (!uploaded?.id) throw new Error('O servidor não confirmou o envio do ficheiro.');
        if (!['ready', 'quarantined'].includes(uploaded.status)) throw new Error('O ficheiro não pôde ser preparado para publicação.');
        mediaAssetId = uploaded.id;
        postType = selectedType === 'video' ? 'reel'
          : selectedType === 'audio' ? 'audio_note'
            : selectedType === 'pdf' ? 'resource' : 'standard';
        if (selectedType === 'video' && uploaded.status === 'quarantined') {
          uploaded = await this._waitForVideoReady(mediaAssetId, btn);
        }
        mediaPending = uploaded.status === 'quarantined';
      }
      if (btn) btn.textContent = 'A publicar…';
      const response = await window.ImpactaApi.createPost(text, subject, { mediaAssetId, mediaAssetIds: mediaAssetIds.length ? mediaAssetIds : undefined, type: postType });
      if (response?.queued) {
        clearQueuedPost();
        window.Toast?.info('Publica\u00e7\u00e3o guardada neste aparelho. Ser\u00e1 enviada quando a liga\u00e7\u00e3o regressar.');
        return;
      }
      this.pendingMediaUpload = null;
      this.pendingImageUploads = [];
      if (response.post) {
        IMPACTA_DATA.posts.unshift(response.post);
        if (postType === 'reel' && IMPACTA_DATA.reels) IMPACTA_DATA.reels.unshift(response.post);
      }
      if (IMPACTA_DATA.currentUser) IMPACTA_DATA.currentUser.posts = Number(IMPACTA_DATA.currentUser.posts || 0) + 1;
      this.close();
      const textarea = document.getElementById('create-post-text');
      if (textarea) textarea.value = '';
      const subjectSelect = document.getElementById('create-post-subject');
      if (subjectSelect) subjectSelect.value = '';
      this.setMediaType(null);
      ['image', 'video', 'pdf', 'audio'].forEach((type) => {
        const input = document.getElementById('create-post-file-' + type);
        if (input) input.value = '';
      });
      const webpBadge = document.getElementById('create-post-webp-badge');
      if (webpBadge) webpBadge.style.display = 'none';
      const pageId = window.ImpactaApp?.currentPage;
      const page = pageId ? document.getElementById('page-' + pageId) : null;
      if (page && ['home', 'reels'].includes(pageId)) window.ImpactaApp._renderPage(pageId, page);
      if (mediaPending) void this._watchMediaProcessing(mediaAssetIds.length ? mediaAssetIds : mediaAssetId);
      else if (window.Toast) window.Toast.success('Publicação partilhada.');
      if (mediaPending && window.Toast) window.Toast.info('Publicação criada. O anexo está a ser validado em segundo plano.');
    } catch (error) {
      if (window.ImpactaActionQueue?.isConnectionFailure?.(error)) {
        try {
          await queuePost();
          clearQueuedPost();
          window.Toast?.info('Publica\u00e7\u00e3o guardada neste aparelho. Ser\u00e1 enviada quando a liga\u00e7\u00e3o regressar.');
        } catch (queueError) { window.Toast?.error(queueError.message); }
      } else if (window.Toast) window.Toast.error(error.message);
    } finally {
      if (btn) { btn.disabled = false; if (previous) btn.textContent = previous; }
    }
  },
};

window.CreatePostModal = CreatePostModal;

/* ════════════════════════════════════════════
   INSTALAÇÃO DA APLICAÇÃO
   ════════════════════════════════════════════ */
const PWAInstall = {
  deferredPrompt: null,
  banner: null,

  init() {
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      if (this._isInstalled()) return;
      this.deferredPrompt = e;
      // Mostra após três segundos, se o aviso ainda não tiver sido fechado.
      let dismissed = false;
      try { dismissed = localStorage.getItem('impacta_install_dismissed') === '1'; } catch (_) {}
      if (!dismissed) {
        setTimeout(() => this._showBanner(), 3000);
      }
    });

    // O Safari no iPhone/iPad não expõe beforeinstallprompt: oferece instruções manuais.
    window.addEventListener('load', () => {
      if (!this._isIOS() || this._isInstalled()) return;
      let dismissed = false;
      try { dismissed = localStorage.getItem('impacta_install_dismissed') === '1'; } catch (_) {}
      if (!dismissed) setTimeout(() => this._showBanner(true), 3000);
    }, { once: true });

    window.addEventListener('appinstalled', () => {
      Toast.success('Impactaao instalada. Boa aprendizagem!', 5000);
      Haptic.success();
      this._hideBanner();
    });
  },

  _isInstalled() {
    return Boolean(navigator.standalone || window.matchMedia?.('(display-mode: standalone)').matches);
  },

  _isIOS() {
    return /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  },

  _showBanner(manual = false) {
    if (this.banner) return;
    if (!document.getElementById('pwa-install-banner-styles')) {
      const style = document.createElement('style');
      style.id = 'pwa-install-banner-styles';
      style.textContent = `
        #pwa-install-banner .pwa-install-copy{flex:1;min-width:0;}
        #pwa-install-banner .pwa-install-title{font-size:13px;font-weight:700;color:#fff;margin-bottom:2px;}
        #pwa-install-banner .pwa-install-description{font-size:11px;line-height:1.35;color:rgba(255,255,255,.72);}
        body.impacta-has-pwa-update #pwa-install-banner{top:calc(env(safe-area-inset-top,0px) + 92px);}
        @media(max-width:520px){
          #pwa-install-banner{gap:8px!important;padding:10px 12px!important;border-radius:14px!important;}
          #pwa-install-banner>img{width:32px!important;height:32px!important;}
          #pwa-install-banner .pwa-install-title{font-size:12px;}
          #pwa-install-banner .pwa-install-description{font-size:10px;}
          #pwa-install-btn{padding:8px 10px!important;font-size:11px!important;}
          #pwa-dismiss-btn{font-size:17px!important;}
        }
      `;
      document.head.appendChild(style);
    }
    this.banner = document.createElement('div');
    this.banner.id = 'pwa-install-banner';
    this.banner.style.cssText = `
      position: fixed;
      top: calc(env(safe-area-inset-top, 0px) + 12px);
      bottom: auto;
      left: 50%;
      transform: translateX(-50%) translateY(20px);
      width: min(448px, calc(100vw - 24px));
      max-height: calc(100dvh - env(safe-area-inset-top, 0px) - 24px);
      box-sizing: border-box;
      overflow: auto;
      background: rgba(30, 27, 75, 0.95);
      backdrop-filter: blur(20px);
      -webkit-backdrop-filter: blur(20px);
      border-radius: 16px;
      padding: 14px 16px;
      display: flex;
      align-items: center;
      gap: 12px;
      z-index: 10010;
      box-shadow: 0 8px 40px rgba(91,75,219,0.4);
      border: 1px solid rgba(255,255,255,0.1);
      opacity: 0;
      transition: all 0.4s cubic-bezier(0.34, 1.56, 0.64, 1);
    `;
    this.banner.innerHTML = `
      <img src="../public/icons/impactaao-icon-48.png?v=1.0.1" alt="" style="width:38px;height:38px;object-fit:contain;flex-shrink:0;border-radius:10px;background:white;padding:3px;box-sizing:border-box;" />
      <div class="pwa-install-copy">
        <div class="pwa-install-title">Instalar Impactaao</div>
        <div class="pwa-install-description">Adiciona ao ecrã inicial para usares melhor a aplicação</div>
      </div>
      <button id="pwa-install-btn" style="padding:8px 14px;background:white;color:var(--color-primary);border-radius:999px;font-size:12px;font-weight:700;flex-shrink:0;transition:all 0.2s;">${manual ? 'Como instalar' : 'Instalar'}</button>
      <button id="pwa-dismiss-btn" type="button" aria-label="Fechar aviso de instalação" style="display:grid;place-items:center;position:relative;z-index:1;width:44px;height:44px;min-width:44px;padding:0;border:0;border-radius:12px;background:transparent;color:rgba(255,255,255,0.72);font-size:20px;line-height:1;flex:0 0 44px;cursor:pointer;touch-action:manipulation;">×</button>
    `;
    document.body.appendChild(this.banner);
    window.I18n?.applyDOM(this.banner);

    requestAnimationFrame(() => requestAnimationFrame(() => {
      this.banner.style.opacity = '1';
      this.banner.style.transform = 'translateX(-50%) translateY(0)';
    }));

    this.banner.querySelector('#pwa-install-btn')?.addEventListener('click', () => this._triggerInstall(manual));
    const dismissButton = this.banner.querySelector('#pwa-dismiss-btn');
    let dismissalStarted = false;
    const dismissBanner = (event) => {
      if (dismissalStarted) return;
      dismissalStarted = true;
      event.preventDefault();
      event.stopPropagation();
      try { localStorage.setItem('impacta_install_dismissed', '1'); } catch (_) {}
      this._hideBanner();
    };
    dismissButton?.addEventListener('pointerup', dismissBanner);
    dismissButton?.addEventListener('click', dismissBanner);
  },

  async _triggerInstall(manual = false) {
    if (!this.deferredPrompt) {
      const instructions = this._isIOS()
        ? 'No Safari, toca em Partilhar e escolhe “Adicionar ao ecrã principal”.'
        : 'Abre o menu do navegador e escolhe “Instalar Impactaao” ou “Adicionar ao ecrã inicial”.';
      Toast.info(manual ? instructions : 'A instalação não está disponível neste navegador. ' + instructions, 6500);
      return;
    }
    this.deferredPrompt.prompt();
    const { outcome } = await this.deferredPrompt.userChoice;
    this.deferredPrompt = null;
    if (outcome === 'accepted') Haptic.success();
    this._hideBanner();
  },

  _hideBanner() {
    const banner = this.banner;
    if (!banner) return;
    this.banner = null;
    banner.remove();
  },
};

window.PWAInstall = PWAInstall;

/* ════════════════════════════════════════════
   PARTILHA (API de partilha do navegador)
   ════════════════════════════════════════════ */
const ShareModal = {
  overlay: null,
  postId: null,

  init() {
    this.overlay = document.createElement('div');
    this.overlay.className = 'modal-overlay';
    this.overlay.id = 'share-modal-overlay';
    this.overlay.innerHTML = `
      <section class="bottom-sheet share-sheet" role="dialog" aria-modal="true" aria-labelledby="share-modal-title">
        <div class="bottom-sheet__handle"></div>
        <header class="share-sheet__header">
          <div><h2 id="share-modal-title">Partilhar publicação</h2><p id="share-modal-author"></p></div>
          <button type="button" class="comment-close" data-share-close aria-label="Fechar">&times;</button>
        </header>
        <div class="share-sheet__options">
          <button type="button" class="share-option" data-share-target="profile"><span aria-hidden="true">👥</span><strong>Partilhar no perfil</strong><small>Republicar para quem te segue</small></button>
          <button type="button" class="share-option" data-share-target="copy_link"><span aria-hidden="true">🔗</span><strong>Copiar ligação</strong><small>Partilhar o link da publicação</small></button>
          <button type="button" class="share-option" data-share-target="whatsapp"><span aria-hidden="true">💬</span><strong>WhatsApp</strong><small>Enviar a um contacto ou grupo</small></button>
          <button type="button" class="share-option" data-share-target="facebook"><span aria-hidden="true">f</span><strong>Facebook</strong><small>Partilhar fora da Impactaao</small></button>
          <button type="button" class="share-option" data-share-target="linkedin"><span aria-hidden="true">in</span><strong>LinkedIn</strong><small>Partilhar fora da Impactaao</small></button>
          <button type="button" class="share-option" data-share-target="x"><span aria-hidden="true">X</span><strong>X</strong><small>Partilhar fora da Impactaao</small></button>
          <button type="button" class="share-option" data-share-target="telegram"><span aria-hidden="true">✈️</span><strong>Telegram</strong><small>Enviar a um contacto ou grupo</small></button>
        </div>
      </section>`;
    document.body.appendChild(this.overlay);
    this.overlay.addEventListener('click', (event) => {
      if (event.target === this.overlay || event.target.closest('[data-share-close]')) this.close();
      const option = event.target.closest('[data-share-target]');
      if (option) void this._share(option.dataset.shareTarget);
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && this.overlay.classList.contains('open')) this.close();
    });
  },

  open(postId) {
    this.postId = postId;
    const post = [...(IMPACTA_DATA.posts || []), ...(IMPACTA_DATA.reels || [])].find((item) => item.id === postId);
    const author = document.getElementById('share-modal-author');
    if (author) author.textContent = post?.userName ? `Publicação de ${post.userName}` : 'Escolhe onde queres partilhar.';
    this.overlay.classList.add('open');
    document.body.classList.add('modal-open');
    this.overlay.querySelector('[data-share-close]')?.focus();
  },

  _permalink() {
    const url = new URL(window.location.href);
    url.search = '';
    url.hash = '';
    url.searchParams.set('post', this.postId);
    return url.href;
  },

  async _share(target) {
    if (!this.postId) return;
    const postId = this.postId;
    const link = this._permalink();
    const selectedPost = [...(IMPACTA_DATA.posts || []), ...(IMPACTA_DATA.reels || [])].find((item) => item.id === postId);
    const sourcePost = selectedPost?.sharedFrom || selectedPost;
    const text = sourcePost?.content?.slice(0, 180) || 'Vê esta publicação na Impactaao';
    const encodedLink = encodeURIComponent(link);
    const encodedText = encodeURIComponent(text);
    const destinations = {
      whatsapp: `https://wa.me/?text=${encodeURIComponent(`${text} ${link}`)}`,
      facebook: `https://www.facebook.com/sharer/sharer.php?u=${encodedLink}`,
      linkedin: `https://www.linkedin.com/sharing/share-offsite/?url=${encodedLink}`,
      x: `https://twitter.com/intent/tweet?text=${encodedText}&url=${encodedLink}`,
      telegram: `https://t.me/share/url?url=${encodedLink}&text=${encodedText}`
    };
    const buttons = Array.from(this.overlay.querySelectorAll('[data-share-target]'));
    buttons.forEach((button) => { button.disabled = true; });
    try {
      if (target === 'copy_link') {
        if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(link);
        else {
          const field = document.createElement('textarea');
          field.value = link;
          field.setAttribute('readonly', '');
          field.style.position = 'fixed';
          field.style.opacity = '0';
          document.body.appendChild(field);
          field.select();
          const copied = document.execCommand('copy');
          field.remove();
          if (!copied) throw new Error('Não foi possível copiar a ligação.');
        }
      } else if (target === 'profile') {
        const result = await window.ImpactaApi.sharePost(postId, target);
        this._updateShareCount(postId, result.shares);
        if (result.sharedPost && !IMPACTA_DATA.posts.some((item) => item.id === result.sharedPost.id)) {
          IMPACTA_DATA.posts.unshift(result.sharedPost);
        }
        this.close();
        if (result.sharedPost) {
          window.ProfileModule?.showOwnProfile();
          window.ImpactaApp?._navigate('profile', { force: true });
        }
        Toast.success('Publicação partilhada no teu perfil.');
        return;
      } else if (destinations[target]) {
        window.open(destinations[target], '_blank', 'noopener,noreferrer');
      } else return;

      const result = await window.ImpactaApi.sharePost(postId, target);
      this._updateShareCount(postId, result.shares);
      this.close();
      Toast.success(target === 'copy_link' ? 'Ligação copiada.' : 'Partilha registada.');
    } catch (error) {
      Toast.error(target === 'copy_link' ? 'Não foi possível copiar a ligação.' : error.message);
    } finally {
      buttons.forEach((button) => { button.disabled = false; });
    }
  },

  _updateShareCount(postId, count) {
    const posts = [...(IMPACTA_DATA.posts || []), ...(IMPACTA_DATA.reels || [])];
    const selectedPost = posts.find((item) => item.id === postId);
    const sourceId = selectedPost?.sharedFrom?.id || postId;
    posts.filter((item) => (item.sharedFrom?.id || item.id) === sourceId)
      .forEach((item) => { item.shares = Number(count || 0); });
    document.querySelectorAll('[data-action="share-post"]').forEach((button) => {
      const card = button.closest('[data-post-id]');
      const cardPost = posts.find((item) => item.id === card?.dataset.postId);
      if ((cardPost?.sharedFrom?.id || cardPost?.id) !== sourceId) return;
      const node = button.querySelector('.action-count, span');
      if (node) node.textContent = formatCount(Number(count || 0));
    });
    window.FeedModule?.syncEngagement?.();
  },

  close() {
    this.overlay?.classList.remove('open');
    document.body.classList.remove('modal-open');
  }
};

function sharePost(postId) {
  ShareModal.open(postId);
}


/* ════════════════════════════════════════════
   GESTOS DE DESLIZE PARA VÍDEOS CURTOS
   ════════════════════════════════════════════ */
const SwipeGesture = {
  init(element, onSwipeLeft, onSwipeRight, onSwipeUp, onSwipeDown) {
    let startX = 0, startY = 0, startTime = 0;

    element.addEventListener('touchstart', (e) => {
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      startTime = Date.now();
    }, { passive: true });

    element.addEventListener('touchend', (e) => {
      const dx = e.changedTouches[0].clientX - startX;
      const dy = e.changedTouches[0].clientY - startY;
      const dt = Date.now() - startTime;
      const minSwipe = 50, maxTime = 500;

      if (dt > maxTime) return;

      if (Math.abs(dx) > Math.abs(dy)) {
        // Deslizar na horizontal.
        if (Math.abs(dx) < minSwipe) return;
        if (dx < 0 && onSwipeLeft)  onSwipeLeft();
        if (dx > 0 && onSwipeRight) onSwipeRight();
      } else {
        // Deslizar na vertical.
        if (Math.abs(dy) < minSwipe) return;
        if (dy < 0 && onSwipeUp)   onSwipeUp();
        if (dy > 0 && onSwipeDown) onSwipeDown();
      }
    }, { passive: true });
  },
};

window.SwipeGesture = SwipeGesture;

/* ════════════════════════════════════════════
   ACTUALIZAÇÃO AO DESLIZAR PARA BAIXO
   ════════════════════════════════════════════ */
const PullToRefresh = {
  init(container, onRefresh) {
    let startY = 0, pulling = false, indicator = null;
    const threshold = 80;

    container.addEventListener('touchstart', (e) => {
      if (container.scrollTop === 0) {
        startY = e.touches[0].clientY;
        pulling = true;
      }
    }, { passive: true });

    container.addEventListener('touchmove', (e) => {
      if (!pulling) return;
      const dy = e.touches[0].clientY - startY;
      if (dy > 0 && dy < threshold * 1.5) {
        if (!indicator) {
          indicator = document.createElement('div');
          indicator.style.cssText = `
            position: sticky; top: 0; left: 0; right: 0;
            height: 0; display: flex; align-items: center;
            justify-content: center; overflow: hidden;
            transition: height 0.1s; z-index: 10;
            font-size: 20px; color: var(--color-primary);
            background: var(--color-accent-soft);
          `;
          indicator.textContent = '↓';
          container.insertAdjacentElement('afterbegin', indicator);
        }
        const progress = Math.min(dy / threshold, 1);
        indicator.style.height = (dy * 0.4) + 'px';
        indicator.style.opacity = progress;
        indicator.textContent = dy >= threshold ? '↺' : '↓';
      }
    }, { passive: true });

    container.addEventListener('touchend', (e) => {
      if (!pulling) return;
      const dy = e.changedTouches[0].clientY - startY;
      pulling = false;
      if (dy >= threshold && indicator) {
        indicator.textContent = '⏳';
        Haptic.medium();
        setTimeout(() => {
          onRefresh?.();
          indicator?.remove();
          indicator = null;
          Toast.success('Content refreshed!');
        }, 800);
      } else {
        indicator?.remove();
        indicator = null;
      }
    }, { passive: true });
  },
};

window.PullToRefresh = PullToRefresh;

/*
   DESCARGA DE MATERIAIS DE ESTUDO
   ════════════════════════════════════════════ */
const ImpactaDownload = {
  openRealFile(url) {
    if (!url) {
      if (window.Toast) window.Toast.info('Este conteúdo ainda não tem um ficheiro disponível.');
      return false;
    }
    window.open(url, '_blank', 'noopener,noreferrer');
    return true;
  },
  downloadPdf(_filename, _title) { this.openRealFile(null); },
  downloadVideo(_filename, _title) { this.openRealFile(null); },
  downloadImage(_filename) { this.openRealFile(null); },
  downloadAudio(_filename) { this.openRealFile(null); },
};

window.ImpactaDownload = ImpactaDownload;

/* ════════════════════════════════════════════
   MODAL PARA LER FICHEIROS PDF (com zoom e marca de água)
   ════════════════════════════════════════════ */


/* ════════════════════════════════════════════
   EXPORTO GLOBAIS NO WINDOW
   ════════════════════════════════════════════ */
window.Toast = Toast;
window.Haptic = Haptic;
window.CommentModal = CommentModal;
window.ShareModal = ShareModal;
window.CreatePostModal = CreatePostModal;

window.ImpactaDownload = ImpactaDownload;
window.PWAInstall = PWAInstall;
window.sharePost = sharePost;

/* ════════════════════════════════════════════
   INICIALIZAÇÃO DOS COMPONENTES
   ════════════════════════════════════════════ */
document.addEventListener('DOMContentLoaded', () => {
  Toast.init();
  CommentModal.init();
  ShareModal.init();
  CreatePostModal.init();
  DocPreviewModal.init();
  PWAInstall.init();
});
