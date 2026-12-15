(function () {
  'use strict';

  const normalize = (value) => (value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  const slideData = [
    { eyebrow: 'CONVERSAS', title: 'Fala com a comunidade', copy: 'Tira dúvidas e partilha ideias com os teus colegas.', action: '', target: 'compose', art: 'chat' },
    { eyebrow: 'ATUALIZAÇÕES', title: 'Fica a par', copy: 'Vê menções e notificações num só lugar.', action: 'Ver notificações', target: 'notifications', art: 'bell' },
    { eyebrow: 'APRENDER EM CONJUNTO', title: 'Troca ideias', copy: 'Encontra colegas e aprende em comunidade.', action: 'Enviar mensagem', target: 'compose', art: 'spark' }
  ];

  function activePage() {
    return document.querySelector('.page.active');
  }

  function findHeading(page) {
    return Array.from(page.querySelectorAll('h1, h2, h3, [role="heading"]'))
      .find((node) => normalize(node.textContent) === 'mensagens') || null;
  }

  function findTabs(page) {
    const tablist = page.querySelector('[role="tablist"]');
    if (tablist) return tablist;
    const names = ['tudo', 'mensagens', 'notificacoes', 'mencoes'];
    const tabs = Array.from(page.querySelectorAll('button, a, [role="tab"]'))
      .filter((node) => names.includes(normalize(node.textContent)));
    if (tabs.length < 3) return null;
    let parent = tabs[0];
    while (parent && parent !== document.body) {
      if (tabs.every((tab) => parent.contains(tab))) return parent;
      parent = parent.parentElement;
    }
    return null;
  }

  function findActionButton(page) {
    return Array.from(page.querySelectorAll('button, a, [role="button"]'))
      .find((node) => !node.closest('.impacta-messages-carousel') && /nova conversa|nova mensagem/i.test((node.getAttribute('aria-label') || '') + ' ' + node.textContent)) || null;
  }

  function clickTab(name, page = activePage()) {
    if (!page) return;
    const tab = Array.from(page.querySelectorAll('button, a, [role="tab"]'))
      .find((node) => normalize(node.textContent) === name);
    if (tab) tab.click();
  }

  function makeSlide(data, index) {
    const slide = document.createElement('article');
    slide.className = 'impacta-messages-slide';
    slide.setAttribute('aria-roledescription', 'slide');
    slide.setAttribute('aria-label', `${index + 1} de ${slideData.length}`);
    slide.innerHTML = `
      <div class="impacta-messages-slide-copy">
        <span class="impacta-messages-eyebrow">${data.eyebrow}</span>
        <h2>${data.title}</h2>
        <p>${data.copy}</p>
        ${data.action ? `<button type="button" class="impacta-messages-slide-action" data-target="${data.target}">${data.action}<span aria-hidden="true">→</span></button>` : ''}
      </div>
      <div class="impacta-messages-art impacta-messages-art--${data.art}" aria-hidden="true">
        <span class="impacta-messages-orbit"></span>
        <span class="impacta-messages-art-card"><span>${data.art === 'chat' ? '•••' : data.art === 'bell' ? '!' : '✦'}</span></span>
        <i></i><b></b>
      </div>`;
    const action = slide.querySelector('.impacta-messages-slide-action');
    if (action) action.addEventListener('click', () => {
      if (data.target === 'notifications') clickTab('notificacoes', activePage());
      else {
        const action = findActionButton(activePage());
        if (action && !slide.contains(action)) action.click();
      }
    });
    return slide;
  }

  function branchInside(ancestor, descendant) {
    let node = descendant;
    while (node && node.parentElement !== ancestor) node = node.parentElement;
    return node && node.parentElement === ancestor ? node : null;
  }

  function placeCarousel(panel, tabs, carousel) {
    const branch = branchInside(panel, tabs);
    const anchor = branch || panel.firstElementChild;
    if (!anchor) {
      panel.appendChild(carousel);
      return;
    }
    const alreadyBefore = carousel.parentElement === panel &&
      (carousel.compareDocumentPosition(anchor) & Node.DOCUMENT_POSITION_FOLLOWING);
    if (!alreadyBefore) panel.insertBefore(carousel, anchor);
  }

  function mount() {
    const page = activePage();
    if (!page) return;
    const heading = findHeading(page);
    const tabs = findTabs(page);
    if (!heading || !tabs) return;

    const actionButton = findActionButton(page);
    if (actionButton) actionButton.classList.add('impacta-new-message-primary');

    let panel = heading.closest('.page-content') || heading.parentElement;
    while (panel && panel !== page && !panel.contains(tabs)) panel = panel.parentElement;
    if (!panel || !panel.contains(tabs)) return;
    panel.classList.add('impacta-messages-panel');

    let carousel = page.querySelector('.impacta-messages-carousel');
    if (carousel) {
      placeCarousel(panel, tabs, carousel);
      return;
    }

    carousel = document.createElement('section');
    carousel.className = 'impacta-messages-carousel';
    carousel.setAttribute('aria-label', 'Destaques de mensagens');
    carousel.innerHTML = `
      <div class="impacta-messages-track" aria-live="polite"></div>
      <div class="impacta-messages-controls">
        <div class="impacta-messages-dots" role="group" aria-label="Escolher destaque"></div>
        <div class="impacta-messages-arrows">
          <button type="button" aria-label="Destaque anterior" data-step="-1">←</button>
          <button type="button" aria-label="Próximo destaque" data-step="1">→</button>
        </div>
      </div>`;

    const track = carousel.querySelector('.impacta-messages-track');
    const dots = carousel.querySelector('.impacta-messages-dots');
    let active = 0;
    let timer;
    slideData.forEach((data, index) => {
      track.appendChild(makeSlide(data, index));
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = 'impacta-messages-dot';
      dot.setAttribute('aria-label', `Mostrar destaque ${index + 1}`);
      dot.addEventListener('click', () => show(index));
      dots.appendChild(dot);
    });

    const show = (index) => {
      active = (index + slideData.length) % slideData.length;
      track.style.transform = `translateX(-${active * 100}%)`;
      Array.from(dots.children).forEach((dot, i) => {
        dot.classList.toggle('is-active', i === active);
        dot.setAttribute('aria-current', i === active ? 'true' : 'false');
      });
    };
    carousel.querySelectorAll('[data-step]').forEach((button) => button.addEventListener('click', () => show(active + Number(button.dataset.step))));
    const start = () => {
      window.clearInterval(timer);
      if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) timer = window.setInterval(() => show(active + 1), 7000);
    };
    carousel.addEventListener('mouseenter', () => window.clearInterval(timer));
    carousel.addEventListener('mouseleave', start);
    carousel.addEventListener('focusin', () => window.clearInterval(timer));
    carousel.addEventListener('focusout', start);
    let touchStart = null;
    carousel.addEventListener('touchstart', (event) => { touchStart = event.changedTouches[0].clientX; }, { passive: true });
    carousel.addEventListener('touchend', (event) => {
      if (touchStart === null) return;
      const delta = event.changedTouches[0].clientX - touchStart;
      if (Math.abs(delta) > 44) show(active + (delta < 0 ? 1 : -1));
      touchStart = null;
    }, { passive: true });

    placeCarousel(panel, tabs, carousel);
    show(0);
    start();
  }

  let queued = false;
  const schedule = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; mount(); });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', schedule, { once: true });
  else schedule();
  new MutationObserver(schedule).observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['class', 'style', 'hidden', 'aria-hidden']
  });
})();
