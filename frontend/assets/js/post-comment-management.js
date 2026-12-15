(function () {
  'use strict';
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const norm = (value) => String(value || '').replace(/\s+/g, ' ').trim();
  let activeDialog = null;
  let activeEscapeHandler = null;

  function apiBase() {
    if (window.ImpactaApi?.base) return String(window.ImpactaApi.base).replace(/\/$/, '');
    const config = window.ImpactaConfig || window.impactaConfig || {};
    return String(config.API_BASE_URL || config.API_URL || config.apiBaseUrl || config.apiUrl || window.IMPACTA_API_URL || `${window.location.origin}/api`).replace(/\/$/, '');
  }

  function currentUser() {
    const app = window.ImpactaApp || {};
    const api = window.ImpactaApi || {};
    const direct = window.IMPACTA_DATA?.currentUser || app.currentUser || app.state?.currentUser || app.user || app.state?.user || api.currentUser || api.user;
    if (direct && (direct.id || direct.userId || direct.user_id || direct.display_name || direct.displayName || direct.handle)) return direct;
    try {
      for (const key of ['impacta_user', 'currentUser', 'user']) {
        const value = localStorage.getItem(key);
        if (value) return JSON.parse(value);
      }
    } catch (_) { /* Ignora dados locais do utilizador que estejam desactualizados ou inválidos. */ }
    return {};
  }

  function authHeaders(json = false) {
    const headers = { Accept: 'application/json' };
    if (json) headers['Content-Type'] = 'application/json';
    try {
      // A API autentica o pedido através do cookie de sessão HttpOnly.
    } catch (_) { /* O armazenamento pode estar desactivado no navegador. */ }
    return headers;
  }

  function getOwnerInfo(item, kind) {
    const ownerId = item.dataset.authorId || item.dataset.userId || item.dataset.ownerId
      || $('[data-author-id], [data-user-id]', item)?.dataset.authorId
      || $('[data-author-id], [data-user-id]', item)?.dataset.userId;
    const author = $('[data-author-name], .post-author, .comment-author, .post-card__user-name, [class*="author"]', item);
    const ownerName = item.dataset.authorName || author?.dataset.authorName || norm(author?.innerText || author?.textContent);
    const user = currentUser();
    const userId = user.id || user.userId || user.user_id;
    const userName = user.display_name || user.displayName || user.fullName || user.name;
    const userHandle = String(user.handle || user.username || '').replace(/^@/, '').toLowerCase();
    const ownerHandle = String(item.dataset.authorHandle || author?.dataset.handle || '').replace(/^@/, '').toLowerCase();
    const ownsById = Boolean(ownerId && userId && String(ownerId) === String(userId));
    const ownsByHandle = Boolean(ownerHandle && userHandle && ownerHandle === userHandle);
    const ownsByName = Boolean(ownerName && userName && norm(ownerName).toLocaleLowerCase('pt') === norm(userName).toLocaleLowerCase('pt'));
    // Usa a identidade do autor em vez de confiar num indicador data-is-own antigo.
    // Cartões antigos com hashtags podem surgir antes do carregamento do utilizador actual.
    const owns = item.dataset.isOwn === 'true'
      || ownsById
      || ownsByHandle
      || (item.dataset.isOwn !== 'false' && ownsByName);
    return { owns: Boolean(owns), id: kind === 'post' ? item.dataset.postId : item.dataset.commentId };
  }

  function findTextNode(item, kind) {
    const selectors = kind === 'post'
      ? '[data-post-content], .post-card__content, .post-content, .post-text, .publication-content, [class*="post-body"]'
      : '[data-comment-content], .comment-content, .comment-text, [class*="comment-body"]';
    let content = $(selectors, item);
    if (!content && kind === 'post' && item.matches('.post-card')) return null;
    if (!content) {
      const paragraphs = $$('p', item).filter((p) => !p.closest('.post-author,.comment-author,[class*="actions"],time'));
      content = paragraphs[paragraphs.length - 1] || null;
    }
    return content;
  }

  function buildDialog(title, description, content, onConfirm, danger = false) {
    if (activeEscapeHandler) document.removeEventListener('keydown', activeEscapeHandler);
    activeDialog?.remove();
    activeDialog = null;
    document.body.classList.remove('modal-open');
    const previousFocus = document.activeElement;
    const overlay = document.createElement('div');
    overlay.className = 'content-manage-overlay';
    const dialog = document.createElement('section');
    dialog.className = 'content-manage-dialog';
    if (danger) dialog.classList.add('is-danger');
    dialog.setAttribute('role', 'dialog'); dialog.setAttribute('aria-modal', 'true'); dialog.setAttribute('aria-labelledby', 'content-manage-title'); dialog.setAttribute('aria-describedby', 'content-manage-description');
    const heading = document.createElement('h2'); heading.textContent = title; heading.id = 'content-manage-title';
    const headingRow = document.createElement('div'); headingRow.className = 'content-manage-heading';
    const mark = document.createElement('span'); mark.className = danger ? 'content-manage-mark is-danger' : 'content-manage-mark'; mark.textContent = danger ? '!' : '✎';
    headingRow.append(mark, heading);
    const detail = document.createElement('p'); detail.id = 'content-manage-description'; detail.textContent = description;
    const body = document.createElement('div'); body.className = 'content-manage-body';
    if (content) body.append(content);
    const status = document.createElement('p'); status.className = 'content-manage-status'; status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
    const actions = document.createElement('div'); actions.className = 'content-manage-actions';
    const cancel = document.createElement('button'); cancel.type = 'button'; cancel.className = 'content-manage-cancel'; cancel.textContent = 'Cancelar';
    const confirm = document.createElement('button'); confirm.type = 'button'; confirm.className = danger ? 'content-manage-confirm is-danger' : 'content-manage-confirm'; confirm.textContent = danger ? 'Eliminar' : 'Guardar alterações';
    actions.append(cancel, confirm); dialog.append(headingRow, detail, body, status, actions); overlay.append(dialog);
    const close = () => {
      overlay.remove();
      if (activeEscapeHandler) document.removeEventListener('keydown', activeEscapeHandler);
      activeEscapeHandler = null;
      activeDialog = null;
      document.body.classList.remove('modal-open');
      if (previousFocus?.isConnected && typeof previousFocus.focus === 'function') previousFocus.focus();
    };
    let submitting = false;
    cancel.addEventListener('click', () => { if (!submitting) close(); });
    overlay.addEventListener('click', (event) => { if (!submitting && event.target === overlay) close(); });
    confirm.addEventListener('click', async () => {
      submitting = true;
      confirm.disabled = true; cancel.disabled = true; status.textContent = danger ? 'A eliminar…' : 'A guardar…';
      try { await onConfirm(); close(); }
      catch (error) { submitting = false; status.textContent = error.message || 'Não foi possível concluir a ação.'; confirm.disabled = false; cancel.disabled = false; }
    });
    activeEscapeHandler = (event) => {
      if (activeDialog !== overlay) return;
      if (event.key === 'Escape' && !submitting) close();
      if (event.key === 'Tab') {
        const focusable = $$('button:not(:disabled), textarea:not(:disabled), [href], [tabindex]:not([tabindex="-1"])', dialog)
          .filter((element) => !element.hidden);
        if (!focusable.length) { event.preventDefault(); return; }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', activeEscapeHandler);
    activeDialog = overlay; document.body.classList.add('modal-open'); document.body.append(overlay); confirm.focus();
    return { dialog, status, confirm };
  }

  async function requestChange(kind, id, method, content) {
    const plural = kind === 'post' ? 'posts' : 'comments';
    const path = `/${plural}/${encodeURIComponent(id)}/manage`;
    if (window.ImpactaApi?.request) {
      return window.ImpactaApi.request(path, {
        method,
        ...(method === 'PATCH' ? { body: { content } } : {})
      });
    }
    const response = await fetch(`${apiBase()}/${plural}/${encodeURIComponent(id)}/manage`, {
      method, headers: authHeaders(method === 'PATCH'), credentials: 'include',
      ...(method === 'PATCH' ? { body: JSON.stringify({ content }) } : {})
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || 'A ação não foi concluída.');
    return result;
  }

  function setTextWithBreaks(element, value) {
    element.replaceChildren();
    String(value || '').split(/\r?\n/).forEach((line, index) => {
      if (index) element.append(document.createElement('br'));
      element.append(document.createTextNode(line));
    });
  }

  function syncPostHashtags(item, hashtags, content) {
    const tags = Array.isArray(hashtags) ? hashtags : [...new Set(((content || '').match(/#([\p{L}\p{N}_]{1,64})/gu) || []).map((value) => value.toLowerCase()))];
    let container = $('[data-post-hashtags]', item);
    if (!tags.length) { container?.remove(); return; }
    if (!container) {
      container = document.createElement('div');
      container.className = 'post-card__hashtags';
      container.setAttribute('data-post-hashtags', '');
      const contentNode = $('[data-post-content]', item);
      const mediaNode = $('.post-card__media, .post-video-card, .post-card__audio, .post-doc-card', item);
      if (contentNode) contentNode.after(container);
      else if (mediaNode) mediaNode.before(container);
      else {
        const header = $('.post-card__header', item);
        if (header) header.after(container);
        else item.prepend(container);
      }
    }
    container.replaceChildren(...tags.map((tag) => {
      const chip = document.createElement('span');
      chip.className = 'hashtag';
      chip.textContent = String(tag).startsWith('#') ? String(tag) : `#${tag}`;
      return chip;
    }));
  }

  function markPostEdited(item) {
    const meta = $('.post-card__user-meta', item);
    if (!meta || $('[data-post-edited]', meta)) return;
    const label = document.createElement('span');
    label.className = 'content-manage-edited-tag';
    label.dataset.postEdited = 'true';
    label.textContent = 'Editada';
    meta.append(label);
  }

  function editItem(item, kind, id) {
    const current = findTextNode(item, kind);
    const textarea = document.createElement('textarea');
    textarea.maxLength = kind === 'post' ? 10000 : 1000;
    textarea.value = current?.innerText || current?.textContent || '';
    textarea.placeholder = kind === 'post' ? 'Escreve o texto da publicação…' : 'Escreve o texto do comentário…';
    textarea.setAttribute('aria-label', kind === 'post' ? 'Texto da publicação' : 'Texto do comentário');
    const editor = document.createElement('div'); editor.className = 'content-manage-editor';
    const counter = document.createElement('span'); counter.className = 'content-manage-counter'; counter.setAttribute('aria-live', 'polite');
    const updateCounter = () => { const locale = window.I18n?.currentLang || 'pt-AO'; counter.textContent = `${textarea.value.length.toLocaleString(locale)} / ${textarea.maxLength.toLocaleString(locale)}`; };
    editor.append(textarea, counter);
    textarea.addEventListener('input', updateCounter);
    updateCounter();
    const description = kind === 'post'
      ? 'Atualiza o texto; os anexos e as reações mantêm-se.'
      : 'As alterações ficam guardadas na tua conta.';
    const modal = buildDialog(kind === 'post' ? 'Editar publicação' : 'Editar comentário', description, editor, async () => {
      const result = await requestChange(kind, id, 'PATCH', textarea.value);
      const updated = kind === 'post' ? result.post : result.comment;
      const newContent = updated?.content ?? textarea.value.trim();
      if (kind === 'post') {
        let contentNode = current;
        if (!newContent) contentNode?.remove();
        else {
          if (!contentNode) {
            contentNode = document.createElement('p');
            contentNode.className = 'post-card__content';
            contentNode.setAttribute('data-post-content', '');
            const header = $('.post-card__header', item);
            if (header) header.after(contentNode);
            else item.prepend(contentNode);
          }
          setTextWithBreaks(contentNode, newContent);
        }
        syncPostHashtags(item, updated?.hashtags, newContent);
        markPostEdited(item);
      } else if (current) setTextWithBreaks(current, newContent);
      else item.insertAdjacentText('afterbegin', newContent);
      item.dataset.edited = 'true';
      item.dispatchEvent(new CustomEvent('impacta:content-updated', { bubbles: true, detail: { kind, id, content: newContent } }));
      window.Toast?.success(kind === 'post' ? 'Publicação atualizada.' : 'Comentário atualizado.');
    });
    modal.dialog.classList.add('is-editing');
    window.setTimeout(() => textarea.focus(), 0);
  }

  function deleteItem(item, kind, id) {
    const description = kind === 'post'
      ? 'A publicação será removida do feed. Esta ação não pode ser anulada.'
      : 'O comentário será removido da conversa. Esta ação não pode ser anulada.';
    buildDialog(kind === 'post' ? 'Eliminar publicação?' : 'Eliminar comentário?', description, null, async () => {
      await requestChange(kind, id, 'DELETE');
      item.classList.add('content-manage-removing');
      window.setTimeout(() => item.remove(), 180);
      window.Toast?.success(kind === 'post' ? 'Publicação eliminada.' : 'Comentário eliminado.');
    }, true);
  }

  const reportReasons = [
    ['spam', 'Spam ou conteúdo enganador'],
    ['harassment', 'Assédio ou intimidação'],
    ['misinformation', 'Informação falsa'],
    ['inappropriate', 'Conteúdo impróprio'],
    ['copyright', 'Violação de direitos de autor'],
    ['hate_speech', 'Discurso de ódio'],
    ['impersonation', 'Falsidade de identidade'],
    ['other', 'Outro motivo']
  ];

  function reportPost(id) {
    const form = document.createElement('div');
    form.className = 'content-manage-report-form';
    const reasonLabel = document.createElement('label');
    reasonLabel.textContent = 'Motivo da denúncia';
    const reason = document.createElement('select');
    reason.setAttribute('aria-label', 'Motivo da denúncia');
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = 'Escolhe um motivo';
    placeholder.disabled = true;
    placeholder.selected = true;
    reason.append(placeholder);
    reportReasons.forEach(([value, label]) => {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = label;
      reason.append(option);
    });
    reasonLabel.append(reason);
    const detailsLabel = document.createElement('label');
    detailsLabel.textContent = 'Detalhes (opcional)';
    const details = document.createElement('textarea');
    details.maxLength = 2000;
    details.placeholder = 'Acrescenta informação que ajude a equipa a analisar a denúncia.';
    details.setAttribute('aria-label', 'Detalhes da denúncia (opcional)');
    detailsLabel.append(details);
    form.append(reasonLabel, detailsLabel);

    const modal = buildDialog('Denunciar publicação', 'A denúncia será enviada em privado à equipa de moderação.', form, async () => {
      if (!reason.value) throw new Error('Escolhe o motivo da denúncia para continuar.');
      if (!window.ImpactaApi?.reportPost) throw new Error('A função de denúncia não está disponível. Actualiza a página e tenta novamente.');
      await window.ImpactaApi.reportPost(id, reason.value, details.value.trim());
      window.Toast?.success('Denúncia enviada. A equipa irá analisá-la.');
    });
    modal.confirm.textContent = 'Enviar denúncia';
    window.setTimeout(() => reason.focus(), 0);
  }

  function removeHiddenAuthorPosts(userId) {
    const id = String(userId || '');
    if (!id) return;
    $$('.post-card').forEach((card) => {
      const authorIds = [card.dataset.authorId, ...$$('.post-card__shared[data-author-id]', card).map((source) => source.dataset.authorId)];
      if (authorIds.some((authorId) => String(authorId || '') === id)) card.remove();
    });
  }

  function hideAuthor(authorId, authorName) {
    if (!authorId) {
      window.Toast?.error('Não foi possível identificar a pessoa desta publicação. Actualiza o feed e tenta novamente.');
      return;
    }
    const name = norm(authorName) || 'esta pessoa';
    buildDialog('Deixar de ver publicações?', `As publicações de ${name} deixarão de aparecer no teu feed. Podes reverter esta escolha no menu de qualquer publicação dessa pessoa.`, null, async () => {
      if (!window.ImpactaApi?.hideUser) throw new Error('A opção de ocultar publicações não está disponível. Actualiza a página e tenta novamente.');
      await window.ImpactaApi.hideUser(authorId);
      removeHiddenAuthorPosts(authorId);
      window.Toast?.success(`Deixaste de ver publicações de ${name}.`);
    }, true);
  }

  function unhideAuthor(authorId, authorName) {
    const name = norm(authorName) || 'esta pessoa';
    buildDialog('Voltar a ver publicações?', `As publicações de ${name} voltarão a aparecer no feed.`, null, async () => {
      if (!window.ImpactaApi?.unhideUser) throw new Error('Não foi possível actualizar esta preferência. Tenta novamente.');
      await window.ImpactaApi.unhideUser(authorId);
      window.Toast?.success(`As publicações de ${name} voltarão a aparecer no feed.`);
      window.setTimeout(() => window.location.reload(), 450);
    });
  }

  function attachActions(item, kind) {
    const id = kind === 'post' ? item.dataset.postId : item.dataset.commentId;
    if (!id || item.dataset.manageActions === 'true') return;
    const owner = getOwnerInfo(item, kind);
    if (kind === 'comment' && !owner.owns) return;
    item.dataset.manageActions = 'true';
    item.classList.add('content-manage-item');
    const placement = kind === 'post'
      ? $('.post-card__header, .post-header, header, [class*="post-head"], [class*="post-author"]', item) || item
      : $('.comment-header, [class*="comment-head"], [class*="comment-author"]', item) || item;
    const legacyMoreButton = $$('button', placement).find((candidate) => {
      const label = `${candidate.getAttribute('aria-label') || ''} ${candidate.title || ''}`.trim();
      const text = (candidate.innerText || candidate.textContent || '').trim();
      return candidate.matches('.post-card__more, .content-manage-menu-button')
        || /more options|mais op[cç][õo]es|op[cç][õo]es da publica[cç][ãa]o/i.test(label)
        || /^[⋮…⋯]$/.test(text);
    });
    const button = $('.content-manage-menu-button, .post-card__more', item) || legacyMoreButton || document.createElement('button');
    button.type = 'button'; button.classList.add('content-manage-menu-button');
    button.setAttribute('aria-haspopup', 'menu');
    button.setAttribute('aria-label', kind === 'post' ? 'Opções da publicação' : 'Opções do comentário');
    button.setAttribute('aria-expanded', 'false'); button.textContent = '⋮';
    const menu = document.createElement('div'); menu.className = 'content-manage-menu'; menu.setAttribute('role', 'menu'); menu.hidden = true;
    menu.id = `content-manage-menu-${kind}-${id}-${++menuSequence}`;
    button.setAttribute('aria-controls', menu.id);
    const menuActions = [];
    const addMenuAction = (label, handler, danger = false) => {
      const action = document.createElement('button');
      action.type = 'button';
      action.setAttribute('role', 'menuitem');
      action.textContent = label;
      if (danger) action.classList.add('is-danger');
      action.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        menu.hidden = true;
        button.setAttribute('aria-expanded', 'false');
        handler();
      });
      menu.append(action);
      menuActions.push(action);
      return action;
    };
    if (kind === 'comment' || owner.owns) {
      addMenuAction('Editar', () => editItem(item, kind, id));
      addMenuAction('Eliminar', () => deleteItem(item, kind, id), true);
    } else {
      const authorId = item.dataset.authorId || '';
      const authorName = item.dataset.authorName || $('.post-card__user-name', item)?.textContent || '';
      addMenuAction('Denunciar publicação', () => reportPost(id));
      const hideAction = addMenuAction('Deixar de ver publicações', () => hideAuthor(authorId, authorName));
      hideAction.dataset.hideAuthorAction = 'true';
      hideAction.dataset.authorId = authorId;
      hideAction.dataset.authorName = authorName;
      const unhideAction = addMenuAction('Voltar a ver publicações', () => unhideAuthor(authorId, authorName));
      unhideAction.dataset.unhideAuthorAction = 'true';
      unhideAction.dataset.authorId = authorId;
      unhideAction.dataset.authorName = authorName;
      unhideAction.hidden = true;
    }
    const actions = document.createElement('div'); actions.className = 'content-manage-actions-anchor';
    actions.append(button, menu); placement.append(actions);
    menu.addEventListener('keydown', (event) => {
      const choices = menuActions.filter((action) => !action.hidden);
      const index = choices.indexOf(document.activeElement);
      if (event.key === 'Escape') { menu.hidden = true; button.setAttribute('aria-expanded', 'false'); button.focus(); }
      else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        choices[(index + (event.key === 'ArrowDown' ? 1 : -1) + choices.length) % choices.length].focus();
      } else if (event.key === 'Home') { event.preventDefault(); choices[0]?.focus(); }
      else if (event.key === 'End') { event.preventDefault(); choices[choices.length - 1]?.focus(); }
      else if (event.key === 'Tab' && ((event.shiftKey && document.activeElement === choices[0]) || (!event.shiftKey && document.activeElement === choices[choices.length - 1]))) {
        menu.hidden = true; button.setAttribute('aria-expanded', 'false');
      }
    });
  }

  let menuSequence = 0;

  async function refreshHiddenAuthors() {
    if (!window.ImpactaApi?.hiddenUsers) return;
    try {
      const result = await window.ImpactaApi.hiddenUsers();
      const hidden = new Set((result.users || []).map((user) => String(user.id)));
      $$('.content-manage-menu [data-hide-author-action]').forEach((action) => {
        const unhideAction = action.parentElement.querySelector('[data-unhide-author-action]');
        const isHidden = hidden.has(String(action.dataset.authorId));
        action.hidden = isHidden;
        if (unhideAction) unhideAction.hidden = !isHidden;
      });
    } catch (_) { /* A falha ao carregar a preferência não bloqueia os restantes comandos. */ }
  }

  function scan() {
    $$('.post-card[data-post-id]').forEach((item) => attachActions(item, 'post'));
    $$('[data-comment-id]').forEach((item) => attachActions(item, 'comment'));
  }

  function showManagementIssue(item, message) {
    let notice = $('[data-content-manage-notice]', item);
    if (!notice) {
      notice = document.createElement('p');
      notice.dataset.contentManageNotice = 'true';
      notice.setAttribute('role', 'alert');
      notice.style.cssText = 'margin:10px 0;padding:10px 12px;border:1px solid #efb7bf;border-radius:10px;background:#fff1f2;color:#9d2638;font-size:13px;line-height:1.45;overflow-wrap:anywhere';
      ($('.post-card__header', item) || item).after(notice);
    }
    notice.textContent = message;
  }

  function openManagementMenu(item, button) {
    attachActions(item, 'post');
    if (item.dataset.manageActions !== 'true') return false;
    const menu = button.parentElement?.querySelector('.content-manage-menu');
    if (!menu) return false;
    $$('.content-manage-menu').forEach((other) => {
      if (other !== menu) { other.hidden = true; other.previousElementSibling?.setAttribute('aria-expanded', 'false'); }
    });
    menu.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    menu.querySelector('[role="menuitem"]:not([hidden])')?.focus({ preventScroll: true });
    void refreshHiddenAuthors();
    return true;
  }

  // Alguns cartões antigos com hashtags surgem antes de o autor autenticado
  // estar disponível no feed. Confirma a autoria ao clicar nas opções e abre
  // o mesmo menu de edição e remoção sem actualizar o cartão.
  function isOverflowButton(button) {
    if (!button) return false;
    const label = `${button.getAttribute('aria-label') || ''} ${button.title || ''}`.trim();
    const text = (button.innerText || button.textContent || '').trim();
    return button.matches('.post-card__more, .content-manage-menu-button')
      || /more options|mais op[cç][õo]es|op[cç][õo]es da publica[cç][ãa]o/i.test(label)
      || /^[⋮…⋯]$/.test(text);
  }

  window.addEventListener('click', (event) => {
    const clickedButton = event.target instanceof Element ? event.target.closest('button') : null;
    const item = clickedButton?.closest('.post-card[data-post-id]');
    const button = isOverflowButton(clickedButton) ? clickedButton : null;
    if (!button || !item) return;

    if (item.dataset.manageActions === 'true') {
      const menu = button.parentElement?.querySelector('.content-manage-menu');
      if (!menu) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const shouldOpen = menu.hidden;
      $$('.content-manage-menu').forEach((other) => {
        if (other !== menu) { other.hidden = true; other.previousElementSibling?.setAttribute('aria-expanded', 'false'); }
      });
      menu.hidden = !shouldOpen;
      button.setAttribute('aria-expanded', String(shouldOpen));
      if (shouldOpen) {
        menu.querySelector('[role="menuitem"]:not([hidden])')?.focus({ preventScroll: true });
        void refreshHiddenAuthors();
      }
      return;
    }

    const hasHashtags = Boolean(item.querySelector('[data-post-hashtags], .post-card__hashtags, .hashtag'))
      || /#[\p{L}\p{N}_-]{2,}/u.test(item.querySelector('[data-post-content], .post-card__content')?.textContent || '');
    if (!hasHashtags) return;

    event.preventDefault();
    event.stopImmediatePropagation();
    void (async () => {
      try {
        if (!getOwnerInfo(item, 'post').owns) {
          const api = window.ImpactaApi;
          if (!api?.me) throw new Error('Não foi possível confirmar a sessão.');
          const session = await api.me({ timeoutMs: 8000, cache: 'no-store' });
          if (!session?.user?.id) throw new Error('A sessão expirou. Inicia sessão novamente.');
          const appData = window.IMPACTA_DATA || (window.IMPACTA_DATA = {});
          const currentUser = appData.currentUser || (appData.currentUser = {});
          Object.assign(currentUser, session.user);
        }

        if (openManagementMenu(item, button)) return;
        showManagementIssue(item, 'Não foi possível confirmar que esta publicação pertence à tua conta. Atualiza a página e tenta novamente.');
      } catch (error) {
        showManagementIssue(item, `Não foi possível abrir as opções da publicação: ${error?.message || 'erro desconhecido'}`);
      }
    })();
  }, true);

  document.addEventListener('click', (event) => {
    if (!event.target.closest('.content-manage-actions-anchor')) $$('.content-manage-menu').forEach((menu) => {
      menu.hidden = true; menu.previousElementSibling?.setAttribute('aria-expanded', 'false');
    });
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') $$('.content-manage-menu').forEach((menu) => {
      menu.hidden = true; menu.previousElementSibling?.setAttribute('aria-expanded', 'false');
    });
  });
  scan();
  new MutationObserver(scan).observe(document.documentElement, { childList: true, subtree: true });
})();
