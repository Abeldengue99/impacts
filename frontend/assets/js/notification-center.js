/* Mantém o contador de notificações e o estado de leitura sincronizados com a API. */
(function () {
  'use strict';

  const bellSelector = '[data-nav="notifications"], [data-action="notifications"], [aria-label*="notifica" i], [title*="notifica" i]';
  const panelSelector = '[data-notifications-panel], [data-notifications-list], #notifications-panel, #notifications-list, .notifications-panel, .notifications-list';
  let rows = [];
  let pending = false;

  function unreadRows() {
    const bootstrapRows = window.IMPACTA_DATA?.inbox?.notifications;
    if (window.IMPACTA_DATA?.currentUser && Array.isArray(bootstrapRows)) rows = bootstrapRows;
    const unique = new Map();
    rows.filter(Boolean).forEach((item, index) => {
      const id = item.id ?? `notification-${index}`;
      if (!unique.has(id)) unique.set(id, item);
    });
    return [...unique.values()].filter((item) => {
      if (Object.prototype.hasOwnProperty.call(item, 'unread')) return Boolean(item.unread);
      return !item.read_at;
    });
  }

  function unreadCount() {
    const exactCount = window.IMPACTA_DATA?.inbox?.unreadCounts?.notifications;
    return Number.isFinite(exactCount) ? Math.max(0, Math.trunc(exactCount)) : unreadRows().length;
  }

  function syncBell() {
    const unread = unreadCount();
    document.querySelectorAll(bellSelector).forEach((bell) => {
      if (!bell.matches('button,a,[role="button"],[data-nav]')) return;
      bell.classList.add('notification-bell-target');
      let badge = bell.querySelector('[data-notification-count]');
      if (!badge && unread) {
        badge = document.createElement('span');
        badge.dataset.notificationCount = '';
        badge.className = 'notification-count-badge';
        badge.setAttribute('aria-hidden', 'true');
        badge.textContent = unread > 99 ? '99+' : String(unread);
        bell.appendChild(badge);
      }
      if (badge) {
        const countText = unread > 99 ? '99+' : String(unread);
        if (badge.textContent !== countText) badge.textContent = countText;
        const shouldHide = unread === 0;
        if (badge.hidden !== shouldHide) badge.hidden = shouldHide;
      }
      const label = bell.dataset.notificationBaseLabel || bell.getAttribute('aria-label') || 'Notificações';
      bell.dataset.notificationBaseLabel = label.replace(/\s*[,(]\s*\d+\s*(?:não lidas?)?\)?$/i, '');
      bell.setAttribute('aria-label', unread ? `${bell.dataset.notificationBaseLabel}, ${unread} não lidas` : bell.dataset.notificationBaseLabel);
    });
  }

  function addMarkAllControl() {
    const panel = document.querySelector(panelSelector);
    if (!panel || !unreadCount() || panel.querySelector('[data-mark-all-notifications]')) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.markAllNotifications = '';
    button.className = 'notification-mark-all';
    button.textContent = 'Marcar todas como lidas';
    panel.prepend(button);
  }

  async function refresh() {
    if (pending || !window.ImpactaApi?.getNotifications || !window.IMPACTA_DATA?.currentUser) return;
    pending = true;
    try {
      const response = await window.ImpactaApi.getNotifications();
      rows = Array.isArray(response) ? response : (response?.notifications || response?.items || []);
      if (window.IMPACTA_DATA?.inbox) {
        window.IMPACTA_DATA.inbox.notifications = rows;
        window.IMPACTA_DATA.inbox.mentions = rows.filter((item) => item.type === 'mention');
      }
      window.ImpactaApp?.updateUnreadBadges?.();
      syncBell();
      addMarkAllControl();
      document.dispatchEvent(new CustomEvent('impacta:notifications-updated', { detail: { unread: unreadCount() } }));
    } catch (_) {
      // Mantém o restante da aplicação utilizável durante uma falha de rede.
    } finally {
      pending = false;
    }
  }

  document.addEventListener('click', async (event) => {
    if (event.target.closest('[data-mark-all-notifications]')) {
      const button = event.target.closest('[data-mark-all-notifications]');
      button.disabled = true;
      try {
        await window.ImpactaApi.markAllNotificationsRead();
        rows = rows.map((row) => ({ ...row, unread: false, read_at: row.read_at || new Date().toISOString() }));
        if (window.IMPACTA_DATA?.inbox?.unreadCounts) {
          window.IMPACTA_DATA.inbox.unreadCounts.notifications = 0;
          window.IMPACTA_DATA.inbox.unreadCounts.mentions = 0;
        }
        syncBell();
        button.remove();
        if (window.IMPACTA_DATA?.inbox) {
          window.IMPACTA_DATA.inbox.notifications = rows;
          window.IMPACTA_DATA.inbox.mentions = rows.filter((item) => item.type === 'mention');
        }
        window.ImpactaApp?.updateUnreadBadges?.();
      } catch (error) {
        button.disabled = false;
        window.Toast?.error(error.message || 'Não foi possível actualizar as notificações.');
      }
      return;
    }
    const item = event.target.closest('[data-notification-id]');
    // A caixa de entrada tem o seu próprio handler de leitura e sincronização.
    if (!item || item.closest('#inbox-content')) return;
    const id = item.dataset.notificationId;
    const row = rows.find((notification) => String(notification.id) === String(id));
    if (!id || !row || row.read_at) return;
    try {
      await window.ImpactaApi.markNotificationRead(id);
      if (row.unread && window.IMPACTA_DATA?.inbox?.unreadCounts) {
        const counts = window.IMPACTA_DATA.inbox.unreadCounts;
        counts.notifications = Math.max(0, Number(counts.notifications || 0) - 1);
        if (row.type === 'mention') counts.mentions = Math.max(0, Number(counts.mentions || 0) - 1);
      }
      row.read_at = new Date().toISOString();
      row.unread = false;
      if (window.IMPACTA_DATA?.inbox) {
        window.IMPACTA_DATA.inbox.notifications = rows;
        window.IMPACTA_DATA.inbox.mentions = rows.filter((notification) => notification.type === 'mention');
      }
      item.classList.remove('is-unread');
      item.setAttribute('aria-label', (item.getAttribute('aria-label') || '').replace(/,?\s*não lida$/i, ''));
      syncBell();
      window.ImpactaApp?.updateUnreadBadges?.();
      if (!unreadRows().length) document.querySelector('[data-mark-all-notifications]')?.remove();
    } catch (_) {
      // A próxima actualização volta a sincronizar o estado de leitura.
    }
  });

  document.addEventListener('visibilitychange', () => { if (!document.hidden) void refresh(); });
  window.addEventListener('focus', () => { void refresh(); });
  document.addEventListener('impacta:notification', () => { void refresh(); });
  new MutationObserver(() => { syncBell(); addMarkAllControl(); }).observe(document.documentElement, { childList: true, subtree: true });
  window.setInterval(refresh, 30000);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', refresh, { once: true });
  else void refresh();
})();
