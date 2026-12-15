(function () {
  'use strict';

  const visible = (node) => {
    const rect = node.getBoundingClientRect();
    const style = getComputedStyle(node);
    return rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden';
  };

  function findModal(video) {
    let node = video.parentElement;
    while (node && node !== document.body) {
      const isModal = node.matches('[role="dialog"], [data-reel-modal], .modal, [class*="modal"], [class*="viewer"]');
      if (isModal && node.querySelector('aside, [class*="detail"], [class*="info"]')) return node;
      node = node.parentElement;
    }
    return video.closest('[role="dialog"], [data-reel-modal], .modal, [class*="modal"], [class*="viewer"]');
  }

  function findPostId(modal, video) {
    const nodes = [video, modal, ...modal.querySelectorAll('[data-post-id], [data-reel-id], [data-id]')];
    let ancestor = video.parentElement;
    while (ancestor && ancestor !== document.body) {
      nodes.push(ancestor);
      if (ancestor === modal) break;
      ancestor = ancestor.parentElement;
    }
    for (const node of nodes) {
      const id = node.dataset?.postId || node.dataset?.reelId || node.dataset?.id;
      if (id && /^[0-9a-f-]{20,}$/i.test(id)) return id;
    }
    return '';
  }

  function findInfoPane(modal) {
    return modal.querySelector('aside, [class*="detail"], [class*="info"]')
      || [...modal.children].find((child) => !child.contains(modal.querySelector('video')))
      || null;
  }

  async function loadComments(postId) {
    const api = window.ImpactaApi;
    if (!api || !postId) return null;
    try {
      let result;
      if (typeof api.comments === 'function') result = await api.comments(postId);
      else if (typeof api.getComments === 'function') result = await api.getComments(postId);
      else if (typeof api.listComments === 'function') result = await api.listComments(postId);
      else if (typeof api.getPostComments === 'function') result = await api.getPostComments(postId);
      else if (typeof api.fetchComments === 'function') result = await api.fetchComments(postId);
      else if (typeof api.request === 'function') result = await api.request(`/posts/${encodeURIComponent(postId)}/comments`);
      else return null;
      const rows = Array.isArray(result) ? result : result?.comments || result?.items || result?.data?.comments || result?.data || [];
      return Array.isArray(rows) ? rows.slice(-5).reverse() : null;
    } catch (_) {
      return null;
    }
  }

  function commentText(comment) {
    return String(comment?.content ?? comment?.text ?? comment?.body ?? '').trim();
  }

  async function enhance(video) {
    if (!visible(video)) return;
    const modal = findModal(video);
    if (!modal) return;
    video.style.setProperty('object-fit', 'contain', 'important');
    video.style.setProperty('object-position', 'center center', 'important');
    if (modal.querySelector('[data-reel-comments], .impacta-reel-modal-comments')) return;
    if (window.matchMedia('(max-width: 800px)').matches || modal.dataset.impactaCommentsLoaded === '1') return;

    const pane = findInfoPane(modal);
    if (!pane) return;
    const postId = findPostId(modal, video);
    if (!postId) return;
    modal.dataset.impactaCommentsLoaded = '1';
    pane.querySelectorAll('p').forEach((paragraph) => {
      if (paragraph.textContent.trim() === 'Vídeo partilhado com a comunidade Impactaao.') paragraph.hidden = true;
    });
    const comments = await loadComments(postId);
    if (!modal.isConnected) return;

    const section = document.createElement('section');
    section.className = 'impacta-reel-modal-comments';
    const heading = document.createElement('h3');
    heading.textContent = `Comentários${comments?.length ? ` (${comments.length})` : ''}`;
    section.append(heading);

    if (comments === null) {
      const unavailable = document.createElement('p');
      unavailable.textContent = 'Não foi possível carregar os comentários agora.';
      unavailable.style.cssText = 'margin:0;color:#88849e;font-size:.9rem;';
      section.append(unavailable);
    } else if (!comments.length) {
      const empty = document.createElement('p');
      empty.textContent = 'Ainda não há comentários nesta publicação.';
      empty.style.cssText = 'margin:0;color:#88849e;font-size:.9rem;';
      section.append(empty);
    } else {
      comments.forEach((comment) => {
        const row = document.createElement('article');
        row.className = 'impacta-reel-comment';
        const rawAvatarUrl = comment.author?.avatarUrl || comment.author?.avatar_url || comment.avatarUrl || comment.avatar_url || comment.author_avatar_url;
        const avatarUrl = rawAvatarUrl && typeof window.ImpactaApi?.mediaUrl === 'function'
          ? window.ImpactaApi.mediaUrl(rawAvatarUrl) : rawAvatarUrl;
        const displayName = comment.author?.name || comment.user?.name || comment.userName || comment.authorName || comment.author_name || 'Utilizador';
        const initialsText = String(comment.initials || displayName).trim().split(/\s+/).slice(0, 2).map((part) => part[0] || '').join('').toUpperCase() || 'U';
        if (avatarUrl) {
          const avatar = document.createElement('img');
          avatar.src = avatarUrl;
          avatar.alt = `Foto de ${displayName}`;
          avatar.loading = 'lazy';
          avatar.onerror = () => {
            const fallback = document.createElement('span');
            fallback.className = 'impacta-reel-comment-avatar';
            fallback.textContent = initialsText;
            fallback.setAttribute('aria-label', `Foto indisponível: ${displayName}`);
            avatar.replaceWith(fallback);
          };
          row.append(avatar);
        } else {
          const avatar = document.createElement('span');
          avatar.className = 'impacta-reel-comment-avatar';
          avatar.textContent = initialsText;
          avatar.setAttribute('aria-label', `Foto não definida: ${displayName}`);
          row.append(avatar);
        }
        const body = document.createElement('div');
        const name = document.createElement('strong');
        name.textContent = displayName;
        const text = document.createElement('span');
        text.textContent = commentText(comment);
        body.append(name, text);
        row.append(body);
        section.append(row);
      });
    }

    const notes = pane.querySelector('.reel-player-notes-label');
    const nextOrPrevious = [...pane.querySelectorAll('button')].find((button) => /anterior|seguinte|previous|next/i.test(button.textContent));
    const footer = pane.querySelector('[class*="navigation"], [class*="footer"]') || nextOrPrevious?.parentElement;
    if (notes) pane.insertBefore(section, notes);
    else if (footer) pane.insertBefore(section, footer);
    else pane.append(section);
  }

  const scan = (root = document) => root.querySelectorAll('video').forEach((video) => { void enhance(video); });
  new MutationObserver(() => scan()).observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener('loadedmetadata', (event) => {
    if (event.target instanceof HTMLVideoElement) void enhance(event.target);
  }, true);
  scan();
})();
