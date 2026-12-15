(function () {
  'use strict';

  const t = (key) => window.I18n.t(`visitor.${key}`);
  const escapeHTML = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[character]);

  function applyLanguage() {
    document.querySelectorAll('[data-visitor-copy]').forEach((element) => {
      const value = t(element.dataset.visitorCopy);
      if (value) element.textContent = value;
    });

    document.querySelectorAll('[data-visitor-aria]').forEach((element) => {
      const value = t(element.dataset.visitorAria);
      if (value) element.setAttribute('aria-label', value);
    });

    const picker = document.getElementById('visitor-language');
    if (picker) {
      picker.value = window.I18n.currentLang;
      picker.setAttribute('aria-label', t('language'));
    }

    document.documentElement.lang = window.I18n.currentLang;
    document.title = t('metaTitle');
    const description = document.querySelector('meta[name="description"]');
    if (description) description.content = t('metaDescription');

    const year = document.getElementById('visitor-year');
    if (year) year.textContent = new Date().getFullYear();
  }

  function setupHeaderIcons() {
    const definitions = [
      { key: 'howItWorks', svg: '<path d="M4 5.5c3-1.2 5.7-.8 8 1v13c-2.3-1.8-5-2.2-8-1z"/><path d="M20 5.5c-3-1.2-5.7-.8-8 1v13c2.3-1.8 5-2.2 8-1z"/>' },
      { key: 'explore', svg: '<circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 4.5 4.5"/>' },
      { key: 'navCommunity', svg: '<circle cx="9" cy="8" r="3.2"/><path d="M3.5 20v-1.6A4.4 4.4 0 0 1 7.9 14h2.2a4.4 4.4 0 0 1 4.4 4.4V20M16 5.2a3.1 3.1 0 0 1 0 6.1M17 14.2a4.2 4.2 0 0 1 3.5 4.2V20"/>' }
    ];
    const nav = document.querySelector('.visitor-nav');
    if (!nav) return;

    definitions.forEach((definition) => {
      const link = nav.querySelector('[data-visitor-copy="' + definition.key + '"]');
      if (!link || link.querySelector('svg')) return;

      const labelText = link.textContent.trim();
      link.removeAttribute('data-visitor-copy');
      link.dataset.visitorLabel = definition.key;
      const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      icon.setAttribute('viewBox', '0 0 24 24');
      icon.setAttribute('aria-hidden', 'true');
      icon.innerHTML = definition.svg;
      const label = document.createElement('span');
      label.className = 'visitor-nav-label';
      label.textContent = labelText;

      link.replaceChildren(icon, label);
      link.setAttribute('aria-label', labelText);
    });
  }

  function syncHeaderIconLabels() {
    document.querySelectorAll('.visitor-nav a[data-visitor-label]').forEach((link) => {
      const value = t(link.dataset.visitorLabel);
      if (!value) return;
      link.setAttribute('aria-label', value);
      const visibleLabel = link.querySelector('.visitor-nav-label');
      if (visibleLabel) visibleLabel.textContent = value;
    });
  }

  let syncMobileMenuLabel = () => {};
  let syncFaqLabels = () => {};

  function setupMobileMenu() {
    const header = document.querySelector('.visitor-header');
    const toggle = document.querySelector('.visitor-menu-toggle');
    const panel = document.getElementById('visitor-menu-panel');
    if (!header || !toggle || !panel) return;

    const updateLabel = () => {
      const isOpen = toggle.getAttribute('aria-expanded') === 'true';
      const language = String(window.I18n.currentLang || 'pt-AO').toLowerCase();
      const labels = language.startsWith('en')
        ? ['Open main menu', 'Close menu']
        : language.startsWith('fr')
          ? ['Ouvrir le menu principal', 'Fermer le menu']
          : ['Abrir menu principal', 'Fechar menu'];
      toggle.setAttribute('aria-label', labels[isOpen ? 1 : 0]);
    };

    const close = (restoreFocus = false) => {
      toggle.setAttribute('aria-expanded', 'false');
      panel.hidden = true;
      header.classList.remove('visitor-menu-open');
      updateLabel();
      if (restoreFocus) toggle.focus();
    };

    toggle.addEventListener('click', () => {
      const willOpen = toggle.getAttribute('aria-expanded') !== 'true';
      toggle.setAttribute('aria-expanded', String(willOpen));
      panel.hidden = !willOpen;
      header.classList.toggle('visitor-menu-open', willOpen);
      updateLabel();
      if (willOpen) panel.querySelector('a')?.focus({ preventScroll: true });
    });

    panel.addEventListener('click', (event) => {
      if (event.target.closest('a')) close();
    });
    document.addEventListener('click', (event) => {
      if (toggle.getAttribute('aria-expanded') === 'true' && !header.contains(event.target)) close();
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && toggle.getAttribute('aria-expanded') === 'true') close(true);
    });
    syncMobileMenuLabel = updateLabel;
    updateLabel();
  }

  function setupFaq() {
    const section = document.querySelector('.visitor-faq');
    const filters = section?.querySelector('.visitor-faq-filters');
    const list = section?.querySelector('.visitor-faq-list');
    const showAll = section?.querySelector('.visitor-faq-show-all');
    const items = list ? Array.from(list.querySelectorAll('.visitor-faq-item')) : [];
    const buttons = filters ? Array.from(filters.querySelectorAll('[data-faq-filter]')) : [];
    if (!section || !filters || !list || !showAll || !items.length || !buttons.length) return;

    let activeFilter = 'all';
    let expanded = false;

    function updateShowAllLabel() {
      const key = expanded ? 'faqShowLess' : 'faqShowAll';
      showAll.textContent = t(key);
    }

    function render() {
      const matchingItems = items.filter((item) => activeFilter === 'all' || item.dataset.faqCategory === activeFilter);
      const visibleItems = new Set(expanded ? matchingItems : matchingItems.slice(0, 2));

      items.forEach((item) => {
        const isVisible = visibleItems.has(item);
        item.hidden = !isVisible;
        if (!isVisible) item.open = false;
      });
      buttons.forEach((button) => {
        const isActive = button.dataset.faqFilter === activeFilter;
        button.classList.toggle('is-active', isActive);
        button.setAttribute('aria-pressed', String(isActive));
      });
      showAll.hidden = matchingItems.length <= 2;
      updateShowAllLabel();
    }

    buttons.forEach((button) => {
      button.addEventListener('click', () => {
        activeFilter = button.dataset.faqFilter || 'all';
        expanded = false;
        items.forEach((item) => { item.open = false; });
        render();
      });
    });
    showAll.addEventListener('click', () => {
      expanded = !expanded;
      render();
      if (!expanded) section.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    filters.hidden = false;
    section.classList.add('visitor-faq--interactive');
    syncFaqLabels = updateShowAllLabel;
    render();
  }

  async function loadApprovedTestimonials() {
    const section = document.querySelector('.visitor-testimonials');
    const list = section?.querySelector('[data-visitor-testimonials-list]');
    if (!section || !list || !window.ImpactaApi?.getPublicTestimonials) return;
    try {
      const response = await window.ImpactaApi.getPublicTestimonials(9);
      const testimonials = Array.isArray(response?.testimonials) ? response.testimonials : [];
      if (!testimonials.length) return;
      list.innerHTML = testimonials.map((item) => `<article class="visitor-testimonial-card">
        <span class="visitor-testimonial-quote-mark" aria-hidden="true">“</span>
        <blockquote data-translate-ignore>${escapeHTML(item.body)}</blockquote>
        <footer class="visitor-testimonial-author"><strong data-translate-ignore>${escapeHTML(item.authorName)}</strong>${item.headline ? `<span data-translate-ignore>${escapeHTML(item.headline)}</span>` : ''}</footer>
      </article>`).join('');
      list.classList.toggle('visitor-testimonials-grid--single', testimonials.length === 1);
      section.hidden = false;
      setupCardSwap(list, '.visitor-testimonial-card');
    } catch (_) {
      section.hidden = true;
    }
  }

  document.getElementById('visitor-language')?.addEventListener('change', (event) => {
    window.I18n.setLanguage(event.target.value);
  });

  window.addEventListener('impacta:langchange', () => {
    window.setTimeout(() => {
      applyLanguage();
      syncHeaderIconLabels();
      syncMobileMenuLabel();
      syncFaqLabels();
    }, 0);
  });
  applyLanguage();
  setupHeaderIcons();
  setupMobileMenu();
  setupFaq();
  void loadApprovedTestimonials();

  function setupCardSwap(grid, cardSelector) {
    const cards = grid ? Array.from(grid.querySelectorAll(cardSelector)) : [];
    const motionPreference = window.matchMedia?.('(prefers-reduced-motion: reduce)');

    if (!grid || cards.length < 2 || motionPreference?.matches ||
        !('IntersectionObserver' in window) || typeof Element.prototype.animate !== 'function') return;

    let gridIsVisible = false;
    let swapStep = 0;
    let timer = null;
    const pause = () => window.clearTimeout(timer);
    const schedule = (delay = 4200) => {
      pause();
      if (gridIsVisible && !document.hidden && !motionPreference?.matches) {
        timer = window.setTimeout(swapNext, delay);
      }
    };

    function swapNext() {
      if (!gridIsVisible || document.hidden || motionPreference?.matches) return;
      if (grid.matches(':hover, :focus-within')) return schedule(900);

      const currentCards = Array.from(grid.querySelectorAll(cardSelector));
      const first = currentCards[swapStep];
      const second = currentCards[swapStep + 1];
      const firstBefore = first.getBoundingClientRect();
      const secondBefore = second.getBoundingClientRect();

      second.after(first);

      [[first, firstBefore], [second, secondBefore]].forEach(([card, before]) => {
        const after = card.getBoundingClientRect();
        const x = before.left - after.left;
        const y = before.top - after.top;
        if (!x && !y) return;
        card.animate(
          [{ transform: `translate(${x}px, ${y}px)` }, { transform: 'translate(0, 0)' }],
          { duration: 850, easing: 'cubic-bezier(.2,.75,.25,1)' }
        );
      });

      swapStep = (swapStep + 1) % (currentCards.length - 1);
      schedule();
    }

    const observer = new IntersectionObserver(([entry]) => {
      gridIsVisible = entry.isIntersecting;
      if (gridIsVisible) schedule(1600);
      else pause();
    }, { threshold: 0.2 });

    observer.observe(grid);
    grid.addEventListener('pointerenter', pause);
    grid.addEventListener('pointerleave', () => schedule(900));
    grid.addEventListener('focusin', pause);
    grid.addEventListener('focusout', () => schedule(900));
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) pause();
      else schedule(900);
    });
    motionPreference?.addEventListener?.('change', (event) => {
      if (event.matches) pause();
      else schedule(900);
    });
  }

  setupCardSwap(document.querySelector('.visitor-feature-grid'), '.visitor-feature-card');

})();
