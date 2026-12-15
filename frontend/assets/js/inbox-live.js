(function () {
  'use strict';

  const notificationLabels = {
    like: 'gostou da tua publicação', comment: 'comentou numa publicação tua', follow: 'começou a seguir-te',
    mention: 'mencionou-te', community_invite: 'convidou-te para uma comunidade', post_shared: 'partilhou a tua publicação',
    new_message: 'enviou-te uma mensagem', system: 'enviou-te um aviso', achievement: 'há uma novidade para ti', report_update: 'actualizou uma denúncia tua',
    verification_update: 'actualizou o estado do teu selo de verificação'
  };

  Object.assign(notificationLabels, {
    like: 'gostou da tua publicação',
    comment: 'comentou numa publicação tua',
    follow: 'começou a seguir-te',
    mention: 'mencionou-te num comentário'
  });

  function notificationLabel(notification) {
    if (notification.type === 'like' && notification.entity_type === 'comment') return 'gostou do teu comentário';
    if (notification.type === 'comment' && notification.payload?.isReply) return 'respondeu ao teu comentário';
    return notificationLabels[notification.type] || 'interagiu contigo';
  }

  window.InboxModule = {
    currentTab: 'all',
    container: null,
    realtimeTimer: null,
    realtimeBusy: false,
    activeConversationId: null,
    conversationReady: false,
    messageCursor: null,

    _avatarMarkup(url, initials, size = 'md', alt = '') {
      const content = url
        ? `<img class="inbox-avatar-image" src="${escapeHTML(url)}" alt="${escapeHTML(alt)}" loading="lazy" />`
        : `<span class="avatar-placeholder">${escapeHTML(initials || '?')}</span>`;
      return `<span class="avatar avatar--${size}">${content}</span>`;
    },

    render() {
      return `<div class="page-content inbox-page"><header class="section-header inbox-page__header"><h1 class="section-header__title">Mensagens</h1>
        <button class="btn btn--outline btn--sm" type="button" data-new-conversation>Nova conversa</button></header>
        <div class="tabs inbox-tabs" role="tablist" aria-label="Caixa de entrada">
        <button class="tab-btn active" data-tab="all" type="button">Tudo</button>
        <button class="tab-btn" data-tab="messages" type="button">Mensagens</button>
        <button class="tab-btn" data-tab="notifications" type="button">Notificações</button>
        <button class="tab-btn" data-tab="mentions" type="button">Menções</button>
      </div><div id="inbox-content">${this._renderTab('all')}</div></div>`;
    },

    afterRender(container) {
      this.container = container;
      const messageTab = container.querySelector('[data-tab="messages"]');
      const notificationTab = container.querySelector('[data-tab="notifications"]');
      const mentionsTab = container.querySelector('[data-tab="mentions"]');
      if (messageTab && !messageTab.querySelector('[data-inbox-tab-count]')) {
        messageTab.insertAdjacentHTML('beforeend', '<span class="inbox-tab-count" data-inbox-tab-count="messages" hidden></span>');
      }
      if (notificationTab && !notificationTab.querySelector('[data-inbox-tab-count]')) {
        notificationTab.insertAdjacentHTML('beforeend', '<span class="inbox-tab-count" data-inbox-tab-count="notifications" hidden></span>');
      }
      if (mentionsTab && !mentionsTab.querySelector('[data-inbox-tab-count]')) {
        mentionsTab.insertAdjacentHTML('beforeend', '<span class="inbox-tab-count" data-inbox-tab-count="mentions" hidden></span>');
      }
      this.updateUnreadIndicators();
      this.startUnreadSync();
      container.addEventListener('click', (event) => {
        if (event.target.closest('[data-action="view-profile"]')) return;
        if (event.target.closest('[data-new-conversation]')) {
          void this._startConversation(container);
          return;
        }
        const tab = event.target.closest('[data-tab]');
        if (tab) {
          this.activeConversationId = null;
          this.conversationReady = false;
          this.messageCursor = null;
          container.querySelectorAll('[data-tab]').forEach((item) => item.classList.toggle('active', item === tab));
          this.currentTab = tab.dataset.tab;
          const content = container.querySelector('#inbox-content');
          content.innerHTML = this._renderTab(this.currentTab);
          return;
        }
        const conversation = event.target.closest('.conv-card[data-conversation-id]');
        if (conversation) void this._openConversation(conversation.dataset.conversationId, container);
        const notification = event.target.closest('[data-notification-id]');
        if (notification) void this._markRead(notification.dataset.notificationId, container);
        if (event.target.closest('[data-conversation-back]')) {
          this.activeConversationId = null;
          this.conversationReady = false;
          this.messageCursor = null;
          const content = container.querySelector('#inbox-content');
          content.innerHTML = this._renderTab(this.currentTab);
        }
      });
      container.addEventListener('keydown', (event) => {
        if (event.target.closest('[data-action="view-profile"]') || !['Enter', ' '].includes(event.key)) return;
        const conversation = event.target.closest('.conv-card[data-conversation-id]');
        if (conversation) {
          event.preventDefault();
          void this._openConversation(conversation.dataset.conversationId, container);
          return;
        }
        const notification = event.target.closest('[data-notification-id]');
        if (notification) {
          event.preventDefault();
          void this._markRead(notification.dataset.notificationId, container);
        }
      });
    },

    startUnreadSync() {
      const delay = window.ImpactaApp?.currentPage === 'inbox' ? 5000 : 15000;
      const reschedule = !this.realtimeTimer || this.realtimeInterval !== delay;
      if (this.realtimeTimer && reschedule) window.clearInterval(this.realtimeTimer);
      if (reschedule) {
        this.realtimeInterval = delay;
        this.realtimeTimer = window.setInterval(() => { void this._refreshRealtime(); }, delay);
        void this._refreshRealtime();
      }
    },

    async _refreshRealtime() {
      const app = window.ImpactaApp;
      const container = this.container;
      if (this.realtimeBusy || document.hidden || !app || !window.ImpactaApi?.inbox) return;

      this.realtimeBusy = true;
      try {
        const latest = await window.ImpactaApi.inbox();
        const nextInbox = {
          messages: Array.isArray(latest.messages) ? latest.messages : [],
          notifications: Array.isArray(latest.notifications) ? latest.notifications : [],
          mentions: Array.isArray(latest.mentions) ? latest.mentions : [],
          unreadCounts: latest.unreadCounts && typeof latest.unreadCounts === 'object' ? latest.unreadCounts : null
        };
        const changed = JSON.stringify(IMPACTA_DATA.inbox) !== JSON.stringify(nextInbox);
        IMPACTA_DATA.inbox = nextInbox;
        app.updateUnreadBadges();
        this.updateUnreadIndicators();

        if (app.currentPage === 'inbox' && container?.isConnected && this.activeConversationId) {
          await this._refreshOpenConversation(container);
        } else if (changed && app.currentPage === 'inbox' && container?.isConnected) {
          const content = container.querySelector('#inbox-content');
          if (content) {
            const scrollTop = content.scrollTop;
            content.innerHTML = this._renderTab(this.currentTab);
            content.scrollTop = scrollTop;
          }
        }
      } catch (_) {
        // Mantém a página utilizável durante falhas temporárias de ligação.
      } finally {
        this.realtimeBusy = false;
      }
    },

    async _refreshOpenConversation(container) {
      const id = this.activeConversationId;
      if (!id || !this.conversationReady) return;
      const cursor = this.messageCursor;
      const result = await window.ImpactaApi.messages(id, cursor ? {
        afterCreatedAt: cursor.createdAt,
        afterId: cursor.id
      } : null);
      if (this.activeConversationId !== id) return;

      if (result.unreadCounts) {
        IMPACTA_DATA.inbox.unreadCounts = result.unreadCounts;
        const conversation = IMPACTA_DATA.inbox.messages.find((item) => item.id === id);
        if (conversation) conversation.unread = 0;
        (IMPACTA_DATA.inbox.notifications || []).forEach((notification) => {
          if (notification.type === 'new_message' && notification.payload?.conversationId === id) {
            notification.unread = false;
            notification.read_at ||= new Date().toISOString();
          }
        });
        window.ImpactaApp?.updateUnreadBadges();
      }

      const messages = result.messages || [];
      const list = container.querySelector('#conversation-messages');
      if (!list) {
        this.activeConversationId = null;
        this.conversationReady = false;
        return;
      }
      if (!messages.length) return;
      this._appendConversationMessages(list, messages);
      const last = messages[messages.length - 1];
      this.messageCursor = { createdAt: last.created_at, id: last.id };
    },

    _messageMediaKind(file) {
      const mime = String(file?.type || '').toLowerCase();
      const extension = String(file?.name || '').toLowerCase().split('.').pop();
      if (mime.startsWith('image/')) return 'photo';
      if (mime.startsWith('video/')) return 'video';
      if (mime.startsWith('audio/')) return 'audio';
      if (mime === 'application/pdf' || ['pdf', 'epub'].includes(extension)) return 'ebook';
      throw new Error('Escolhe uma imagem, um vídeo, um áudio, um PDF ou um e-book EPUB.');
    },

    async _waitForMediaReady(media) {
      let current = media;
      const deadline = Date.now() + 120000;
      while (current?.status === 'quarantined' && Date.now() < deadline) {
        await new Promise((resolve) => window.setTimeout(resolve, 1200));
        current = await window.ImpactaApi.mediaStatus(media.id);
      }
      if (current?.status === 'rejected') throw new Error('O ficheiro não passou na validação e não foi enviado.');
      if (current?.status !== 'ready') throw new Error('O ficheiro ainda está a ser validado. Tenta enviar novamente dentro de instantes.');
      return current;
    },

    _renderConversationMessage(message) {
      const name = message.display_name || (message.sender_id === IMPACTA_DATA.currentUser.id ? IMPACTA_DATA.currentUser.name : 'Membro');
      const avatarUrl = message.avatarUrl || (message.sender_id === IMPACTA_DATA.currentUser.id ? IMPACTA_DATA.currentUser.avatarUrl : null);
      const senderInitials = message.initials || String(name).trim().split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('');
      const time = new Intl.DateTimeFormat(window.I18n?.currentLang || 'pt-AO', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(message.created_at));
      const isMine = message.sender_id === IMPACTA_DATA.currentUser.id || message.is_mine === true || message.is_own === true;
      const attachment = message.attachment;
      let attachmentMarkup = '';
      if (attachment?.url) {
        const url = escapeHTML(attachment.url);
        const fileName = escapeHTML(attachment.name || 'Anexo');
        const mime = String(attachment.mimeType || '').toLowerCase();
        if (mime.startsWith('image/')) {
          attachmentMarkup = `<a class="conversation-message__attachment" href="${url}" target="_blank" rel="noopener noreferrer"><img data-translate-ignore src="${url}" alt="${fileName}" loading="lazy" /></a>`;
        } else if (mime.startsWith('video/')) {
          attachmentMarkup = `<video data-translate-ignore class="conversation-message__media" src="${url}" controls playsinline preload="metadata" aria-label="${fileName}"></video>`;
        } else if (mime.startsWith('audio/')) {
          attachmentMarkup = `<audio data-translate-ignore class="conversation-message__media" src="${url}" controls preload="metadata" aria-label="${fileName}"></audio>`;
        } else {
          attachmentMarkup = `<a class="conversation-message__file" href="${url}" target="_blank" rel="noopener noreferrer"><span aria-hidden="true">📎</span><span data-translate-ignore>${fileName}</span></a>`;
        }
      }
      return `<article class="conversation-message${isMine ? ' conversation-message--mine' : ''}" data-message-id="${escapeHTML(message.id)}"><strong class="conversation-message__sender">${this._avatarMarkup(avatarUrl, senderInitials, 'xs', '')}<span data-translate-ignore>${escapeHTML(name)}</span>${message.is_verified ? `<span class="profile-verified-badge" role="img" aria-label="Conta verificada">${ICONS.verified}</span>` : ''}</strong>${message.body ? `<p class="conversation-message__text" data-translate-ignore>${escapeHTML(message.body)}</p>` : ''}${attachmentMarkup}<time>${escapeHTML(time)}</time></article>`;
    },

    updateUnreadIndicators() {
      const app = window.ImpactaApp;
      const messageCount = app?._unreadMessagesCount?.() || 0;
      const notificationCount = app?._unreadNotificationsCount?.() || 0;
      const exactMentionCount = IMPACTA_DATA.inbox?.unreadCounts?.mentions;
      const mentionCount = Number.isFinite(exactMentionCount) ? Math.max(0, Math.trunc(exactMentionCount))
        : (IMPACTA_DATA.inbox?.mentions || []).filter((item) => item.unread ?? !item.read_at).length;
      this.container?.querySelectorAll('[data-inbox-tab-count]').forEach((badge) => {
        const count = badge.dataset.inboxTabCount === 'messages' ? messageCount
          : badge.dataset.inboxTabCount === 'mentions' ? mentionCount : notificationCount;
        badge.textContent = count > 99 ? '99+' : String(count);
        badge.hidden = count === 0;
      });
    },

    _appendConversationMessages(list, messages) {
      const wasAtBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 100;
      if (!list.querySelector('.conversation-message')) list.replaceChildren();
      const existing = new Set(Array.from(list.querySelectorAll('[data-message-id]'), (item) => item.dataset.messageId));
      messages.forEach((message) => {
        if (existing.has(message.id)) return;
        list.insertAdjacentHTML('beforeend', this._renderConversationMessage(message));
      });
      if (wasAtBottom) list.scrollTop = list.scrollHeight;
    },

    _renderTab(tab) {
      if (tab === 'messages') return this._renderMessages();
      if (tab === 'notifications') return this._renderNotifications(IMPACTA_DATA.inbox.notifications || []);
      if (tab === 'mentions') return this._renderNotifications(IMPACTA_DATA.inbox.mentions || []);
      const messages = this._renderMessages();
      const notifications = this._renderNotifications((IMPACTA_DATA.inbox.notifications || []).slice(0, 5));
      return `${messages}<div class="section-header"><h2 class="section-header__title">Notificações recentes</h2></div>${notifications}`;
    },

    _renderMessages() {
      const messages = IMPACTA_DATA.inbox.messages || [];
      return `<section aria-label="Mensagens">${messages.length ? messages.map((message) => `<article class="conv-card" role="group" tabindex="0" data-conversation-id="${escapeHTML(message.id)}">
        ${this._avatarMarkup(message.avatarUrl, message.initials, 'md', '')}<div class="conv-card__info"><div class="conv-card__top">${message.userId ? `<button type="button" class="conv-card__name comment-author-link" data-action="view-profile" data-user-id="${escapeHTML(message.userId)}" data-user-name="${escapeHTML(message.name)}" data-user-handle="${escapeHTML(message.handle || '')}" data-user-initials="${escapeHTML(message.initials || '')}" data-user-avatar="${escapeHTML(message.avatarUrl || '')}" data-user-verified="${Boolean(message.verified)}"><span data-translate-ignore>${escapeHTML(message.name)}</span>${message.verified ? `<span class="profile-verified-badge" role="img" aria-label="Conta verificada">${ICONS.verified}</span>` : ''}</button>` : `<strong class="conv-card__name"><span data-translate-ignore>${escapeHTML(message.name)}</span></strong>`}<span class="conv-card__time">${escapeHTML(message.time)}</span></div>
        <div class="conv-card__preview">${message.preview ? `<span data-translate-ignore>${escapeHTML(message.preview)}</span>` : 'Ainda não há mensagens.'}</div></div>${message.unread ? `<span class="conv-unread">${Number(message.unread)}</span>` : ''}</article>`).join('') : renderEmptyState('Ainda não tens mensagens', 'As conversas com colegas vão aparecer aqui.')}</section>`;
    },

    _renderNotifications(notifications) {
      if (!notifications.length) return renderEmptyState('Não há notificações', 'Quando houver novidades, vais encontrá-las aqui.');
      return notifications.map((notification) => {
        const label = notificationLabel(notification);
        const actor = notification.actor ? `${notification.actor} ${label}` : (notificationLabels[notification.type] || 'Tens uma notificação nova.');
        const actorMarkup = notification.actorUserId
          ? `<button type="button" class="comment-author-link" data-action="view-profile" data-user-id="${escapeHTML(notification.actorUserId)}" data-user-name="${escapeHTML(notification.actor)}" data-user-handle="${escapeHTML(notification.handle || '')}" data-user-avatar="${escapeHTML(notification.actorAvatarUrl || '')}" data-user-verified="${Boolean(notification.actorVerified)}"><span data-translate-ignore>${escapeHTML(notification.actor)}</span>${notification.actorVerified ? `<span class="profile-verified-badge" role="img" aria-label="Conta verificada">${ICONS.verified}</span>` : ''}</button>`
          : escapeHTML(notification.actor);
        const verificationMessages = {
          approved: 'A tua candidatura ao selo foi aprovada. O selo já aparece no teu perfil.',
          rejected: `A tua candidatura ao selo não foi aprovada.${notification.payload?.note ? ` Motivo: ${notification.payload.note}` : ' Consulta a área Selo no teu perfil para acompanhar a candidatura.'}`,
          revoked: 'O teu selo de verificação foi retirado pela administração.'
        };
        const verificationMessage = verificationMessages[notification.payload?.status];
        const message = notification.type === 'verification_update' && verificationMessage
          ? `${actorMarkup ? `${actorMarkup} · ` : ''}${escapeHTML(verificationMessage)}`
          : notification.actor ? `${actorMarkup} ${label}` : (notificationLabels[notification.type] || 'Tens uma notificação nova.');
        const actorInitials = String(notification.actor || '').trim().split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('');
        const avatar = notification.actorUserId ? this._avatarMarkup(notification.actorAvatarUrl, actorInitials, 'sm', '') : '';
        return `<article class="notif-card ${notification.unread ? 'unread' : ''}" role="group" tabindex="0" data-notification-id="${escapeHTML(notification.id)}">
          ${avatar}
          <span class="notif-card__content"><span class="notif-card__text">${message}</span><span class="notif-card__time">${escapeHTML(notification.time)}</span></span>${notification.unread ? '<span class="notif-dot" aria-label="Por ler"></span>' : ''}
        </article>`;
      }).join('');
    },

    async _markRead(id, container) {
      const item = (IMPACTA_DATA.inbox.notifications || []).find((notification) => notification.id === id);
      if (!item?.unread) return;
      try {
        await window.ImpactaApi.markNotificationRead(id);
        item.unread = false;
        const counts = IMPACTA_DATA.inbox.unreadCounts;
        if (counts) {
          counts.notifications = Math.max(0, Number(counts.notifications || 0) - 1);
          if (item.type === 'mention') counts.mentions = Math.max(0, Number(counts.mentions || 0) - 1);
        }
        IMPACTA_DATA.inbox.mentions = IMPACTA_DATA.inbox.notifications.filter((notification) => notification.type === 'mention');
        window.ImpactaApp?.updateUnreadBadges();
        const content = container.querySelector('#inbox-content');
        content.innerHTML = this._renderTab(this.currentTab);
      } catch (error) {
        if (window.Toast) window.Toast.error(error.message);
      }
    },

    async _startConversation(container) {
      const recipient = await this._chooseRecipient();
      if (!recipient || !container?.isConnected) return;
      try {
        const body = await window.ImpactaDialogs?.prompt(`Mensagem para ${recipient.title}`, 'Escreve a primeira mensagem desta conversa.', {
          label: 'Mensagem', type: 'textarea', rows: 5, maxLength: 10000, required: true, confirmLabel: 'Enviar mensagem'
        });
        if (!body?.trim()) return;
        const created = await window.ImpactaApi.startConversation(recipient.id, body.trim());
        if (created?.queued) {
          window.Toast?.info('Mensagem guardada neste aparelho. Será enviada quando a ligação regressar.');
          return;
        }
        const conversation = {
          id: created.conversationId, name: recipient.title,
          initials: recipient.initials || recipient.title.slice(0, 1),
          avatarUrl: recipient.avatarUrl || null, userId: recipient.id,
          handle: recipient.author || '', verified: Boolean(recipient.verified),
          type: 'direct', preview: body.trim(), time: 'Agora', unread: 0
        };
        IMPACTA_DATA.inbox.messages = [conversation, ...(IMPACTA_DATA.inbox.messages || []).filter((item) => item.id !== conversation.id)];
        this.currentTab = 'messages';
        container.querySelectorAll('[data-tab]').forEach((tab) => tab.classList.toggle('active', tab.dataset.tab === 'messages'));
        container.querySelector('#inbox-content').innerHTML = this._renderTab('messages');
        await this._openConversation(conversation.id, container);
      } catch (error) {
        window.Toast?.error(error.message);
      }
    },

    _chooseRecipient() {
      return new Promise((resolve) => {
        const overlay = document.createElement('div');
        overlay.className = 'modal-overlay impacta-dialog-overlay recipient-search-overlay';
        overlay.innerHTML = `<section class="bottom-sheet impacta-dialog-sheet recipient-search-dialog" role="dialog" aria-modal="true" aria-labelledby="recipient-picker-title">
          <div class="bottom-sheet__handle"></div>
          <header class="impacta-dialog-header"><div><h2 id="recipient-picker-title">Nova conversa</h2><p>Procura pelo nome, @utilizador, curso ou instituição. Escolhe o perfil certo antes de enviar a mensagem.</p></div>
            <button type="button" class="filter-panel__close" data-recipient-cancel aria-label="Fechar">${ICONS.close}</button></header>
          <label class="impacta-dialog-field recipient-search-dialog__field" for="recipient-search-input"><span>Encontrar pessoa</span>
            <input id="recipient-search-input" type="search" maxlength="120" autocomplete="off" placeholder="Nome, @utilizador, curso ou instituição" aria-autocomplete="list" aria-controls="recipient-search-results" />
          </label>
          <p class="recipient-search-dialog__status" role="status" aria-live="polite">Escreve pelo menos duas letras. Os resultados mostram o @utilizador, a instituição e o curso para distinguir nomes iguais.</p>
          <div id="recipient-search-results" class="recipient-search-dialog__results" role="listbox" aria-label="Pessoas encontradas"></div>
          <button type="button" class="recipient-search-dialog__more" data-recipient-more hidden>Mostrar mais pessoas</button>
          <footer class="impacta-dialog-actions"><button type="button" class="btn btn--outline" data-recipient-cancel>Cancelar</button></footer>
        </section>`;
        document.body.appendChild(overlay);
        document.body.classList.add('modal-open');
        requestAnimationFrame(() => overlay.classList.add('open'));

        const input = overlay.querySelector('#recipient-search-input');
        const status = overlay.querySelector('.recipient-search-dialog__status');
        const results = overlay.querySelector('#recipient-search-results');
        const moreButton = overlay.querySelector('[data-recipient-more]');
        let candidates = [];
        let requestSequence = 0;
        let searchTimer = 0;
        let hasMore = false;
        let loadingMore = false;
        let selectedIndex = -1;
        let nextOffset = 0;
        let settled = false;

        const finish = (value) => {
          if (settled) return;
          settled = true;
          window.clearTimeout(searchTimer);
          requestSequence += 1;
          overlay.remove();
          document.body.classList.remove('modal-open');
          document.removeEventListener('keydown', onKeyDown);
          resolve(value);
        };

        const normalizedQuery = () => input.value.trim().replace(/^@/, '').trim();
        const renderCandidates = (items, append = false) => {
          const offset = append ? candidates.length : 0;
          const existingIds = append ? new Set(candidates.map((item) => String(item.id))) : new Set();
          const additions = items.filter((item) => item?.id && !existingIds.has(String(item.id)));
          if (!append) candidates = [];
          candidates.push(...additions);
          if (!append) results.replaceChildren();

          const rows = candidates.slice(offset).map((item, index) => {
            const institution = item.institution || '';
            const study = item.academicMajor || '';
            const location = [item.city, item.province].filter(Boolean).join(', ');
            const accountType = ({ student: 'Estudante', professor: 'Docente', creator: 'Criador' })[item.accountType] || '';
            const details = [
              [study, institution].filter(Boolean).join(' · '),
              [item.academicYear ? `Ano: ${item.academicYear}` : '', accountType, location].filter(Boolean).join(' · ')
            ].filter(Boolean);
            const avatar = item.avatarUrl
              ? `<img src="${escapeHTML(item.avatarUrl)}" alt="" loading="lazy" />`
              : `<span>${escapeHTML(item.initials || item.title?.slice(0, 2) || '?')}</span>`;
            const verification = item.verified
              ? `<span class="profile-verified-badge" role="img" aria-label="Conta verificada">${ICONS.verified}</span>` : '';
            return `<button type="button" class="recipient-search-result" role="option" aria-selected="false" data-recipient-index="${offset + index}">
              <span class="recipient-search-result__avatar">${avatar}</span>
              <span class="recipient-search-result__identity"><strong>${escapeHTML(item.title || 'Membro')}${verification}</strong>
                <span class="recipient-search-result__handle">${escapeHTML(item.author || '')}</span>
                ${details.length ? details.map((detail) => `<span class="recipient-search-result__details">${escapeHTML(detail)}</span>`).join('') : '<span class="recipient-search-result__details">Perfil público</span>'}
              </span><span class="recipient-search-result__arrow" aria-hidden="true">›</span>
            </button>`;
          }).join('');
          if (rows) results.insertAdjacentHTML('beforeend', rows);
        };

        const updateMoreButton = () => {
          moreButton.hidden = !hasMore;
          moreButton.disabled = loadingMore;
          moreButton.textContent = loadingMore ? 'A carregar…' : 'Mostrar mais pessoas';
        };

        const searchPage = async (query, offset, append, sequence) => {
          try {
            const response = await window.ImpactaApi.search(query, { offset });
            if (settled || !overlay.isConnected || sequence !== requestSequence || query !== normalizedQuery()) return;
            const users = (response?.results || []).filter((item) => item.type === 'user');
            nextOffset += users.length;
            renderCandidates(users.filter((item) => String(item.id) !== String(IMPACTA_DATA.currentUser?.id)), append);
            hasMore = Boolean(response?.userHasMore);
            loadingMore = false;
            updateMoreButton();
            selectedIndex = -1;
            results.querySelectorAll('.recipient-search-result').forEach((item) => item.setAttribute('aria-selected', 'false'));
            if (!candidates.length) {
              status.textContent = 'Não encontrámos perfis públicos. Tenta o nome completo, o @utilizador, o curso ou a instituição.';
            } else {
              status.textContent = `${candidates.length} ${candidates.length === 1 ? 'perfil encontrado' : 'perfis encontrados'}. Confirma o @utilizador e os dados académicos antes de escolher.`;
            }
          } catch (error) {
            if (settled || !overlay.isConnected || sequence !== requestSequence) return;
            loadingMore = false;
            updateMoreButton();
            status.textContent = error.message || 'Não foi possível pesquisar perfis. Tenta novamente.';
          }
        };

        const scheduleSearch = () => {
          window.clearTimeout(searchTimer);
          const query = normalizedQuery();
          const sequence = ++requestSequence;
          candidates = [];
          hasMore = false;
          loadingMore = false;
          selectedIndex = -1;
          nextOffset = 0;
          results.replaceChildren();
          updateMoreButton();
          if (query.length < 2) {
            status.textContent = 'Escreve pelo menos duas letras. Também podes procurar por @utilizador, curso ou instituição.';
            return;
          }
          status.textContent = 'A procurar perfis…';
          searchTimer = window.setTimeout(() => { void searchPage(query, 0, false, sequence); }, 220);
        };

        const onMore = () => {
          if (!hasMore || loadingMore) return;
          loadingMore = true;
          updateMoreButton();
          const sequence = requestSequence;
          void searchPage(normalizedQuery(), nextOffset, true, sequence);
        };

        const onKeyDown = (event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            finish(null);
            return;
          }
          if (event.target !== input) return;
          const options = [...results.querySelectorAll('.recipient-search-result')];
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            if (!options.length) return;
            event.preventDefault();
            const direction = event.key === 'ArrowDown' ? 1 : -1;
            selectedIndex = selectedIndex < 0
              ? (direction > 0 ? 0 : options.length - 1)
              : (selectedIndex + direction + options.length) % options.length;
            options.forEach((option, index) => {
              const selected = index === selectedIndex;
              option.classList.toggle('is-active', selected);
              option.setAttribute('aria-selected', String(selected));
            });
            options[selectedIndex].scrollIntoView({ block: 'nearest' });
          } else if (event.key === 'Enter') {
            const selected = selectedIndex >= 0 ? candidates[selectedIndex] : (candidates.length === 1 ? candidates[0] : null);
            if (selected) {
              event.preventDefault();
              finish(selected);
            }
          }
        };

        input.addEventListener('input', scheduleSearch);
        moreButton.addEventListener('click', onMore);
        document.addEventListener('keydown', onKeyDown);
        overlay.addEventListener('click', (event) => {
          if (event.target === overlay || event.target.closest('[data-recipient-cancel]')) finish(null);
          const button = event.target.closest('[data-recipient-index]');
          if (button) finish(candidates[Number(button.dataset.recipientIndex)] || null);
        });
        input.focus();
      });
    },

    async _openConversation(id, container) {
      this.activeConversationId = id;
      this.conversationReady = false;
      this.messageCursor = null;
      const content = container.querySelector('#inbox-content');
      content.innerHTML = renderEmptyState('A abrir conversa', '');
      try {
        const result = await window.ImpactaApi.messages(id);
        if (this.activeConversationId !== id) return;
        if (result.unreadCounts) IMPACTA_DATA.inbox.unreadCounts = result.unreadCounts;
        const messages = result.messages || [];
        const last = messages[messages.length - 1];
        this.messageCursor = last ? { createdAt: last.created_at, id: last.id } : null;
        const item = (IMPACTA_DATA.inbox.messages || []).find((message) => message.id === id);
        if (item) item.unread = 0;
        (IMPACTA_DATA.inbox.notifications || []).forEach((notification) => {
          if (notification.type === 'new_message' && notification.payload?.conversationId === id) notification.unread = false;
        });
        window.ImpactaApp?.updateUnreadBadges();
        const messagesMarkup = messages.length
          ? messages.map((message) => this._renderConversationMessage(message)).join('')
          : renderEmptyState('Ainda não há mensagens', 'Envia a primeira mensagem desta conversa.');
        content.innerHTML = `<section class="conversation-view"><button class="btn btn--outline" type="button" data-conversation-back>Voltar às mensagens</button>
          <h2 class="conversation-view__title"><span data-translate-ignore>${escapeHTML(item?.name || 'Conversa')}</span></h2><div class="conversation-view__messages" id="conversation-messages">${messagesMarkup}</div>
          <form id="conversation-reply-form"><label class="sr-only" for="conversation-reply">Escreve uma mensagem</label><textarea id="conversation-reply" maxlength="10000" placeholder="Escreve uma mensagem"></textarea>
            <div class="conversation-attachment-row" data-message-attachment-row><button class="btn btn--outline" type="button" data-select-message-file><span aria-hidden="true">📎</span> Anexar ficheiro</button>
              <input type="file" data-message-file accept="image/jpeg,image/png,image/webp,image/gif,image/bmp,image/tiff,video/mp4,video/quicktime,video/webm,video/x-msvideo,audio/wav,audio/flac,audio/ogg,audio/mpeg,audio/aac,audio/mp4,audio/webm,application/pdf,application/epub+zip,.pdf,.epub" hidden />
              <span class="conversation-attachment-row__name" data-message-file-name>Imagem, vídeo, áudio, PDF ou e-book</span>
              <button class="btn btn--outline" type="button" data-clear-message-file hidden>Retirar</button></div>
            <button class="btn btn--primary" type="submit">Enviar</button></form></section>`;
        this.conversationReady = true;
        const form = content.querySelector('#conversation-reply-form');
        let selectedFile = null;
        let preparedMedia = null;
        const fileInput = form?.querySelector('[data-message-file]');
        const fileName = form?.querySelector('[data-message-file-name]');
        const selectFileButton = form?.querySelector('[data-select-message-file]');
        const clearFileButton = form?.querySelector('[data-clear-message-file]');
        selectFileButton?.addEventListener('click', () => fileInput?.click());
        fileInput?.addEventListener('change', () => {
          selectedFile = fileInput.files?.[0] || null;
          preparedMedia = null;
          if (fileName) fileName.textContent = selectedFile?.name || 'Imagem, vídeo, áudio, PDF ou e-book';
          if (clearFileButton) clearFileButton.hidden = !selectedFile;
        });
        clearFileButton?.addEventListener('click', () => {
          selectedFile = null;
          preparedMedia = null;
          if (fileInput) fileInput.value = '';
          if (fileName) fileName.textContent = 'Imagem, vídeo, áudio, PDF ou e-book';
          clearFileButton.hidden = true;
        });
        form?.addEventListener('submit', async (event) => {
          event.preventDefault();
          const input = form.querySelector('textarea');
          const button = form.querySelector('button[type="submit"]');
          const body = input.value.trim();
          if (!body && !selectedFile) return window.Toast?.error('Escreve uma mensagem ou escolhe um anexo.');
          const formButtons = [...form.querySelectorAll('button')];
          formButtons.forEach((control) => { control.disabled = true; });
          const queueMessage = async (mediaAssetId = null) => {
            const existingMediaId = mediaAssetId || preparedMedia?.id || null;
            const files = [];
            if (selectedFile && !existingMediaId) {
              this._messageMediaKind(selectedFile);
              files.push(selectedFile);
            }
            return window.ImpactaActionQueue.enqueue('message', {
              conversationId: id, body, ...(existingMediaId ? { mediaAssetId: existingMediaId } : {})
            }, files);
          };
          const clearQueuedMessage = () => {
            input.value = '';
            selectedFile = null;
            preparedMedia = null;
            if (fileInput) fileInput.value = '';
            if (fileName) fileName.textContent = 'Imagem, v\u00eddeo, \u00e1udio, PDF ou e-book';
            if (clearFileButton) clearFileButton.hidden = true;
          };
          if (!navigator.onLine) {
            try {
              await queueMessage(null);
              clearQueuedMessage();
              window.Toast?.info('Mensagem guardada neste aparelho. Ser\u00e1 enviada quando a liga\u00e7\u00e3o regressar.');
            } catch (error) { window.Toast?.error(error.message); }
            finally { formButtons.forEach((control) => { control.disabled = false; }); button.textContent = 'Enviar'; }
            return;
          }
          try {
            let mediaAssetId = null;
            if (selectedFile) {
              if (!preparedMedia) {
                button.textContent = 'A enviar ficheiro…';
                preparedMedia = await window.ImpactaApi.uploadMedia(selectedFile, this._messageMediaKind(selectedFile), 'conversation');
              }
              if (preparedMedia.status !== 'ready') {
                button.textContent = 'A validar ficheiro…';
                preparedMedia = await this._waitForMediaReady(preparedMedia);
              }
              mediaAssetId = preparedMedia.id;
            }
            button.textContent = 'A enviar…';
            const response = await window.ImpactaApi.sendMessage(id, body, mediaAssetId);
            if (response?.queued) {
              clearQueuedMessage();
              window.Toast?.info('Mensagem guardada neste aparelho. Ser\u00e1 enviada quando a liga\u00e7\u00e3o regressar.');
              return;
            }
            const message = {
              ...response.message,
              sender_id: IMPACTA_DATA.currentUser.id,
              display_name: IMPACTA_DATA.currentUser.name,
              avatarUrl: IMPACTA_DATA.currentUser.avatarUrl || null,
              attachment: response.message.attachment || (preparedMedia ? {
                id: preparedMedia.id, name: preparedMedia.name, mimeType: preparedMedia.mimeType,
                sizeBytes: preparedMedia.sizeBytes, url: `/api/media/${encodeURIComponent(preparedMedia.id)}`
              } : null)
            };
            this.messageCursor = { createdAt: message.created_at, id: message.id };
            const list = content.querySelector('#conversation-messages');
            if (list) this._appendConversationMessages(list, [message]);
            input.value = '';
            selectedFile = null;
            preparedMedia = null;
            if (fileInput) fileInput.value = '';
            if (fileName) fileName.textContent = 'Imagem, vídeo, áudio, PDF ou e-book';
            if (clearFileButton) clearFileButton.hidden = true;
          } catch (error) {
            if (window.ImpactaActionQueue?.isConnectionFailure?.(error)) {
              try {
                await queueMessage(mediaAssetId);
                clearQueuedMessage();
                window.Toast?.info('Mensagem guardada neste aparelho. Ser\u00e1 enviada quando a liga\u00e7\u00e3o regressar.');
              } catch (queueError) { window.Toast?.error(queueError.message); }
            } else if (window.Toast) window.Toast.error(error.message);
          } finally {
            formButtons.forEach((control) => { control.disabled = false; });
            button.textContent = 'Enviar';
          }
        });
      } catch (error) {
        content.innerHTML = renderEmptyState('Não foi possível abrir a conversa', error.message);
      }
    }
  };

  function startInboxSyncWhenReady() {
    if (window.IMPACTA_DATA?.currentUser) window.InboxModule.startUnreadSync();
  }

  window.addEventListener('impacta:app-ready', startInboxSyncWhenReady);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && window.IMPACTA_DATA?.currentUser) {
      void window.InboxModule._refreshRealtime();
    }
  });
  startInboxSyncWhenReady();
})();
