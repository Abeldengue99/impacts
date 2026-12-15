(function () {
  'use strict';

  const escape = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[character]);
  const currentLocale = () => ['pt-AO', 'en', 'fr'].includes(window.I18n?.currentLang) ? window.I18n.currentLang : 'pt-AO';
  const formatTime = (value) => {
    try { return new Intl.DateTimeFormat(currentLocale(), { hour: '2-digit', minute: '2-digit' }).format(new Date(value)); }
    catch (_) { return ''; }
  };
  const formatRequestDate = (value) => {
    try { return new Intl.DateTimeFormat(currentLocale(), { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(value)); }
    catch (_) { return ''; }
  };
  const formatBytes = (value) => `${(Number(value || 0) / (1024 * 1024)).toFixed(1)} MB`;
  const roleLabel = (role) => role === 'owner' ? 'Fundador' : role === 'moderator' ? 'Moderador' : 'Membro';

  window.CommunityChatUI = {
    state: null,

    attach(container) {
      if (!container || container.dataset.communityChatBound) return;
      container.dataset.communityChatBound = 'true';
      container.addEventListener('click', (event) => {
        const button = event.target.closest('[data-open-community-chat]');
        if (!button) return;
        event.preventDefault();
        event.stopPropagation();
        void this.open(button.dataset.openCommunityChat);
      });
    },

    async open(communityId) {
      this.close();
      const overlay = document.createElement('div');
      overlay.className = 'community-chat-overlay';
      overlay.innerHTML = '<div class="community-chat-loading"><span class="community-chat-spinner"></span><strong>A preparar o chat…</strong></div>';
      document.body.appendChild(overlay);
      document.body.classList.add('community-chat-open');
      const state = {
        communityId, overlay, data: null, draft: '', reply: null,
        selectedFile: null, uploadedAssetId: null, busy: false, pollTimer: null,
        polling: false, closed: false
      };
      this.state = state;
      overlay.addEventListener('click', (event) => { void this._click(state, event); });
      overlay.addEventListener('submit', (event) => { void this._submit(state, event); });
      overlay.addEventListener('change', (event) => this._change(state, event));
      overlay.addEventListener('input', (event) => this._input(state, event));
      overlay.addEventListener('keydown', (event) => this._keydown(state, event));
      await this._refresh(state, true);
      if (state.closed) return;
      state.pollTimer = window.setInterval(() => {
        if (!document.hidden) void this._refresh(state, false);
      }, 6000);
      overlay.querySelector('[data-chat-close]')?.focus();
    },

    close() {
      const state = this.state;
      if (!state) return;
      state.closed = true;
      if (state.pollTimer) window.clearInterval(state.pollTimer);
      state.overlay.remove();
      document.body.classList.remove('community-chat-open');
      this.state = null;
    },

    async _refresh(state, initial) {
      if (state.closed || state.polling) return;
      state.polling = true;
      const previousIds = new Set((state.data?.messages || []).map((message) => message.id));
      try {
        const nextData = await window.ImpactaApi.communityChat(state.communityId);
        if (state.closed) return;
        const incoming = initial ? [] : (nextData.messages || []).filter((message) => !previousIds.has(message.id) && !message.isOwn);
        state.data = nextData;
        if (incoming.length && !nextData.muted) {
          const notice = incoming.length === 1
            ? `${incoming[0].sender}: ${(incoming[0].body || 'Enviou um anexo').slice(0, 90)}`
            : `${incoming.length} novas mensagens em ${nextData.community.name}.`;
          window.Toast?.info(notice, 3500);
        }
        this._render(state, !initial && (state.data.messages || []).some((message) => !previousIds.has(message.id)));
      } catch (error) {
        if (initial) state.overlay.innerHTML = `<div class="community-chat-loading community-chat-error"><strong>Não foi possível abrir o chat</strong><span>${escape(error.message)}</span><button type="button" class="btn btn--outline" data-chat-close>Fechar</button></div>`;
        else if (window.Toast) window.Toast.error(error.message);
      } finally {
        state.polling = false;
      }
    },

    _render(state, scrollToLatest = false) {
      const oldList = state.overlay.querySelector('.community-chat-messages');
      const wasNearEnd = !oldList || oldList.scrollHeight - oldList.scrollTop - oldList.clientHeight < 100;
      const oldScrollTop = oldList?.scrollTop || 0;
      const draft = state.overlay.querySelector('[data-chat-draft]')?.value;
      const oldMemberDialog = state.overlay.querySelector('[data-chat-members-modal]');
      const membersDialogOpen = Boolean(oldMemberDialog?.open);
      const memberSearchValue = state.overlay.querySelector('[data-chat-member-search]')?.value || '';
      const memberSearchFocused = document.activeElement?.matches('[data-chat-member-search]') || false;
      if (draft !== undefined) state.draft = draft;
      const data = state.data;
      const community = data.community;
      const canSend = data.chatOpen || data.canManage;
      const pinned = (data.messages || []).find((message) => message.isPinned);
      const memberMarkup = (data.members || []).map((member) => `
        <div class="community-chat-member" data-member-name="${escape(`${member.name} ${member.handle || ''}`.toLowerCase())}">
          ${this._avatar(member.avatarUrl, member.name)}
          <span class="community-chat-member__copy"><strong>${escape(member.name)}</strong><small>${escape(roleLabel(member.role))}</small></span>
          ${member.role !== 'member' ? '<span class="community-chat-member__badge" aria-label="Responsável">✦</span>' : ''}
        </div>`).join('');
      const joinRequests = data.canManage ? (data.joinRequests || []) : [];
      const joinRequestMarkup = joinRequests.length ? `
        <section class="community-chat-requests" aria-label="Pedidos para entrar na comunidade">
          <header><strong>Pedidos para entrar</strong><span>${joinRequests.length}</span></header>
          <div class="community-chat-request-list">${joinRequests.map((request, index) => `
            <article class="community-chat-request">
              ${request.avatarUrl && request.name ? this._avatar(request.avatarUrl, request.name) : '<span class="community-chat-request__avatar" aria-hidden="true">?</span>'}
              <div class="community-chat-request__copy">${request.name ? `<strong data-translate-ignore>${escape(request.name)}</strong>` : `<strong>Perfil privado · Pedido ${index + 1}</strong>`}
                <small>${request.handle ? `@${escape(request.handle)} · ` : ''}${escape(formatRequestDate(request.requestedAt))}</small></div>
              <div class="community-chat-request__actions"><button type="button" data-chat-request-action="approve" data-chat-request-user="${escape(request.userId)}">Aprovar</button>
                <button type="button" data-chat-request-action="reject" data-chat-request-user="${escape(request.userId)}">Recusar</button></div>
            </article>`).join('')}</div>
        </section>` : '';
      state.overlay.innerHTML = `
        <section class="community-chat-panel" role="dialog" aria-modal="true" aria-labelledby="community-chat-title">
          <div class="community-chat-main">
            <header class="community-chat-header">
              <div class="community-chat-header__identity"><span class="community-chat-live ${data.chatOpen ? '' : 'is-closed'}"></span><div><h1 id="community-chat-title">Chat da comunidade</h1><p><span data-translate-ignore>${escape(community.name)}</span> <span>·</span> ${data.chatOpen ? 'Conversa aberta' : 'Chat pausado'}</p></div></div>
              <div class="community-chat-header__actions">
                <button class="community-chat-members-open" type="button" data-chat-members-open aria-haspopup="dialog">
                  <span class="community-chat-members-open__icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.2"/><path d="M3.5 19v-1.2a5.5 5.5 0 0 1 11 0V19z"/><path d="M16 5.3a3.2 3.2 0 0 1 0 5.9M17.3 14a5.4 5.4 0 0 1 3.2 4.9V19h-3"/></svg></span>
                  <span class="community-chat-members-open__label">Membros</span><span class="community-chat-members-open__count">${Number(community.memberCount || data.members?.length || 0)}</span>
                </button>
                <button class="community-chat-setting ${data.muted ? 'is-active' : ''}" type="button" data-chat-mute aria-pressed="${Boolean(data.muted)}"><span>${data.muted ? '◖' : '◗'}</span><span class="community-chat-setting__label">${data.muted ? 'Ativar notificações' : 'Silenciar notificações'}</span></button>
                ${data.canManage ? `<button class="community-chat-setting community-chat-setting--admin" type="button" data-chat-toggle aria-pressed="${!data.chatOpen}"><span>${data.chatOpen ? 'Ⅱ' : '▶'}</span><span class="community-chat-setting__label">${data.chatOpen ? 'Pausar chat' : 'Reabrir chat'}</span></button>` : ''}
                <span class="community-chat-secure">🔒 Só membros</span>
                <button class="community-chat-close community-chat-close--header" type="button" data-chat-close aria-label="Fechar chat">×</button>
              </div>
            </header>
            ${joinRequestMarkup}
            ${!data.chatOpen ? `<div class="community-chat-paused" role="status"><strong>O chat está pausado</strong><span>${data.canManage ? 'Reabre o chat quando quiseres.' : 'Podes consultar as mensagens, mas não enviar novas.'}</span></div>` : ''}
            ${pinned ? `<button class="community-chat-pinned" type="button" data-chat-jump="${escape(pinned.id)}"><span>📌</span><span><small>FIXADA PELOS RESPONSÁVEIS</small><strong>${escape(pinned.body || pinned.attachment?.name || 'Anexo')}</strong></span><span aria-hidden="true">↗</span></button>` : ''}
            <div class="community-chat-messages" role="log" aria-live="polite" aria-label="Mensagens do chat">${(data.messages || []).length ? data.messages.map((message) => this._messageMarkup(state, message)).join('') : '<div class="community-chat-empty"><span>✦</span><strong>A conversa começa aqui</strong><p>Partilha uma ideia, faz uma pergunta ou envia um material de estudo.</p></div>'}</div>
            <form class="community-chat-composer" data-chat-form>
              <div class="community-chat-reply" data-chat-reply ${state.reply ? '' : 'hidden'}><span><small>A RESPONDER A</small><strong>${escape(state.reply?.sender || '')}</strong><span>${escape(state.reply?.body || 'Anexo')}</span></span><button type="button" data-chat-cancel-reply aria-label="Cancelar resposta">×</button></div>
              <div class="community-chat-file-chip" data-chat-file-chip ${state.selectedFile ? '' : 'hidden'}><span>📎</span><strong>${escape(state.selectedFile?.name || '')}</strong><small>${state.selectedFile ? formatBytes(state.selectedFile.size) : ''}</small><button type="button" data-chat-remove-file aria-label="Remover anexo">×</button></div>
              <div class="community-chat-compose-row">
                <label class="community-chat-attach ${canSend ? '' : 'is-disabled'}" title="Enviar foto, vídeo, áudio ou PDF">
                  <input type="file" data-chat-file accept="image/*,video/mp4,video/webm,video/quicktime,audio/*,.pdf,.epub" ${canSend ? '' : 'disabled'} />
                  <span aria-hidden="true">＋</span><span class="sr-only">Anexar conteúdo</span>
                </label>
                <textarea data-chat-draft maxlength="10000" rows="1" placeholder="Escreve para a comunidade…" aria-label="Escreve uma mensagem" ${canSend ? '' : 'disabled'}>${escape(state.draft)}</textarea>
                <button class="community-chat-send" type="submit" aria-label="Enviar mensagem" ${canSend ? '' : 'disabled'}>➤</button>
              </div>
              <div class="community-chat-composer-meta"><span data-chat-status>${canSend ? 'Foto 5 MB · Vídeo 25 MB · Áudio 10 MB · PDF 20 MB' : 'O chat está pausado.'}</span><span><kbd>Enter</kbd> envia · <kbd>Shift + Enter</kbd> nova linha</span></div>
            </form>
          </div>
        </section>
        <dialog class="community-chat-members-dialog" data-chat-members-modal aria-labelledby="community-chat-members-title">
          <div class="community-chat-members-dialog__content">
            <header class="community-chat-members-dialog__header">
              <div><h2 id="community-chat-members-title">Membros</h2><p>${Number(community.memberCount || data.members?.length || 0)} pessoas nesta comunidade</p></div>
              <button type="button" data-chat-members-close aria-label="Fechar lista de membros">×</button>
            </header>
            <label class="community-chat-member-search"><span aria-hidden="true">⌕</span><input type="search" data-chat-member-search placeholder="Procurar membro" aria-label="Procurar membro" /></label>
            <div class="community-chat-member-list">${memberMarkup || '<p class="community-chat-empty-members">Ainda não há membros.</p>'}</div>
          </div>
        </dialog>`;
      const list = state.overlay.querySelector('.community-chat-messages');
      if (list) list.scrollTop = scrollToLatest || wasNearEnd ? list.scrollHeight : oldScrollTop;
      const memberSearch = state.overlay.querySelector('[data-chat-member-search]');
      if (memberSearch) memberSearch.value = memberSearchValue;
      this._filterMembers(state);
      const membersDialog = state.overlay.querySelector('[data-chat-members-modal]');
      if (membersDialogOpen && membersDialog) {
        if (typeof membersDialog.showModal === 'function') membersDialog.showModal();
        else membersDialog.setAttribute('open', '');
        if (memberSearchFocused) memberSearch?.focus({ preventScroll: true });
      }
      this._resizeDraft(state.overlay.querySelector('[data-chat-draft]'));
    },

    _resizeDraft(textarea) {
      if (!textarea) return;
      textarea.style.height = 'auto';
      textarea.style.height = `${Math.min(textarea.scrollHeight, 120)}px`;
    },

    _avatar(url, name) {
      return `<span class="community-chat-avatar">${url ? `<img src="${escape(url)}" alt="" loading="lazy" />` : `<span>${escape((name || '?').trim().slice(0, 1).toUpperCase())}</span>`}</span>`;
    },

    _attachmentMarkup(communityId, attachment) {
      if (!attachment?.url) return '';
      const url = escape(attachment.url);
      const name = escape(attachment.name || 'Anexo');
      const mime = String(attachment.mimeType || '').toLowerCase();
      if (mime.startsWith('image/')) return `<a class="community-chat-attachment community-chat-attachment--image" href="${url}" target="_blank" rel="noopener"><img src="${url}" alt="${name}" loading="lazy" /></a>`;
      if (mime.startsWith('video/')) return `<video class="community-chat-attachment community-chat-attachment--video" src="${url}" controls playsinline preload="metadata"></video>`;
      if (mime.startsWith('audio/')) return `<audio class="community-chat-attachment community-chat-attachment--audio" src="${url}" controls preload="metadata"></audio>`;
      return `<a class="community-chat-attachment-file" href="${url}" target="_blank" rel="noopener"><span>PDF</span><strong data-translate-ignore>${name}</strong><small>${formatBytes(attachment.sizeBytes)} · Abrir ficheiro</small></a>`;
    },

    _messageMarkup(state, message) {
      const own = message.isOwn ?? (message.senderId === window.IMPACTA_DATA?.currentUser?.id);
      const reactionMarkup = (message.reactions || []).map((reaction) => `<button type="button" class="community-chat-reaction ${reaction.mine ? 'is-active' : ''}" data-chat-react="${escape(reaction.emoji)}" data-chat-message="${escape(message.id)}" aria-pressed="${Boolean(reaction.mine)}">${escape(reaction.emoji)} <small>${Number(reaction.count || 0)}</small></button>`).join('');
      const reply = message.replyTo ? `<button class="community-chat-quoted" type="button" data-chat-jump="${escape(message.replyTo.id)}"><strong>${escape(message.replyTo.sender)}</strong><span>${escape(message.replyTo.body || 'Anexo')}</span></button>` : '';
      const badge = message.verified ? `<span class="profile-verified-badge" role="img" aria-label="Conta verificada">${ICONS.verified}</span>` : '';
      const canEdit = own || state.data.canManage;
      const edited = message.editedAt ? '<span class="community-chat-edited-tag" title="Mensagem editada">Editada</span>' : '';
      return `<article class="community-chat-message ${own ? 'is-mine' : ''} ${message.isPinned ? 'is-pinned' : ''}" id="chat-message-${escape(message.id)}" data-chat-message-row="${escape(message.id)}">
        ${this._avatar(message.avatarUrl, message.sender)}
        <div class="community-chat-message__body"><div class="community-chat-message__meta"><strong><span data-translate-ignore>${escape(message.sender)}</span>${badge}</strong><time>${escape(formatTime(message.createdAt))}</time>${edited}${message.isPinned ? '<span class="community-chat-pin-tag">Fixada</span>' : ''}</div>
          ${reply}${message.body ? `<p class="community-chat-message__text">${escape(message.body).replace(/\n/g, '<br>')}</p>` : ''}
          ${this._attachmentMarkup(state.communityId, message.attachment)}
          <div class="community-chat-message__footer"><div class="community-chat-reactions">${reactionMarkup}<button type="button" class="community-chat-react-add" data-chat-react="👍" data-chat-message="${escape(message.id)}" aria-label="Reagir com gostei">＋</button></div>
            <div class="community-chat-message__tools"><button type="button" data-chat-reply="${escape(message.id)}" aria-label="Responder">↩</button>${canEdit ? `<button type="button" data-chat-edit="${escape(message.id)}" aria-label="Editar mensagem" title="Editar mensagem">✎</button>` : ''}${state.data.canManage ? `<button type="button" data-chat-pin="${escape(message.id)}" aria-label="${message.isPinned ? 'Desafixar' : 'Fixar'} mensagem">${message.isPinned ? '☆' : '⌖'}</button>` : ''}${own || state.data.canManage ? `<button type="button" data-chat-delete="${escape(message.id)}" aria-label="Apagar mensagem">⌫</button>` : ''}</div>
          </div>
        </div>
      </article>`;
    },

    async _click(state, event) {
      const membersDialog = state.overlay.querySelector('[data-chat-members-modal]');
      if (event.target === membersDialog) { this._closeMembersDialog(state); return; }
      if (event.target === state.overlay || event.target.closest('[data-chat-close]')) { this.close(); return; }
      const button = event.target.closest('button');
      if (!button) return;
      if (button.hasAttribute('data-chat-members-open')) { this._openMembersDialog(state); return; }
      if (button.hasAttribute('data-chat-members-close')) { this._closeMembersDialog(state); return; }
      if (button.dataset.chatRequestAction) {
        const decision = button.dataset.chatRequestAction;
        const requestButtons = Array.from(state.overlay.querySelectorAll(`[data-chat-request-user="${CSS.escape(button.dataset.chatRequestUser)}"]`));
        requestButtons.forEach((item) => { item.disabled = true; });
        try {
          await window.ImpactaApi.reviewCommunityJoinRequest(state.communityId, button.dataset.chatRequestUser, decision);
          await this._refresh(state, false);
          window.Toast?.success(decision === 'approve' ? 'Pedido aprovado. O novo membro jÃ¡ pode entrar no chat.' : 'Pedido recusado.');
        } catch (error) {
          window.Toast?.error(error.message);
          requestButtons.forEach((item) => { item.disabled = false; });
        }
        return;
      }
      if (button.hasAttribute('data-chat-remove-file')) {
        state.selectedFile = null; state.uploadedAssetId = null; this._render(state); return;
      }
      if (button.hasAttribute('data-chat-cancel-reply')) { state.reply = null; this._render(state); return; }
      if (button.hasAttribute('data-chat-mute')) {
        button.disabled = true;
        try {
          state.data.muted = (await window.ImpactaApi.setCommunityChatMuted(state.communityId, !state.data.muted)).muted;
          this._render(state);
        } catch (error) { window.Toast?.error(error.message); button.disabled = false; }
        return;
      }
      if (button.hasAttribute('data-chat-toggle')) {
        button.disabled = true;
        try {
          state.data.chatOpen = (await window.ImpactaApi.setCommunityChatOpen(state.communityId, !state.data.chatOpen)).chatOpen;
          this._render(state);
        } catch (error) { window.Toast?.error(error.message); button.disabled = false; }
        return;
      }
      if (button.dataset.chatReply) {
        const message = state.data.messages.find((item) => item.id === button.dataset.chatReply);
        if (message) { state.reply = { id: message.id, sender: message.sender, body: message.body || message.attachment?.name || 'Anexo' }; this._render(state); state.overlay.querySelector('[data-chat-draft]')?.focus(); }
        return;
      }
      if (button.dataset.chatEdit) {
        const message = state.data.messages.find((item) => item.id === button.dataset.chatEdit);
        if (!message || (!message.isOwn && !state.data.canManage)) return;
        const body = await window.ImpactaDialogs.prompt('Editar mensagem', 'Atualiza o texto ou adiciona uma legenda. O anexo mantém-se.', {
          label: 'Mensagem ou legenda', value: message.body || '', type: 'textarea', rows: 5,
          maxLength: 10000, required: true, confirmLabel: 'Guardar alterações'
        });
        if (body === null) return;
        if (!body.trim()) { window.Toast?.error('A mensagem não pode ficar vazia.'); return; }
        if (body.trim() === (message.body || '')) { window.Toast?.info('Não há alterações para guardar.'); return; }
        try {
          const result = await window.ImpactaApi.updateCommunityChatMessage(state.communityId, message.id, body);
          message.body = result.message?.body || body.trim();
          message.editedAt = result.message?.editedAt || new Date().toISOString();
          this._render(state);
          window.Toast?.success('Mensagem atualizada.');
        } catch (error) { window.Toast?.error(error.message); }
        return;
      }
      if (button.dataset.chatDelete) {
        const confirmed = await window.ImpactaDialogs.confirm('Apagar mensagem?', 'Apagar esta mensagem do chat?', {
          danger: true,
          confirmLabel: 'Apagar'
        });
        if (!confirmed) return;
        try { await window.ImpactaApi.deleteCommunityChatMessage(state.communityId, button.dataset.chatDelete); await this._refresh(state, false); }
        catch (error) { window.Toast?.error(error.message); }
        return;
      }
      if (button.dataset.chatPin) {
        const message = state.data.messages.find((item) => item.id === button.dataset.chatPin);
        try { await window.ImpactaApi.pinCommunityChatMessage(state.communityId, button.dataset.chatPin, !message?.isPinned); await this._refresh(state, false); }
        catch (error) { window.Toast?.error(error.message); }
        return;
      }
      if (button.dataset.chatReact) {
        try { await window.ImpactaApi.reactToCommunityChatMessage(state.communityId, button.dataset.chatMessage, button.dataset.chatReact); await this._refresh(state, false); }
        catch (error) { window.Toast?.error(error.message); }
        return;
      }
      if (button.dataset.chatJump) {
        state.overlay.querySelector(`#chat-message-${CSS.escape(button.dataset.chatJump)}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    },

    _change(state, event) {
      if (!event.target.matches('[data-chat-file]')) return;
      state.selectedFile = event.target.files?.[0] || null;
      state.uploadedAssetId = null;
      this._render(state);
    },

    _input(state, event) {
      if (event.target.matches('[data-chat-draft]')) {
        state.draft = event.target.value;
        this._resizeDraft(event.target);
      }
      if (event.target.matches('[data-chat-member-search]')) this._filterMembers(state);
    },

    _keydown(state, event) {
      if (event.key === 'Escape') {
        const membersDialog = state.overlay.querySelector('[data-chat-members-modal]');
        event.preventDefault();
        if (membersDialog?.open) this._closeMembersDialog(state);
        else this.close();
        return;
      }
      if (event.target.matches('[data-chat-draft]') && event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        event.target.form?.requestSubmit();
      }
    },

    _filterMembers(state) {
      const query = (state.overlay.querySelector('[data-chat-member-search]')?.value || '').trim().toLocaleLowerCase(currentLocale());
      state.overlay.querySelectorAll('.community-chat-member').forEach((member) => {
        member.hidden = query && !member.dataset.memberName.includes(query);
      });
    },

    _openMembersDialog(state) {
      const dialog = state.overlay.querySelector('[data-chat-members-modal]');
      if (!dialog || dialog.open) return;
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
      dialog.querySelector('[data-chat-member-search]')?.focus({ preventScroll: true });
    },

    _closeMembersDialog(state) {
      const dialog = state.overlay.querySelector('[data-chat-members-modal]');
      if (dialog?.open && typeof dialog.close === 'function') dialog.close();
      else dialog?.removeAttribute('open');
      state.overlay.querySelector('[data-chat-members-open]')?.focus({ preventScroll: true });
    },

    async _submit(state, event) {
      const form = event.target.closest('[data-chat-form]');
      if (!form) return;
      event.preventDefault();
      if (state.busy) return;
      const body = form.querySelector('[data-chat-draft]')?.value.trim() || '';
      const file = state.selectedFile;
      if (!body && !file) return;
      if (!state.data.chatOpen && !state.data.canManage) return;
      state.busy = true;
      const send = form.querySelector('.community-chat-send');
      const status = form.querySelector('[data-chat-status]');
      if (send) send.disabled = true;
      try {
        let mediaAssetId = state.uploadedAssetId;
        if (file && !mediaAssetId) {
          const kind = file.type.startsWith('image/') ? 'photo'
            : file.type.startsWith('video/') ? 'video'
              : file.type.startsWith('audio/') ? 'audio'
                : (/\.pdf$/i.test(file.name) || file.type === 'application/pdf' || /\.epub$/i.test(file.name)) ? 'ebook'
                  : null;
          if (!kind) throw new Error('Escolhe uma imagem, vídeo, áudio, PDF ou e-book suportado.');
          if (status) status.textContent = 'A enviar o anexo…';
          const uploaded = await window.ImpactaApi.uploadMedia(file, kind, 'post');
          if (!uploaded?.id) throw new Error('O servidor não confirmou o envio do anexo.');
          mediaAssetId = uploaded.id;
          state.uploadedAssetId = mediaAssetId;
          let current = uploaded;
          for (let attempt = 0; current.status === 'quarantined' && attempt < 90; attempt += 1) {
            if (status) status.textContent = 'A validar o anexo…';
            await new Promise((resolve) => window.setTimeout(resolve, 1500));
            current = await window.ImpactaApi.mediaStatus(mediaAssetId);
          }
          if (current.status === 'rejected') throw new Error('O anexo não passou na validação. Escolhe outro ficheiro.');
          if (current.status !== 'ready') throw new Error('O anexo continua a ser preparado. Tenta enviar novamente daqui a pouco.');
        }
        if (status) status.textContent = 'A enviar mensagem…';
        await window.ImpactaApi.sendCommunityChatMessage(state.communityId, body, mediaAssetId, state.reply?.id || null);
        form.reset();
        const draftInput = form.querySelector('[data-chat-draft]');
        if (draftInput) draftInput.value = '';
        state.draft = '';
        state.reply = null;
        state.selectedFile = null;
        state.uploadedAssetId = null;
        await this._refresh(state, true);
      } catch (error) {
        if (window.Toast) window.Toast.error(error.message);
        if (status) status.textContent = error.message;
      } finally {
        state.busy = false;
        const button = state.overlay.querySelector('.community-chat-send');
        if (button) button.disabled = !state.data.chatOpen && !state.data.canManage;
      }
    }
  };
})();
