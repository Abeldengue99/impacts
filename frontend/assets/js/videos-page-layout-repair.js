(() => {
  const normalize = (value) => (value || '').replace(/\s+/g, ' ').trim().toLocaleLowerCase('pt');
  const saved = new WeakMap();
  let shell = null;
  let page = null;
  let emptyCard = null;

  function findNavigation() {
    return [...document.querySelectorAll('nav, aside, [role="navigation"]')]
      .filter((element) => element.getClientRects().length && normalize(element.textContent).includes('vídeos curtos') && normalize(element.textContent).includes('mensagens'))
      .sort((a, b) => {
        const ra = a.getBoundingClientRect();
        const rb = b.getBoundingClientRect();
        return ra.width * ra.height - rb.width * rb.height;
      })[0] || null;
  }

  function findSidebarShell(navigation) {
    for (let node = navigation; node && node !== document.body; node = node.parentElement) {
      const rect = node.getBoundingClientRect();
      const text = normalize(node.innerText || node.textContent);
      if (rect.width >= 360 && rect.width <= 1000 && text.includes('impacta') &&
          text.includes('início') && text.includes('vídeos curtos') && text.includes('mensagens')) return node;
    }
    return navigation.closest('aside') || navigation;
  }

  function videoIsActive(navigation) {
    if (document.documentElement.classList.contains('impacta-videos-view')) return true;
    return [...navigation.querySelectorAll('a,button,[role="link"]')].some((item) =>
      normalize(item.textContent) === 'vídeos curtos' &&
      (item.getAttribute('aria-current') === 'page' || item.getAttribute('aria-selected') === 'true' || /active|selected|current/i.test(item.className || ''))
    );
  }

  function findEmptyCard(shellElement) {
    const message = [...document.querySelectorAll('body *')].find((element) =>
      element.children.length === 0 && normalize(element.textContent).includes('os vídeos partilhados pela comunidade vão aparecer aqui')
    );
    if (!message) return null;
    for (let node = message; node && node !== document.body && node !== shellElement; node = node.parentElement) {
      const rect = node.getBoundingClientRect();
      const className = typeof node.className === 'string' ? node.className : '';
      if (node !== message && (node.matches('article,section') || /empty|placeholder|card|state/i.test(className)) && rect.width >= 280) return node;
    }
    return message.parentElement && message.parentElement !== shellElement ? message.parentElement : message;
  }

  function ensurePage() {
    if (page) return page;
    page = document.createElement('main');
    page.className = 'impacta-videos-main-page';
    page.innerHTML = '<header class="impacta-videos-page-heading"><span>APRENDE EM MOVIMENTO</span><h1>Vídeos curtos</h1><p>Ideias, explicações e dicas partilhadas pela comunidade.</p></header><div class="impacta-videos-page-content"></div>';
    document.body.append(page);
    return page;
  }

  function makeFallback() {
    const card = document.createElement('section');
    card.className = 'impacta-videos-empty-state';
    card.innerHTML = '<div class="impacta-videos-empty-icon" aria-hidden="true">▶</div><h2>Ainda não há vídeos curtos</h2><p>Os vídeos partilhados pela comunidade vão aparecer aqui.</p>';
    return card;
  }

  function restore() {
    document.documentElement.classList.remove('impacta-videos-layout-repaired');
    if (shell) shell.classList.remove('impacta-video-page-sidebar');
    if (emptyCard) {
      const previous = saved.get(emptyCard);
      if (previous && previous.parent.isConnected) previous.parent.insertBefore(emptyCard, previous.next && previous.next.parentElement === previous.parent ? previous.next : null);
      else emptyCard.remove();
    }
    if (page) page.remove();
    shell = null;
    page = null;
    emptyCard = null;
  }

  function mount() {
    const navigation = findNavigation();
    if (!navigation || !videoIsActive(navigation)) {
      if (page || shell) restore();
      return;
    }

    shell = findSidebarShell(navigation);
    shell.classList.add('impacta-video-page-sidebar');
    document.documentElement.classList.add('impacta-videos-layout-repaired');
    const mainPage = ensurePage();
    const content = mainPage.querySelector('.impacta-videos-page-content');
    const card = findEmptyCard(shell);

    if (card && card !== shell && !mainPage.contains(card)) {
      if (!saved.has(card)) saved.set(card, { parent: card.parentElement, next: card.nextSibling });
      emptyCard = card;
      card.classList.add('impacta-videos-empty-state');
      content.replaceChildren(card);
    } else if (!content.children.length) {
      emptyCard = makeFallback();
      content.append(emptyCard);
    }
  }

  let queued = false;
  function schedule() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; mount(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', schedule, { once: true });
  else schedule();
  new MutationObserver(schedule).observe(document.documentElement, {
    childList: true, subtree: true, attributes: true,
    attributeFilter: ['class', 'aria-current', 'aria-selected', 'hidden']
  });
})();
