(function () {
  'use strict';

  const normalize = (value) => String(value || '').replace(/\s+/g, ' ').trim();
  const isExplore = (node) => /\bexplorar\b/i.test(normalize(node.textContent));

  function setupHero() {
    const heading = Array.from(document.querySelectorAll('h1,h2,h3')).find((node) => /^a tua comunidade$/i.test(normalize(node.textContent)));
    if (!heading) return;
    let copy = heading.parentElement;
    let root = null;
    for (let depth = 0; copy && depth < 8; depth += 1, copy = copy.parentElement) {
      const explore = Array.from(copy.querySelectorAll('a,button,[role="button"]')).find(isExplore);
      if (explore) { root = copy; break; }
    }
    if (!root || root.classList.contains('community-hero-carousel')) return;

    root.classList.add('community-hero-carousel');
    let copyBlock = heading.parentElement;
    const originalSlide = Array.from(root.querySelectorAll('p,div,span'))
      .find((node) => normalize(node.textContent).startsWith('Partilha ideias e acompanha o que se aprende por aqui.'));
    if (copyBlock === root) {
      const wrapper = document.createElement('div');
      wrapper.className = 'community-hero-copy';
      root.insertBefore(wrapper, heading);
      wrapper.append(heading);
      if (originalSlide && originalSlide.parentElement === root) wrapper.append(originalSlide);
      copyBlock = wrapper;
    }
    copyBlock.classList.add('community-hero-copy');

    root.querySelectorAll('.community-hero-kicker').forEach((node) => node.remove());

    const slide = originalSlide;
    const description = slide || document.createElement('p');
    if (!slide) heading.insertAdjacentElement('afterend', description);
    description.classList.add('community-hero-slide');
    description.setAttribute('aria-live', 'polite');

    const explore = Array.from(root.querySelectorAll('a,button,[role="button"]')).find(isExplore);
    if (explore) explore.classList.add('community-hero-explore');

    const communities = [
      ...(window.IMPACTA_DATA?.communities?.popular || []),
      ...(window.IMPACTA_DATA?.communities?.mine || [])
    ].sort((a, b) => (Number(b.memberCount) || 0) - (Number(a.memberCount) || 0));
    const featuredCommunity = communities.find((community) => community?.imageUrl);
    const communityArt = document.createElement('div');
    communityArt.className = 'community-hero-art';
    communityArt.setAttribute('aria-hidden', 'true');
    const artImage = document.createElement('img');
    artImage.alt = '';
    artImage.loading = 'lazy';
    artImage.src = featuredCommunity
      ? (window.ImpactaApi?.mediaUrl?.(featuredCommunity.imageUrl) || featuredCommunity.imageUrl)
      : '../assets/images/auth-learning.svg';
    artImage.addEventListener('error', () => {
      if (artImage.dataset.fallbackApplied) { communityArt.remove(); return; }
      artImage.dataset.fallbackApplied = 'true';
      artImage.src = '../assets/images/auth-learning.svg';
    });
    communityArt.append(artImage);
    root.append(communityArt);

    if (!root.querySelector(':scope > .community-flying-books')) {
      const books = document.createElement('div');
      books.className = 'community-flying-books';
      books.setAttribute('aria-hidden', 'true');
      for (let index = 1; index <= 4; index += 1) {
        const book = document.createElement('span');
        book.className = `community-flying-book book-${index}`;
        books.append(book);
      }
      root.prepend(books);
    }

    const slides = [
      'Partilha ideias e acompanha o que se aprende por aqui.',
      'Descobre conversas, materiais e pessoas com interesses em comum.',
      'Aprende em conjunto. A tua próxima ideia pode começar aqui.'
    ];
    let active = 0;
    const dots = document.createElement('div');
    dots.className = 'community-hero-dots';
    dots.setAttribute('role', 'tablist');
    dots.setAttribute('aria-label', 'Mensagens da comunidade');

    const showSlide = (next) => {
      active = (next + slides.length) % slides.length;
      description.classList.add('is-changing');
      window.setTimeout(() => {
        description.textContent = slides[active];
        description.classList.remove('is-changing');
        Array.from(dots.children).forEach((dot, index) => dot.setAttribute('aria-current', String(index === active)));
      }, 180);
    };

    slides.forEach((message, index) => {
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.setAttribute('role', 'tab');
      dot.setAttribute('aria-label', `Mensagem ${index + 1}: ${message}`);
      dot.setAttribute('aria-current', String(index === active));
      dot.addEventListener('click', () => showSlide(index));
      dots.append(dot);
    });
    description.insertAdjacentElement('afterend', dots);

    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      let timer = null;
      const start = () => { if (!timer) timer = window.setInterval(() => showSlide(active + 1), 5200); };
      const pause = () => { window.clearInterval(timer); timer = null; };
      root.addEventListener('mouseenter', pause);
      root.addEventListener('mouseleave', start);
      root.addEventListener('focusin', pause);
      root.addEventListener('focusout', (event) => { if (!root.contains(event.relatedTarget)) start(); });
      start();
    }
  }

  function setupStudyCarousel() {
    const heading = Array.from(document.querySelectorAll('h1,h2,h3,h4'))
      .find((node) => /^estuda em comunidade$/i.test(normalize(node.textContent)));
    if (!heading) return;
    let card = heading.parentElement;
    let description = null;
    for (let depth = 0; card && depth < 7; depth += 1, card = card.parentElement) {
      description = Array.from(card.querySelectorAll('p'))
        .find((node) => normalize(node.textContent).startsWith('Encontra colegas com os mesmos interesses'))
        || Array.from(card.querySelectorAll('div,span')).find((node) =>
          normalize(node.textContent).startsWith('Encontra colegas com os mesmos interesses')
          && !Array.from(node.children).some((child) => normalize(child.textContent).startsWith('Encontra colegas com os mesmos interesses'))
        );
      if (description) break;
    }
    if (!card || !description || card.classList.contains('community-study-carousel')) return;

    card.classList.add('community-study-carousel');
    description.classList.add('community-study-slide');
    description.setAttribute('aria-live', 'polite');
    const messages = [
      'Encontra colegas com os mesmos interesses e aprende em conjunto.',
      'Partilha conhecimento, faz perguntas e aprende ao teu ritmo.',
      'As boas ideias crescem quando são partilhadas.'
    ];
    let active = 0;
    let transitionTimer = 0;
    const controls = document.createElement('div');
    controls.className = 'community-study-controls';
    controls.setAttribute('role', 'group');
    controls.setAttribute('aria-label', 'Navegação das mensagens');

    const makeArrow = (label, symbol, delta) => {
      const button = document.createElement('button');
      button.type = 'button'; button.setAttribute('aria-label', label); button.textContent = symbol;
      button.addEventListener('click', () => showSlide(active + delta));
      controls.append(button);
    };
    const dots = messages.map((message, index) => {
      const dot = document.createElement('button');
      dot.type = 'button'; dot.className = 'community-study-dot'; dot.setAttribute('aria-label', `Mensagem ${index + 1}: ${message}`);
      dot.setAttribute('aria-current', String(index === active));
      dot.addEventListener('click', () => showSlide(index));
      return dot;
    });
    const updateDots = () => dots.forEach((dot, index) => dot.setAttribute('aria-current', String(index === active)));
    function showSlide(next) {
      active = (next + messages.length) % messages.length;
      window.clearTimeout(transitionTimer);
      description.classList.add('is-changing');
      transitionTimer = window.setTimeout(() => {
        description.textContent = messages[active];
        description.classList.remove('is-changing');
        updateDots();
      }, 180);
    }
    makeArrow('Mensagem anterior', '‹', -1);
    dots.forEach((dot) => controls.append(dot));
    makeArrow('Mensagem seguinte', '›', 1);
    description.insertAdjacentElement('afterend', controls);

    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      let timer = null;
      const start = () => { if (!timer) timer = window.setInterval(() => showSlide(active + 1), 5600); };
      const pause = () => { window.clearInterval(timer); timer = null; };
      card.addEventListener('mouseenter', pause);
      card.addEventListener('mouseleave', start);
      card.addEventListener('focusin', pause);
      card.addEventListener('focusout', (event) => { if (!card.contains(event.relatedTarget)) start(); });
      start();
    }
  }

  setupHero();
  setupStudyCarousel();
  new MutationObserver(() => { setupHero(); setupStudyCarousel(); }).observe(document.documentElement, { childList: true, subtree: true });
})();
