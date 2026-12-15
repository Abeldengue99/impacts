/* Pesquisa de utilizadores e navegação pelo teclado nas menções dos comentários. */
(function () {
  'use strict';

  let searchTimer = 0;
  let requestSequence = 0;
  let selectedIndex = 0;
  let activeContext = null;

  function escapeHtml(value) {
    const node = document.createElement('span');
    node.textContent = String(value ?? '');
    return node.innerHTML;
  }

  function getElements(input) {
    const container = input.closest('.comment-compose__main');
    if (!container) return null;
    let panel = container.querySelector('.comment-mention-suggestions');
    if (!panel) {
      panel = document.createElement('div');
      panel.className = 'comment-mention-suggestions';
      panel.id = 'comment-mention-suggestions';
      panel.setAttribute('role', 'listbox');
      panel.setAttribute('aria-label', 'Sugestões de pessoas');
      panel.hidden = true;
      container.appendChild(panel);
      input.setAttribute('aria-autocomplete', 'list');
      input.setAttribute('aria-controls', panel.id);
    }
    return { container, panel };
  }

  function hide(panel) {
    if (panel) {
      panel.hidden = true;
      panel.replaceChildren();
    }
    activeContext = null;
    requestSequence += 1;
    window.clearTimeout(searchTimer);
  }

  function mentionContext(input) {
    const cursor = input.selectionStart ?? input.value.length;
    const beforeCursor = input.value.slice(0, cursor);
    const match = beforeCursor.match(/(?:^|[\s([{])@([a-zA-Z0-9._]{1,30})$/);
    if (!match || match[1].length < 2) return null;
    return { start: cursor - match[1].length - 1, end: cursor, query: match[1] };
  }

  function render(panel, users, query, errorMessage = '') {
    if (!users.length) {
      panel.innerHTML = `<div class="comment-mention-suggestions__empty">${escapeHtml(errorMessage || 'Nenhuma pessoa encontrada nesta publicação.')}</div>`;
      panel.hidden = false;
      return;
    }

    selectedIndex = 0;
    panel.innerHTML = users.map((user, index) => {
      const handle = String(user.author || '').replace(/^@/, '');
      const name = String(user.title || handle);
      const avatar = user.avatarUrl
        ? `<img src="${escapeHtml(user.avatarUrl)}" alt="" loading="lazy">`
        : `<span>${escapeHtml(user.initials || name.slice(0, 2).toUpperCase())}</span>`;
      return `<button type="button" class="comment-mention-suggestions__item${index === 0 ? ' is-active' : ''}" role="option" aria-selected="${index === 0}" data-comment-mention-handle="${escapeHtml(handle)}" data-comment-mention-index="${index}">
        <span class="comment-mention-suggestions__avatar">${avatar}</span>
        <span class="comment-mention-suggestions__identity"><strong>${escapeHtml(name)}</strong><small>@${escapeHtml(handle)}</small></span>
      </button>`;
    }).join('');
    panel.hidden = false;
    panel.dataset.query = query;
  }

  function normalizeSuggestion(user) {
    const rawHandle = user?.author || user?.handle || '';
    const handle = String(rawHandle).replace(/^@/, '').trim();
    const name = String(user?.title || user?.userName || user?.display_name || handle).trim();
    if (!handle || !name) return null;
    return {
      id: user.id || user.userId || null,
      title: name,
      author: `@${handle}`,
      initials: user.initials || name.slice(0, 2).toUpperCase(),
      verified: Boolean(user.verified),
      avatarUrl: user.avatarUrl || null
    };
  }

  function matchesQuery(user, query) {
    const prefix = String(query || '').toLocaleLowerCase('pt-AO');
    const handle = String(user?.author || '').replace(/^@/, '').toLocaleLowerCase('pt-AO');
    const name = String(user?.title || '').toLocaleLowerCase('pt-AO');
    return handle.startsWith(prefix) || name.startsWith(prefix);
  }

  async function fallbackSuggestions(postId, query) {
    const api = window.ImpactaApi;
    const tasks = [];
    if (typeof api?.search === 'function') tasks.push({ source: 'search', promise: api.search(query) });
    if (typeof api?.comments === 'function') tasks.push({ source: 'comments', promise: api.comments(postId) });
    const settled = await Promise.allSettled(tasks.map((task) => task.promise));
    const users = [];
    let succeeded = false;

    settled.forEach((result, index) => {
      if (result.status !== 'fulfilled') return;
      succeeded = true;
      const payload = result.value || {};
      if (tasks[index].source === 'search') {
        (payload.results || []).filter((item) => item.type === 'user').forEach((item) => users.push(item));
      } else {
        (payload.comments || []).forEach((item) => users.push({
          id: item.userId,
          title: item.userName,
          author: item.handle,
          initials: item.initials,
          verified: item.verified,
          avatarUrl: item.avatarUrl
        }));
      }
    });

    const unique = new Map();
    users.map(normalizeSuggestion).filter(Boolean).filter((user) => matchesQuery(user, query)).forEach((user) => {
      const key = String(user.id || user.author).toLowerCase();
      if (!unique.has(key)) unique.set(key, user);
    });
    return { users: [...unique.values()].slice(0, 7), succeeded };
  }

  function choose(input, panel, button) {
    const handle = button?.dataset.commentMentionHandle;
    if (!handle || !activeContext) return;
    input.setRangeText(`@${handle} `, activeContext.start, activeContext.end, 'end');
    hide(panel);
    input.focus();
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  async function update(input) {
    const elements = getElements(input);
    if (!elements) return;
    const { panel } = elements;
    const context = mentionContext(input);
    if (!context || !window.ImpactaApi?.request) {
      hide(panel);
      return;
    }

    activeContext = context;
    window.clearTimeout(searchTimer);
    const sequence = ++requestSequence;
    searchTimer = window.setTimeout(async () => {
      try {
        const postId = window.CommentModal?._currentPostId;
        if (!postId || !window.ImpactaApi?.request) {
          if (sequence === requestSequence) hide(panel);
          return;
        }
        const params = new URLSearchParams({ q: context.query });
        let contextualUsers = [];
        let contextualFailed = false;
        try {
          const response = await window.ImpactaApi.request(
            `/posts/${encodeURIComponent(postId)}/comment-mentions?${params.toString()}`,
            { cache: 'no-store', timeoutMs: 6000 }
          );
          contextualUsers = (response?.users || []).map(normalizeSuggestion).filter(Boolean);
        } catch (_) {
          contextualFailed = true;
        }
        if (sequence !== requestSequence || !input.isConnected) return;

        let users = contextualUsers.filter((user) => matchesQuery(user, context.query));
        let fallbackSucceeded = false;
        if (!users.length) {
          const fallback = await fallbackSuggestions(postId, context.query);
          fallbackSucceeded = fallback.succeeded;
          const unique = new Map();
          [...contextualUsers, ...fallback.users].filter((user) => matchesQuery(user, context.query)).forEach((user) => {
            const key = String(user.id || user.author).toLowerCase();
            if (!unique.has(key)) unique.set(key, user);
          });
          users = [...unique.values()].slice(0, 7);
        }
        if (sequence !== requestSequence || !input.isConnected) return;
        users = users.map((user) => ({ ...user, avatarUrl: window.ImpactaApi.mediaUrl(user.avatarUrl) }));
        render(panel, users, context.query,
          contextualFailed && !fallbackSucceeded ? 'Não foi possível carregar as sugestões. Tenta novamente.' : '');
      } catch (_) {
        if (sequence === requestSequence) render(panel, [], context.query, 'Não foi possível carregar as sugestões. Tenta novamente.');
      }
    }, 180);
  }

  function moveSelection(panel, direction) {
    const items = [...panel.querySelectorAll('[data-comment-mention-index]')];
    if (!items.length) return false;
    selectedIndex = (selectedIndex + direction + items.length) % items.length;
    items.forEach((item, index) => {
      const active = index === selectedIndex;
      item.classList.toggle('is-active', active);
      item.setAttribute('aria-selected', String(active));
    });
    items[selectedIndex].scrollIntoView({ block: 'nearest' });
    return true;
  }

  document.addEventListener('input', (event) => {
    if (event.target instanceof HTMLTextAreaElement && event.target.id === 'comment-input') {
      void update(event.target);
    }
  });

  document.addEventListener('click', (event) => {
    const input = document.getElementById('comment-input');
    const panel = input && getElements(input)?.panel;
    const option = event.target.closest('[data-comment-mention-handle]');
    if (option && input && panel?.contains(option)) {
      choose(input, panel, option);
      return;
    }
    if (event.target.closest('#comment-send, #comment-close') || event.target.id === 'comment-modal-overlay') {
      hide(panel);
      return;
    }
    if (panel && !panel.contains(event.target) && event.target !== input) hide(panel);
  });

  document.addEventListener('keydown', (event) => {
    const input = event.target;
    if (!(input instanceof HTMLTextAreaElement) || input.id !== 'comment-input') return;
    const panel = getElements(input)?.panel;
    if (!panel || panel.hidden) return;

    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      moveSelection(panel, event.key === 'ArrowDown' ? 1 : -1);
    } else if (event.key === 'Enter') {
      const option = panel.querySelector(`[data-comment-mention-index="${selectedIndex}"]`)
        || panel.querySelector('[data-comment-mention-handle]');
      if (option) {
        event.preventDefault();
        event.stopImmediatePropagation();
        choose(input, panel, option);
      }
    } else if (event.key === 'Escape') {
      event.preventDefault();
      hide(panel);
    }
  }, true);

  document.addEventListener('keyup', (event) => {
    const input = event.target;
    if (input instanceof HTMLTextAreaElement && input.id === 'comment-input'
      && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
      void update(input);
    }
  });

  document.addEventListener('click', (event) => {
    if (event.target.id === 'comment-input') void update(event.target);
  });
})();
