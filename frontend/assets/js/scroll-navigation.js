(function () {
  'use strict';

  if (!document.body || document.querySelector('[data-impacta-scroll-navigation]')) return;

  const navigation = document.createElement('nav');
  navigation.className = 'impacta-scroll-navigation';
  navigation.dataset.impactaScrollNavigation = '';
  navigation.setAttribute('aria-label', 'Navegação pela página');
  navigation.innerHTML = `
    <button class="impacta-scroll-navigation__button" type="button" data-scroll-direction="up">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 14 6-6 6 6"/><path d="M12 8v12"/></svg>
    </button>
    <span class="impacta-scroll-navigation__divider" aria-hidden="true"></span>
    <button class="impacta-scroll-navigation__button" type="button" data-scroll-direction="down">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 10 6 6 6-6"/><path d="M12 4v12"/></svg>
    </button>`;
  document.body.append(navigation);

  const upButton = navigation.querySelector('[data-scroll-direction="up"]');
  const downButton = navigation.querySelector('[data-scroll-direction="down"]');
  const copy = {
    pt: ['Subir na página', 'Descer na página'],
    en: ['Scroll up', 'Scroll down'],
    fr: ['Monter dans la page', 'Descendre dans la page']
  };

  function updateLabels() {
    const language = (document.documentElement.lang || 'pt').slice(0, 2).toLowerCase();
    const labels = copy[language] || copy.pt;
    upButton.setAttribute('aria-label', labels[0]);
    upButton.title = labels[0];
    downButton.setAttribute('aria-label', labels[1]);
    downButton.title = labels[1];
    navigation.setAttribute('aria-label', language === 'en' ? 'Page navigation' : language === 'fr' ? 'Navigation de la page' : 'Navegação pela página');
  }

  function hasOpenModal() {
    if (document.body.classList.contains('modal-open') || document.documentElement.classList.contains('modal-open')) return true;
    return [...document.querySelectorAll('dialog[open], [role="dialog"], [aria-modal="true"], .modal-overlay')]
      .some((element) => {
        if (element.getAttribute('aria-hidden') === 'true' || !element.getClientRects().length) return false;
        const style = window.getComputedStyle(element);
        return style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity || 1) > 0.05;
      });
  }

  function updateVisibility() {
    const scroller = document.scrollingElement || document.documentElement;
    const maxScroll = Math.max(0, scroller.scrollHeight - window.innerHeight);
    const shouldShow = maxScroll > 100 && !hasOpenModal();
    navigation.dataset.visible = String(shouldShow);
    navigation.inert = !shouldShow;
    navigation.classList.toggle('has-bottom-nav', Boolean(document.querySelector('.bottom-nav, .mobile-nav, .app-bottom-nav, [data-bottom-nav]')));
    upButton.disabled = scroller.scrollTop <= 2;
    downButton.disabled = scroller.scrollTop >= maxScroll - 2;
  }

  function scheduleUpdate() {
    window.requestAnimationFrame(updateVisibility);
  }

  function scrollPage(direction) {
    const scroller = document.scrollingElement || document.documentElement;
    const maxScroll = Math.max(0, scroller.scrollHeight - window.innerHeight);
    const distance = Math.max(window.innerHeight * 0.78, 280);
    const current = scroller.scrollTop;
    const target = direction < 0
      ? Math.max(0, current - distance)
      : Math.min(maxScroll, current + distance);
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: target, behavior: reduceMotion ? 'auto' : 'smooth' });
  }

  upButton.addEventListener('click', () => scrollPage(-1));
  downButton.addEventListener('click', () => scrollPage(1));
  window.addEventListener('scroll', scheduleUpdate, { passive: true });
  window.addEventListener('resize', scheduleUpdate, { passive: true });
  window.addEventListener('impacta:langchange', updateLabels);
  new MutationObserver(scheduleUpdate).observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['class', 'style', 'aria-hidden', 'aria-modal', 'open']
  });

  updateLabels();
  updateVisibility();
  window.setTimeout(updateVisibility, 250);
})();
