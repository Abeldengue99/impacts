(() => {
  const slides = [
    { eyebrow: 'CONVERSAS', title: 'Fala com a comunidade', text: 'Tira dúvidas, troca ideias e continua a aprender com os teus colegas.', action: 'Nova conversa' },
    { eyebrow: 'PARTILHA', title: 'As ideias crescem em conjunto', text: 'Encontra pessoas com interesses em comum e partilha o que sabes.', action: 'Explorar pessoas' },
    { eyebrow: 'APRENDIZAGEM', title: 'Continua a aprender', text: 'Acompanha conversas, notificações e menções num só lugar.', action: 'Ver mensagens' }
  ];

  const clean = (value) => (value || '').replace(/\s+/g, ' ').trim().toLocaleLowerCase('pt');
  const visible = (element) => Boolean(element && element.getClientRects().length);

  function findByText(selector, expected) {
    return [...document.querySelectorAll(selector)].find((element) =>
      visible(element) && clean(element.textContent) === clean(expected)
    );
  }

  function findTabs() {
    const labels = ['Tudo', 'Mensagens', 'Notificações', 'Menções'];
    return [...document.querySelectorAll('body *')]
      .filter((element) => visible(element) && labels.every((label) => clean(element.textContent).includes(clean(label))))
      .sort((a, b) => {
        const rectA = a.getBoundingClientRect();
        const rectB = b.getBoundingClientRect();
        return rectA.width * rectA.height - rectB.width * rectB.height;
      })[0];
  }

  function branchInside(parent, child) {
    let branch = child;
    while (branch && branch.parentElement !== parent) branch = branch.parentElement;
    return branch && branch.parentElement === parent ? branch : null;
  }

  function findPanel(title, tabs) {
    for (let node = title.parentElement; node && node !== document.body; node = node.parentElement) {
      if (!node.contains(tabs)) continue;
      let titleBranch = title;
      while (titleBranch.parentElement !== node && titleBranch.parentElement) titleBranch = titleBranch.parentElement;
      let tabsBranch = tabs;
      while (tabsBranch.parentElement !== node && tabsBranch.parentElement) tabsBranch = tabsBranch.parentElement;
      if (titleBranch === tabsBranch) return titleBranch;
    }
    return null;
  }

  function findSidebar() {
    const matches = [...document.querySelectorAll('.impacta-sidebar-navigation, aside, nav, [role="navigation"]')]
      .filter((element) => visible(element) && ['início', 'vídeos curtos', 'mensagens'].every((label) => clean(element.textContent).includes(label)));
    return matches.sort((a, b) => {
      const ra = a.getBoundingClientRect();
      const rb = b.getBoundingClientRect();
      return ra.width * ra.height - rb.width * rb.height;
    })[0] || null;
  }

  function directBranch(parent, child) {
    let branch = child;
    while (branch && branch.parentElement !== parent) branch = branch.parentElement;
    return branch && branch.parentElement === parent ? branch : null;
  }

  function findLayoutRoot(sidebar, panel) {
    for (let node = sidebar.parentElement; node && node !== document.body; node = node.parentElement) {
      if (!node.contains(panel) || node.childElementCount > 12) continue;
      const sideBranch = directBranch(node, sidebar);
      const contentBranch = directBranch(node, panel);
      const rect = node.getBoundingClientRect();
      if (sideBranch && contentBranch && sideBranch !== contentBranch && rect.width > 760) {
        return { node, sideBranch, contentBranch };
      }
    }
    return null;
  }

  function makeCarousel() {
    const carousel = document.createElement('section');
    carousel.className = 'impacta-messages-carousel impacta-carousel-ensure';
    carousel.setAttribute('aria-label', 'Destaques de mensagens');
    carousel.innerHTML = `
      <div class="impacta-messages-carousel-copy" aria-live="polite">
        <span class="impacta-messages-carousel-eyebrow"></span>
        <h2 class="impacta-messages-carousel-title"></h2>
        <p class="impacta-messages-carousel-text"></p>
        <button class="impacta-messages-carousel-cta" type="button"></button>
      </div>
      <div class="impacta-messages-carousel-controls">
        <div class="impacta-messages-carousel-dots" aria-label="Selecionar destaque"></div>
        <div class="impacta-messages-carousel-arrows">
          <button type="button" data-carousel-step="-1" aria-label="Destaque anterior">←</button>
          <button type="button" data-carousel-step="1" aria-label="Próximo destaque">→</button>
        </div>
      </div>`;

    let index = 0;
    const eyebrow = carousel.querySelector('.impacta-messages-carousel-eyebrow');
    const title = carousel.querySelector('.impacta-messages-carousel-title');
    const text = carousel.querySelector('.impacta-messages-carousel-text');
    const cta = carousel.querySelector('.impacta-messages-carousel-cta');
    const dots = carousel.querySelector('.impacta-messages-carousel-dots');

    function render() {
      const slide = slides[index];
      eyebrow.textContent = slide.eyebrow;
      title.textContent = slide.title;
      text.textContent = slide.text;
      cta.textContent = slide.action;
      [...dots.children].forEach((dot, dotIndex) => {
        dot.classList.toggle('is-active', dotIndex === index);
        dot.setAttribute('aria-current', dotIndex === index ? 'true' : 'false');
      });
    }

    slides.forEach((slide, dotIndex) => {
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.setAttribute('aria-label', `Mostrar destaque ${dotIndex + 1}: ${slide.title}`);
      dot.addEventListener('click', () => { index = dotIndex; render(); });
      dots.append(dot);
    });
    carousel.querySelectorAll('[data-carousel-step]').forEach((button) => {
      button.addEventListener('click', () => {
        index = (index + Number(button.dataset.carouselStep) + slides.length) % slides.length;
        render();
      });
    });
    cta.addEventListener('click', () => {
      const target = findTabs();
      const newConversation = [...document.querySelectorAll('button, a')].find((element) =>
        visible(element) && clean(element.textContent).includes('nova conversa')
      );
      const explore = [...document.querySelectorAll('button, a, [role="link"]')].find((element) =>
        visible(element) && clean(element.textContent) === 'explorar'
      );
      const notifications = target && [...target.querySelectorAll('[role="tab"], button, a')].find((element) =>
        clean(element.textContent) === 'notificações'
      );
      if (index === 0 && newConversation) newConversation.click();
      else if (index === 1 && explore) explore.click();
      else if (index === 2 && notifications) notifications.click();
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    render();
    return carousel;
  }

  function mount() {
    const title = findByText('h1, h2, h3, [role="heading"]', 'Mensagens');
    const tabs = findTabs();
    if (!title || !tabs) {
      document.documentElement.classList.remove('impacta-messages-view');
      document.querySelectorAll('.impacta-messages-layout-root').forEach((element) => element.classList.remove('impacta-messages-layout-root'));
      document.querySelectorAll('.impacta-messages-sidebar-item').forEach((element) => element.classList.remove('impacta-messages-sidebar-item'));
      document.querySelectorAll('.impacta-messages-content-item').forEach((element) => element.classList.remove('impacta-messages-content-item'));
      document.querySelectorAll('.impacta-messages-panel').forEach((element) => element.classList.remove('impacta-messages-panel'));
      document.querySelectorAll('.impacta-messages-empty-column').forEach((element) => element.classList.remove('impacta-messages-empty-column'));
      return;
    }
    document.documentElement.classList.add('impacta-messages-view');
    const panel = findPanel(title, tabs);
    if (!panel) return;

    let carousel = document.querySelector('.impacta-messages-carousel');
    if (!carousel) carousel = makeCarousel();
    const carouselOrigin = carousel.parentElement;
    carousel.classList.add('impacta-carousel-ensure');
    const branch = branchInside(panel, tabs);
    if (branch) {
      if (carousel.parentElement !== panel || carousel.nextElementSibling !== branch) panel.insertBefore(carousel, branch);
    } else if (carousel.parentElement !== panel) {
      panel.insertBefore(carousel, panel.firstChild);
    }

    panel.classList.add('impacta-messages-panel');
    const sidebar = findSidebar();
    if (!sidebar) return;
    const layout = findLayoutRoot(sidebar, panel);
    if (!layout) return;
    layout.node.classList.add('impacta-messages-layout-root');
    layout.sideBranch.classList.add('impacta-messages-sidebar-item');
    layout.contentBranch.classList.add('impacta-messages-content-item');
    for (const oldParent of [carouselOrigin]) {
      if (!oldParent || oldParent === panel || panel.contains(oldParent)) continue;
      const emptyBranch = directBranch(layout.node, oldParent);
      if (!emptyBranch || emptyBranch === layout.sideBranch || emptyBranch === layout.contentBranch) continue;
      const text = clean(emptyBranch.textContent);
      const hasControls = emptyBranch.querySelector('button, a, input, video, audio, iframe, img');
      if (!text && !hasControls) emptyBranch.classList.add('impacta-messages-empty-column');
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
    attributeFilter: ['class', 'style', 'hidden', 'aria-hidden']
  });
})();
