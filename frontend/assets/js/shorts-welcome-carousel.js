(function () {
  'use strict';

  const slides = [
    {
      eyebrow: 'VÍDEOS CURTOS',
      title: 'Aprende em segundos',
      copy: 'Descobre ideias novas e partilha o que aprendeste.',
      action: 'Explorar a comunidade',
      target: 'explore',
      art: 'book'
    },
    {
      eyebrow: 'APRENDER EM CONJUNTO',
      title: 'Explica. Descobre. Partilha.',
      copy: 'Uma dica tua pode ajudar alguém a aprender.',
      action: 'Ver publicações',
      target: 'explore',
      art: 'spark'
    },
    {
      eyebrow: 'A TUA VEZ',
      title: 'Partilha uma ideia',
      copy: 'Cria um vídeo curto sobre o que aprendeste.',
      action: 'Criar publicação',
      target: 'publish',
      art: 'play'
    }
  ];

  const normalize = (value) => (value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

  function removeCommunityEyebrow() {
    Array.from(document.querySelectorAll('span, small, strong, p, div'))
      .filter((node) => normalize(node.textContent) === 'comunidade impacta')
      .forEach((node) => {
        if (!node.isConnected || node.closest('nav, aside, button, a')) return;
        const parent = node.parentElement;
        node.remove();
        // O traço decorativo costuma ser irmão do texto; remove o invólucro
        // vazio para não deixar o traço sozinho no cabeçalho.
        if (parent && parent.isConnected && !normalize(parent.textContent)) parent.remove();
      });
  }

  function findEmptyState() {
    // Só altera o conteúdo da página aberta; a SPA conserva as outras páginas no DOM.
    const page = document.querySelector('.page.active');
    if (!page) return null;
    const title = Array.from(page.querySelectorAll('h1, h2, h3, [role="heading"]'))
      .find((node) => normalize(node.textContent).includes('ainda nao ha videos curtos'));
    if (!title) return null;

    const card = title.closest('.empty-state') || title.parentElement;
    const description = card?.querySelector('p') || null;
    return { title, description, card };
  }

  function openDestination(target) {
    const candidates = Array.from(document.querySelectorAll('button, a, [role="button"]'))
      .filter((node) => !node.closest('.shorts-welcome-carousel'));
    const expression = target === 'publish' ? /publicar|criar publicacao/i : /explorar/i;
    const action = candidates.find((node) => expression.test((node.getAttribute('aria-label') || '') + ' ' + (node.textContent || '')));
    if (action) action.click();
  }

  function makeSlide(slide, index) {
    const item = document.createElement('article');
    item.className = 'shorts-welcome-slide';
    item.setAttribute('aria-roledescription', 'slide');
    item.setAttribute('aria-label', `${index + 1} de ${slides.length}`);
    item.innerHTML = `
      <div class="shorts-welcome-copy">
        <span class="shorts-welcome-eyebrow">${slide.eyebrow}</span>
        <h2>${slide.title}</h2>
        <p>${slide.copy}</p>
        <button class="shorts-welcome-cta" type="button" data-target="${slide.target}">${slide.action}<span aria-hidden="true">→</span></button>
      </div>
      <div class="shorts-welcome-art shorts-welcome-art--${slide.art}" aria-hidden="true">
        <span class="shorts-art-orbit shorts-art-orbit--one"></span>
        <span class="shorts-art-orbit shorts-art-orbit--two"></span>
        <span class="shorts-art-card"><span class="shorts-art-symbol">${slide.art === 'book' ? '✦' : slide.art === 'spark' ? '✧' : '▶'}</span></span>
        <span class="shorts-art-dot shorts-art-dot--one"></span><span class="shorts-art-dot shorts-art-dot--two"></span>
      </div>`;
    item.querySelector('.shorts-welcome-cta').addEventListener('click', () => openDestination(slide.target));
    return item;
  }

  function mountCarousel() {
    const state = findEmptyState();
    if (!state || state.card.querySelector('.shorts-welcome-carousel')) return;

    state.card.classList.add('shorts-empty-state-enhanced');
    state.title.classList.add('shorts-empty-state-title');
    if (state.description) state.description.classList.add('shorts-empty-state-description');

    const carousel = document.createElement('section');
    carousel.className = 'shorts-welcome-carousel';
    carousel.setAttribute('aria-label', 'Destaques dos vídeos curtos');
    carousel.innerHTML = `
      <div class="shorts-welcome-track" aria-live="polite"></div>
      <div class="shorts-welcome-controls">
        <div class="shorts-welcome-dots" role="group" aria-label="Escolher destaque"></div>
        <div class="shorts-welcome-arrows">
          <button type="button" class="shorts-welcome-arrow" data-direction="-1" aria-label="Destaque anterior">←</button>
          <button type="button" class="shorts-welcome-arrow" data-direction="1" aria-label="Próximo destaque">→</button>
        </div>
      </div>`;
    const track = carousel.querySelector('.shorts-welcome-track');
    const dots = carousel.querySelector('.shorts-welcome-dots');
    slides.forEach((slide, index) => {
      track.appendChild(makeSlide(slide, index));
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = 'shorts-welcome-dot';
      dot.setAttribute('aria-label', `Mostrar destaque ${index + 1}`);
      dot.addEventListener('click', () => show(index));
      dots.appendChild(dot);
    });

    let active = 0;
    let timer;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const show = (index) => {
      active = (index + slides.length) % slides.length;
      track.style.transform = `translateX(-${active * 100}%)`;
      Array.from(dots.children).forEach((dot, i) => {
        dot.classList.toggle('is-active', i === active);
        dot.setAttribute('aria-current', i === active ? 'true' : 'false');
      });
    };
    carousel.querySelectorAll('.shorts-welcome-arrow').forEach((button) => {
      button.addEventListener('click', () => show(active + Number(button.dataset.direction)));
    });
    const start = () => {
      window.clearInterval(timer);
      if (!reducedMotion) timer = window.setInterval(() => show(active + 1), 6500);
    };
    carousel.addEventListener('mouseenter', () => window.clearInterval(timer));
    carousel.addEventListener('mouseleave', start);
    carousel.addEventListener('focusin', () => window.clearInterval(timer));
    carousel.addEventListener('focusout', start);

    let touchStartX = null;
    carousel.addEventListener('touchstart', (event) => { touchStartX = event.changedTouches[0].clientX; }, { passive: true });
    carousel.addEventListener('touchend', (event) => {
      if (touchStartX === null) return;
      const delta = event.changedTouches[0].clientX - touchStartX;
      if (Math.abs(delta) > 45) show(active + (delta < 0 ? 1 : -1));
      touchStartX = null;
    }, { passive: true });

    state.card.insertBefore(carousel, state.card.firstChild);
    show(0);
    start();
  }

  let scheduled = false;
  const scheduleMount = () => {
    if (scheduled) return;
    scheduled = true;
    window.requestAnimationFrame(() => {
      scheduled = false;
      mountCarousel();
    });
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      scheduleMount();
    }, { once: true });
  } else {
    scheduleMount();
  }
  new MutationObserver(() => {
    scheduleMount();
  }).observe(document.documentElement, { childList: true, subtree: true });
})();
