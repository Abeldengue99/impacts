/* Abertura fiável das notificações e posicionamento do contador no telemóvel. */
(() => {
  'use strict';

  const mobile = window.matchMedia('(max-width: 760px)');
  const bellSelector = [
    '.notification-bell-target', '[data-notification-toggle]', '[data-notifications-toggle]',
    '[data-action*="notification" i]', '#notification-bell', '#notifications-bell',
    'button[aria-label*="notifica" i]', '[role="button"][aria-label*="notifica" i]',
    'button[title*="notifica" i]', '[role="button"][title*="notifica" i]'
  ].join(',');
  const panelSelector = [
    '[data-notification-panel]', '#notification-panel', '#notifications-panel',
    '#notification-dropdown', '#notifications-dropdown', '#notification-center-panel',
    '.notification-center-panel', '.notification-dropdown', '.notifications-dropdown',
    '.notification-panel', '.notifications-panel'
  ].join(',');
  let fallbackPanel;
  let fallbackItems = [];
  let loading = false;

  function findBell() {
    const candidates = [...document.querySelectorAll(bellSelector)]
      .filter((element) => element.getBoundingClientRect().width > 0 && getComputedStyle(element).visibility !== 'hidden');
    return candidates.find((element) => element.matches('button,[role="button"]')) || candidates[0] || null;
  }

  function attachBadge() {
    const badge = document.querySelector('.notification-count-badge');
    const bell = findBell();
    if (!badge) return;
    if (mobile.matches && bell) {
      if (badge.parentElement !== bell) bell.appendChild(badge);
      badge.classList.remove('impacta-notification-badge--orphan');
      badge.style.setProperty('position', 'absolute', 'important');
      badge.style.setProperty('top', '-4px', 'important');
      badge.style.setProperty('right', '-4px', 'important');
      badge.style.setProperty('z-index', '8', 'important');
      bell.style.setProperty('position', 'relative', 'important');
      bell.style.setProperty('overflow', 'visible', 'important');
    } else if (!bell || !bell.contains(badge)) {
      badge.classList.add('impacta-notification-badge--orphan');
    }
  }

  function findPanel() {
    return document.querySelector(panelSelector) || fallbackPanel || null;
  }

  function panelIsOpen(panel) {
    if (!panel || panel.hidden || panel.getAttribute('aria-hidden') === 'true') return false;
    const style = getComputedStyle(panel);
    const rect = panel.getBoundingClientRect();
    return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0' && rect.width > 0 && rect.height > 0;
  }

  function positionPanel(panel, bell) {
    const rect = bell?.getBoundingClientRect();
    const width = Math.min(360, window.innerWidth - 24);
    const maxRight = Math.max(12, window.innerWidth - width - 12);
    const right = rect ? Math.min(maxRight, Math.max(12, window.innerWidth - rect.right)) : 12;
    const desiredTop = rect ? rect.bottom + 8 : 72;
    const top = Math.min(desiredTop, Math.max(12, window.innerHeight - 180));
    panel.style.setProperty('position', 'fixed', 'important');
    panel.style.setProperty('z-index', '2147483005', 'important');
    panel.style.setProperty('top', `${top}px`, 'important');
    panel.style.setProperty('right', `${right}px`, 'important');
    panel.style.setProperty('left', 'auto', 'important');
    panel.style.setProperty('width', `${width}px`, 'important');
    panel.style.setProperty('max-width', 'calc(100vw - 24px)', 'important');
    panel.style.setProperty('max-height', 'min(72dvh, 560px)', 'important');
    panel.style.setProperty('overflow-y', 'auto', 'important');
    panel.style.setProperty('background', '#fff', 'important');
    panel.style.setProperty('opacity', '1', 'important');
    panel.style.setProperty('filter', 'none', 'important');
    panel.style.setProperty('pointer-events', 'auto', 'important');
  }

  function setOpen(panel, open, bell = findBell()) {
    if (!panel) return;
    if (open && panel.parentElement !== document.body && panel === fallbackPanel) document.body.appendChild(panel);
    if (open) {
      panel.hidden = false;
      panel.removeAttribute('aria-hidden');
      panel.classList.add('open', 'is-open', 'show');
      panel.style.setProperty('display', 'block', 'important');
      positionPanel(panel, bell);
      bell?.setAttribute('aria-expanded', 'true');
    } else {
      panel.hidden = true;
      panel.setAttribute('aria-hidden', 'true');
      panel.classList.remove('open', 'is-open', 'show');
      panel.style.removeProperty('display');
      bell?.setAttribute('aria-expanded', 'false');
    }
  }

  function ensureFallbackPanel() {
    if (fallbackPanel) return fallbackPanel;
    fallbackPanel = document.createElement('section');
    fallbackPanel.className = 'impacta-notification-fallback';
    fallbackPanel.setAttribute('role', 'dialog');
    fallbackPanel.setAttribute('aria-label', 'Notificações');
    fallbackPanel.setAttribute('aria-hidden', 'true');
    fallbackPanel.hidden = true;
    fallbackPanel.innerHTML = `
      <header class="impacta-notification-fallback__header">
        <strong>Notificações</strong>
        <button type="button" aria-label="Fechar notificações">×</button>
      </header>
      <div class="impacta-notification-fallback__content" aria-live="polite">A carregar notificações…</div>`;
    fallbackPanel.querySelector('header button').addEventListener('click', () => setOpen(fallbackPanel, false));
    document.body.appendChild(fallbackPanel);
    return fallbackPanel;
  }

  function extractItems(payload) {
    if (Array.isArray(payload)) return payload;
    for (const key of ['notifications', 'items', 'results', 'data']) {
      const value = payload?.[key];
      if (Array.isArray(value)) return value;
      if (value && typeof value === 'object') {
        const nested = extractItems(value);
        if (nested.length) return nested;
      }
    }
    return [];
  }

  function textValue(value, fallback = '') {
    return typeof value === 'string' || typeof value === 'number' ? String(value) : fallback;
  }

  function notificationFields(item) {
    const nestedSources = [item?.data, item?.metadata, item?.payload, item?.details]
      .filter((value) => value && typeof value === 'object');
    const read = (...keys) => {
      for (const source of [item || {}, ...nestedSources]) {
        for (const key of keys) {
          const value = source[key];
          if (typeof value === 'string' && value.trim()) return value.trim();
        }
      }
      return '';
    };
    const type = read('type', 'event', 'kind').toLocaleLowerCase().replace(/[.\s-]+/g, '_');
    const actorFromPayload = read('actor_name', 'actor', 'sender_name', 'user_name', 'actorName', 'senderName')
      || textValue(nestedSources.map((source) => source.actor?.name || source.sender?.name || source.user?.name).find(Boolean));
    const actor = ['verification_update', 'system', 'achievement', 'report_update'].includes(type)
      ? 'Equipa Impactaao' : actorFromPayload;
    const actorAvatarValue = read('actorAvatarUrl', 'actor_avatar_url', 'avatarUrl', 'avatar_url')
      || textValue(nestedSources.map((source) => source.actor?.avatarUrl || source.actor?.avatar_url || source.user?.avatarUrl).find(Boolean));
    const status = read('verification_status', 'review_status', 'status', 'decision').toLocaleLowerCase();
    const reviewDetail = read('admin_message', 'review_note', 'verification_note', 'reason', 'note');
    const specificTitle = read('title', 'subject', 'heading');
    const specificMessage = read('message', 'body', 'content', 'description', 'text', 'details_text', 'summary', 'comment');
    let verificationMessage = 'Há uma actualização sobre a tua candidatura ao selo. Abre Perfil → Selo para consultar os detalhes.';
    if (/approved|verified|accepted|aprovad[oa]/.test(status)) {
      verificationMessage = 'A tua candidatura ao selo foi aprovada.';
    } else if (/rejected|denied|declined|rejeitad[oa]|recusad[oa]/.test(status)) {
      verificationMessage = 'A tua candidatura ao selo não foi aprovada. Consulta os detalhes no teu perfil.';
    } else if (/pending|review|analise|an[aá]lise/.test(status)) {
      verificationMessage = 'A tua candidatura ao selo continua em análise.';
    }
    if (reviewDetail) verificationMessage += ` ${reviewDetail}`;
    const translations = [
      { match: /^follow$/, title: 'Novo seguidor', message: actor ? `${actor} começou a seguir o teu perfil.` : 'Alguém começou a seguir o teu perfil.' },
      { match: /^like$/, title: item?.entity_type === 'comment' ? 'Novo gosto num comentário' : 'Novo gosto', message: item?.entity_type === 'comment'
        ? (actor ? `${actor} gostou de um comentário teu.` : 'Alguém gostou de um comentário teu.')
        : (actor ? `${actor} gostou de uma publicação tua.` : 'Alguém gostou de uma publicação tua.') },
      { match: /^comment$/, title: 'Novo comentário', message: item?.payload?.isReply ? (actor ? `${actor} respondeu ao teu comentário.` : 'Recebeste uma resposta ao teu comentário.') : (actor ? `${actor} comentou numa publicação tua.` : 'Recebeste um comentário numa publicação tua.') },
      { match: /^mention$/, title: 'Nova menção', message: actor ? `${actor} mencionou-te num comentário.` : 'Alguém mencionou-te num comentário.' },
      { match: /verification_update|verification|badge_review|verified/, title: 'Actualização do selo', message: verificationMessage },
      { match: /community_join_approved|join_approved|membership_approved/, title: 'Adesão aprovada', message: 'O teu pedido para aderir à comunidade foi aprovado. Já podes abrir o chat do grupo.' },
      { match: /community_join_request|join_request|membership_request/, title: 'Novo pedido de adesão', message: actor ? `${actor} pediu para aderir à tua comunidade.` : 'Há um novo pedido para aderir à tua comunidade.' },
      { match: /community_invite|community_invitation/, title: 'Convite para uma comunidade', message: 'Recebeste um convite para participar numa comunidade da Impactaao.' },
      { match: /new_follower|follow_received|followed_you|follow$/, title: 'Novo seguidor', message: actor ? `${actor} começou a seguir o teu perfil.` : 'Alguém começou a seguir o teu perfil.' },
      { match: /post_like|post_liked|new_like|like_received/, title: 'Gostaram da tua publicação', message: actor ? `${actor} gostou de uma das tuas publicações.` : 'Alguém gostou de uma das tuas publicações.' },
      { match: /post_comment|new_comment|comment_received/, title: 'Novo comentário', message: specificMessage || (actor ? `${actor} comentou uma das tuas publicações.` : 'Recebeste um comentário numa das tuas publicações.') },
      { match: /new_message|message_received/, title: 'Nova mensagem', message: actor ? `Recebeste uma mensagem de ${actor}.` : 'Recebeste uma nova mensagem.' },
      { match: /mention|mentioned/, title: 'Foste mencionado', message: actor ? `${actor} mencionou-te numa publicação.` : 'Alguém mencionou-te numa publicação.' },
      { match: /post_reply|reply_received/, title: 'Nova resposta', message: actor ? `${actor} respondeu à tua publicação ou comentário.` : 'Recebeste uma nova resposta.' }
    ];
    const translation = translations.find((entry) => entry.match.test(type));
    const titleIsMachineCode = specificTitle && /^[a-z0-9]+(?:[_-][a-z0-9]+)+$/i.test(specificTitle);
    const genericMessage = !specificMessage || /^[a-z0-9]+(?:[_-][a-z0-9]+)+$/i.test(specificMessage)
      || /tens uma actualiza[cç][aã]o na impacta|you have an update|verification status was updated/i.test(specificMessage);
    return {
      title: specificTitle && !titleIsMachineCode ? specificTitle : (translation?.title || 'Notificação da Impactaao'),
      message: genericMessage ? (translation?.message || 'Tens uma actualização na Impactaao.') : specificMessage,
      actor,
      actorAvatarUrl: window.ImpactaApi?.mediaUrl?.(actorAvatarValue) || actorAvatarValue,
      date: read('createdAt', 'created_at', 'date', 'timestamp')
    };
  }

  function formatNotificationDate(value) {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return new Intl.DateTimeFormat(window.I18n?.currentLang || 'pt-AO', { dateStyle: 'short', timeStyle: 'short' }).format(date);
  }

  function renderItems(panel, items) {
    const content = panel.querySelector('.impacta-notification-fallback__content');
    content.replaceChildren();
    if (!items.length) {
      content.textContent = 'Não há notificações para mostrar.';
      return;
    }
    items.forEach((item) => {
      const fields = notificationFields(item);
      const unread = Boolean(item.unread ?? !item.read_at);
      const card = document.createElement(item.url ? 'a' : 'article');
      card.className = `impacta-notification-item${unread ? ' is-unread' : ''}`;
      if (item.id) card.dataset.fallbackNotificationId = String(item.id);
      if (item.url) card.href = item.url;
      if (fields.actor) {
        const identity = document.createElement('span'); identity.className = 'impacta-notification-item__identity';
        const avatar = document.createElement(fields.actorAvatarUrl ? 'img' : 'span');
        avatar.className = 'impacta-notification-item__avatar';
        if (fields.actorAvatarUrl) {
          avatar.src = fields.actorAvatarUrl;
          avatar.alt = '';
          avatar.loading = 'lazy';
        } else {
          avatar.textContent = fields.actor.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || '?';
          avatar.setAttribute('aria-hidden', 'true');
        }
        const actorName = document.createElement('span'); actorName.className = 'impacta-notification-item__actor'; actorName.textContent = fields.actor;
        identity.append(avatar, actorName);
        card.append(identity);
      }
      const title = document.createElement('strong');
      title.textContent = fields.title;
      const message = document.createElement('span');
      message.textContent = fields.message;
      card.append(title, message);
      const date = formatNotificationDate(fields.date);
      if (date) {
        const time = document.createElement('small');
        time.textContent = date;
        card.appendChild(time);
      }
      if (unread && item.id && !item.url) {
        const readButton = document.createElement('button');
        readButton.type = 'button';
        readButton.dataset.fallbackMarkRead = String(item.id);
        readButton.textContent = 'Marcar como lida';
        card.appendChild(readButton);
      }
      content.appendChild(card);
    });
  }

  async function requestNotifications() {
    const api = window.ImpactaApi;
    for (const method of ['getNotifications', 'listNotifications', 'fetchNotifications']) {
      if (typeof api?.[method] !== 'function') continue;
      try {
        const result = await api[method]({ limit: 20 });
        return typeof result?.json === 'function' ? await result.json() : result;
      } catch (_) {}
    }
    if (typeof api?.get === 'function') {
      try {
        const result = await api.get('/notifications?limit=20');
        return typeof result?.json === 'function' ? await result.json() : result;
      } catch (_) {}
    }
    const appMount = window.location.pathname.split('/frontend/')[0].replace(/\/$/, '');
    const base = document.querySelector('meta[name="impacta-api-base"]')?.content || `${window.location.origin}${appMount}/api`;
    const response = await fetch(`${base.replace(/\/$/, '')}/notifications?limit=20`, {
      method: 'GET', credentials: 'include', headers: { Accept: 'application/json' }
    });
    if (!response.ok) throw new Error(`A API respondeu com o estado ${response.status}.`);
    return response.json();
  }

  async function loadFallbackNotifications(panel) {
    if (loading) return;
    loading = true;
    const content = panel.querySelector('.impacta-notification-fallback__content');
    content.textContent = 'A carregar notificações…';
    try {
      const payload = await requestNotifications();
      fallbackItems = extractItems(payload);
      renderItems(panel, fallbackItems);
    } catch (error) {
      content.replaceChildren();
      const message = document.createElement('p');
      message.textContent = error.message || 'Não foi possível carregar as notificações.';
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.textContent = 'Tentar novamente';
      retry.addEventListener('click', () => { loading = false; loadFallbackNotifications(panel); });
      content.append(message, retry);
    } finally {
      loading = false;
    }
  }

  function installStyle() {
    if (document.getElementById('impacta-notification-interaction-style')) return;
    const style = document.createElement('style');
    style.id = 'impacta-notification-interaction-style';
    style.textContent = `
      .impacta-notification-badge--orphan { display:none !important; }
      .impacta-notification-fallback { box-sizing:border-box; padding:0; border:1px solid #e7e3f5; border-radius:18px; color:#29244f; box-shadow:0 18px 50px rgba(30,24,75,.24); }
      .impacta-notification-fallback__header { position:sticky; top:0; z-index:1; display:flex; align-items:center; justify-content:space-between; gap:12px; padding:14px 16px; border-bottom:1px solid #eeeaf7; background:#fff; font:700 15px/1.3 Inter,Arial,sans-serif; }
      .impacta-notification-fallback__header button { width:34px; height:34px; border:0; border-radius:50%; color:#5b4bdb; background:#f2efff; font-size:22px; cursor:pointer; }
      .impacta-notification-fallback__content { display:grid; gap:8px; padding:12px; color:#77738d; font:13px/1.5 Inter,Arial,sans-serif; }
      .impacta-notification-fallback__content > p { margin:4px; }
      .impacta-notification-fallback__content > button { justify-self:start; padding:9px 13px; border:1px solid #dcd6ff; border-radius:10px; color:#5145c7; background:#f6f4ff; font:700 12px Inter,Arial,sans-serif; cursor:pointer; }
      .impacta-notification-item { display:grid; gap:4px; padding:11px 12px; border:1px solid #eeeaf7; border-radius:12px; color:inherit; background:#faf9ff; text-decoration:none; }
      .impacta-notification-item.is-unread { border-color:#dcd5ff; background:#f5f2ff; }
      .impacta-notification-item [data-fallback-mark-read] { justify-self:start; margin-top:4px; padding:6px 9px; border:1px solid #ded9ff; border-radius:9px; color:#5145cb; background:#fff; font:650 11px Inter,Arial,sans-serif; cursor:pointer; }
      .impacta-notification-item [data-fallback-mark-read]:disabled { opacity:.55; cursor:wait; }
      .impacta-notification-item__identity { display:flex; align-items:center; gap:8px; min-width:0; }
      .impacta-notification-item__avatar { display:grid; width:30px; height:30px; flex:0 0 30px; place-items:center; overflow:hidden; border-radius:50%; object-fit:cover; color:#fff; background:linear-gradient(135deg,#7561ee,#5141cd); font-size:10px; font-weight:800; }
      .impacta-notification-item__actor { overflow:hidden; color:#29244f; font-size:12px; font-weight:700; text-overflow:ellipsis; white-space:nowrap; }
      .impacta-notification-item strong { color:#29244f; font-size:13px; }
      .impacta-notification-item span,.impacta-notification-item small { color:#77738d; font-size:12px; }
      @media (max-width:760px) { .notification-bell-target { position:relative !important; overflow:visible !important; } }
    `;
    document.head.appendChild(style);
  }

  document.addEventListener('click', (event) => {
    const readButton = event.target.closest?.('[data-fallback-mark-read]');
    if (readButton) {
      event.preventDefault();
      event.stopPropagation();
      const id = readButton.dataset.fallbackMarkRead;
      const item = fallbackItems.find((notification) => String(notification.id) === String(id));
      if (!item || item.read_at || !item.unread) return;
      readButton.disabled = true;
      void window.ImpactaApi.markNotificationRead(id).then(() => {
        item.read_at = new Date().toISOString();
        item.unread = false;
        const inbox = window.IMPACTA_DATA?.inbox;
        if (inbox) {
          const current = inbox.notifications?.find((notification) => String(notification.id) === String(id));
          if (current) { current.read_at = item.read_at; current.unread = false; }
          inbox.mentions = (inbox.notifications || []).filter((notification) => notification.type === 'mention');
          if (inbox.unreadCounts) {
            inbox.unreadCounts.notifications = Math.max(0, Number(inbox.unreadCounts.notifications || 0) - 1);
            if (item.type === 'mention') inbox.unreadCounts.mentions = Math.max(0, Number(inbox.unreadCounts.mentions || 0) - 1);
          }
        }
        renderItems(fallbackPanel, fallbackItems);
        window.ImpactaApp?.updateUnreadBadges?.();
        attachBadge();
      }).catch((error) => {
        readButton.disabled = false;
        window.Toast?.error(error.message || 'Não foi possível marcar a notificação como lida.');
      });
      return;
    }
    const panel = findPanel();
    if (!panel || !panel.contains(event.target)) return;
    const control = event.target.closest?.('button, a, [role="button"]');
    if (!control) return;
    const label = [control.getAttribute('aria-label'), control.title, control.textContent, control.className]
      .filter(Boolean).join(' ').replace(/\s+/g, ' ').trim().toLocaleLowerCase();
    if (!/(?:fechar|close|dismiss|cancel|×|✕|✖)/i.test(label)) return;
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    setOpen(panel, false);
  }, true);

  document.addEventListener('click', (event) => {
    const bell = event.target.closest?.(bellSelector);
    if (!bell) return;
    event.preventDefault();
    const currentPanel = findPanel();
    const wasOpen = panelIsOpen(currentPanel);
    window.setTimeout(async () => {
      let panel = findPanel();
      if (wasOpen) {
        if (panel) setOpen(panel, false, bell);
        return;
      }
      if (panel && panel !== fallbackPanel) {
        setOpen(panel, true, bell);
        return;
      }
      panel = ensureFallbackPanel();
      setOpen(panel, true, bell);
      await loadFallbackNotifications(panel);
    }, 0);
  });

  document.addEventListener('click', (event) => {
    const panel = findPanel();
    if (!panelIsOpen(panel) || event.target.closest?.(panelSelector) || event.target.closest?.('.impacta-notification-fallback') || event.target.closest?.(bellSelector)) return;
    setOpen(panel, false);
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') setOpen(findPanel(), false);
  });
  window.addEventListener('resize', attachBadge, { passive: true });
  const start = () => {
    installStyle();
    attachBadge();
    new MutationObserver(attachBadge).observe(document.body, { childList: true, subtree: true });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
