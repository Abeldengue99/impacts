(function () {
  'use strict';

  const escapeHTML = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[character]);
  let announcements = [];
  let activeIndex = 0;
  let modal = null;
  let lastTrigger = null;
  let isLoading = false;
  let loadFailed = false;

  function ensureAnnouncementsDock() {
    if (!document.body) return;
    let dock = document.querySelector('.platform-announcements-dock');
    if (!dock) {
      dock = document.createElement('div');
      dock.className = 'platform-announcements-dock';
      dock.hidden = true;
      document.body.append(dock);
    }

    let trigger = dock.querySelector('[data-platform-announcements-trigger]');
    if (!trigger) {
      const staleTrigger = document.querySelector('[data-platform-announcements-trigger]');
      trigger = document.createElement('button');
      trigger.className = 'platform-announcements-trigger platform-announcements-dock__button';
      trigger.type = 'button';
      trigger.setAttribute('data-platform-announcements-trigger', '');
      trigger.setAttribute('aria-label', 'A carregar avisos');
      trigger.setAttribute('aria-expanded', 'false');
      trigger.disabled = true;
      trigger.title = 'A carregar avisos';
      trigger.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 13V8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v5l-2 2H6z"/><path d="M8 10h8M8 13h5M9 19h6"/><path d="M4 15v2a2 2 0 0 0 2 2h1"/></svg><span data-announcements-trigger-label>A carregar avisos</span><span class="platform-announcements-count" data-platform-announcements-count hidden></span>';
      dock.append(trigger);
      staleTrigger?.remove();
    }

    // Versões antigas podem deixar o botão no cabeçalho oculto do computador.
    document.querySelectorAll('[data-platform-announcements-trigger]').forEach((item) => {
      if (item !== trigger) item.remove();
    });
  }

  const formatDate = (value) => {
    if (!value) return '';
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return '';
    return new Intl.DateTimeFormat(document.documentElement.lang || 'pt-AO', { dateStyle: 'medium' }).format(date);
  };

  function renderSlide() {
    if (!modal || !announcements.length) return;
    activeIndex = (activeIndex + announcements.length) % announcements.length;
    const item = announcements[activeIndex];
    const imageUrl = item.imageUrl
      ? (window.ImpactaApi?.mediaUrl(item.imageUrl) || item.imageUrl)
      : '';
    const image = imageUrl
      ? `<div class="platform-announcements-slide__visual"><img src="${escapeHTML(imageUrl)}" alt="" loading="eager" /></div>`
      : `<div class="platform-announcements-slide__visual platform-announcements-slide__visual--empty" aria-hidden="true"><span>Impactaao</span></div>`;
    const cta = item.ctaLabel && item.ctaUrl
      ? `<a class="platform-announcements-slide__cta" href="${escapeHTML(item.ctaUrl)}"${/^https:\/\//i.test(item.ctaUrl) ? ' target="_blank" rel="noopener noreferrer"' : ''}>${escapeHTML(item.ctaLabel)}<span aria-hidden="true">↗</span></a>`
      : '';
    const details = item.details
      ? `<details class="platform-announcements-slide__details"><summary>Ver mais</summary><p>${escapeHTML(item.details)}</p></details>`
      : '';
    modal.querySelector('[data-announcements-slide]').innerHTML = `${image}
      <div class="platform-announcements-slide__copy"><p class="platform-announcements-slide__eyebrow">Aviso da plataforma${formatDate(item.startsAt) ? ` · ${escapeHTML(formatDate(item.startsAt))}` : ''}</p>
        <h2 id="platform-announcements-title">${escapeHTML(item.title)}</h2><p class="platform-announcements-slide__body">${escapeHTML(item.body)}</p>${details}${cta}</div>`;
    const progress = modal.querySelector('[data-announcements-progress]');
    progress.innerHTML = announcements.map((_, index) => `<span class="${index === activeIndex ? 'is-active' : ''}"${index === activeIndex ? ' aria-current="step"' : ''}></span>`).join('');
    modal.querySelector('[data-announcements-count]').textContent = `${activeIndex + 1} / ${announcements.length}`;
    modal.querySelector('[data-announcements-prev]').disabled = announcements.length < 2;
    modal.querySelector('[data-announcements-next]').disabled = announcements.length < 2;
    modal.querySelector('[data-announcements-slide]').scrollTop = 0;
  }

  function setTriggerState() {
    ensureAnnouncementsDock();
    const count = announcements.length;
    const dock = document.querySelector('.platform-announcements-dock');
    if (dock) dock.hidden = count === 0;
    document.querySelectorAll('[data-platform-announcements-trigger]').forEach((trigger) => {
      const badge = trigger.querySelector('[data-platform-announcements-count]');
      trigger.disabled = isLoading || count === 0;
      trigger.setAttribute('aria-expanded', String(Boolean(modal)));
      trigger.setAttribute('aria-label', modal
        ? 'Ocultar avisos'
        : loadFailed
          ? 'Avisos indisponíveis'
          : count
            ? `Mostrar avisos (${count})`
            : 'Sem avisos publicados');
      trigger.title = modal
        ? 'Ocultar avisos'
        : loadFailed
          ? 'Não foi possível carregar os avisos. Verifica a ligação da plataforma.'
          : count
            ? `${count} aviso${count === 1 ? '' : 's'} disponível${count === 1 ? '' : 'is'}`
            : 'Sem avisos publicados';
      const text = trigger.querySelector('[data-announcements-trigger-label]');
      const labelValue = modal ? 'Ocultar avisos' : loadFailed ? 'Avisos indisponíveis' : count ? 'Mostrar avisos' : 'Sem avisos publicados';
      if (text && text.textContent !== labelValue) text.textContent = labelValue;
      if (badge) {
        badge.hidden = !count;
        const value = count > 99 ? '99+' : String(count);
        if (badge.textContent !== value) badge.textContent = value;
      }
    });
  }

  async function refreshAnnouncements() {
    if (isLoading || !window.ImpactaApi?.getActiveAnnouncements) return announcements;
    isLoading = true;
    setTriggerState();
    try {
      const result = await window.ImpactaApi.getActiveAnnouncements();
      announcements = Array.isArray(result?.announcements) ? result.announcements : [];
      loadFailed = false;
    } catch (error) {
      announcements = [];
      loadFailed = true;
      console.warn('[Impactaao] Não foi possível carregar os avisos da plataforma:', error.message);
    } finally {
      isLoading = false;
      setTriggerState();
    }
    return announcements;
  }

  function closeAnnouncements(restoreFocus = true) {
    if (!modal) return;
    modal.remove();
    modal = null;
    setTriggerState();
    if (restoreFocus && lastTrigger?.isConnected) lastTrigger.focus({ preventScroll: true });
    lastTrigger = null;
  }

  function openAnnouncements(trigger) {
    if (modal || !announcements.length) return;
    lastTrigger = trigger;
    modal = document.createElement('section');
    modal.className = 'platform-announcements-overlay';
    modal.dataset.platformAnnouncementsModal = '';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'platform-announcements-dialog-title');
    modal.innerHTML = `<div class="platform-announcements-backdrop" data-announcements-close></div>
      <section class="platform-announcements-dialog"><header class="platform-announcements-header"><div><h1 id="platform-announcements-dialog-title">Avisos da plataforma</h1></div>
        <span class="platform-announcements-count-label" data-announcements-count></span><button class="platform-announcements-close" type="button" data-announcements-close aria-label="Fechar avisos">×</button></header>
        <div class="platform-announcements-progress" data-announcements-progress aria-hidden="true"></div>
        <div class="platform-announcements-slide" data-announcements-slide></div>
        <footer class="platform-announcements-footer"><button type="button" data-announcements-prev aria-label="Aviso anterior">←</button><span>Usa as setas para percorrer os avisos</span><button type="button" data-announcements-next aria-label="Aviso seguinte">→</button></footer>
      </section>`;
    document.body.append(modal);
    setTriggerState();
    renderSlide();
    modal.querySelector('[data-announcements-close]').focus({ preventScroll: true });
  }

  document.addEventListener('click', async (event) => {
    const close = event.target.closest('[data-announcements-close]');
    if (close && modal?.contains(close)) {
      closeAnnouncements();
      return;
    }
    const trigger = event.target.closest('[data-platform-announcements-trigger]');
    if (modal && trigger) {
      event.preventDefault();
      closeAnnouncements();
      return;
    }
    if (!modal) {
      if (!trigger || trigger.disabled) return;
      event.preventDefault();
      await refreshAnnouncements();
      if (announcements.length) openAnnouncements(trigger);
      return;
    }
    if (event.target.closest('[data-announcements-prev]')) {
      activeIndex -= 1;
      renderSlide();
    } else if (event.target.closest('[data-announcements-next]')) {
      activeIndex += 1;
      renderSlide();
    }
  });

  document.addEventListener('keydown', (event) => {
    if (!modal) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      closeAnnouncements();
    } else if (event.key === 'ArrowRight' && announcements.length > 1) {
      activeIndex += 1;
      renderSlide();
    } else if (event.key === 'ArrowLeft' && announcements.length > 1) {
      activeIndex -= 1;
      renderSlide();
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void refreshAnnouncements();
  });

  setTriggerState();
  if (document.body && window.MutationObserver) {
    new MutationObserver(() => {
      if (document.querySelector('[data-platform-announcements-trigger]')) setTriggerState();
    }).observe(document.body, { childList: true, subtree: true });
  }
  void refreshAnnouncements();
  window.setInterval(() => { if (!document.hidden) void refreshAnnouncements(); }, 5 * 60 * 1000);
})();
