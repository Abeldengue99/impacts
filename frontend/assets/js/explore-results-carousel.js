(() => {
  const clean = (value) => (value || '').replace(/\s+/g, ' ').trim().toLocaleLowerCase('pt');
  const visible = (element) => Boolean(element && element.getClientRects().length);
  const tabLabels = ['Tudo', 'Publicações', 'Pessoas', 'Comunidades'];

  function exactHeading(label) {
    return [...document.querySelectorAll('h1,h2,h3,h4,[role="heading"]')]
      .find((element) => visible(element) && clean(element.textContent) === clean(label));
  }

  function findTabs() {
    return [...document.querySelectorAll('body *')]
      .filter((element) => visible(element) && tabLabels.every((label) => clean(element.textContent).includes(clean(label))))
      .sort((a, b) => {
        const ra = a.getBoundingClientRect();
        const rb = b.getBoundingClientRect();
        return ra.width * ra.height - rb.width * rb.height;
      })[0];
  }

  function branch(parent, child) {
    let node = child;
    while (node && node.parentElement !== parent) node = node.parentElement;
    return node && node.parentElement === parent ? node : null;
  }

  function commonPanel(title, tabs) {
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

  function findCarousel() {
    const title = exactHeading('Descobre publicações');
    if (!title) return null;
    for (let node = title.parentElement; node && node !== document.body; node = node.parentElement) {
      const text = clean(node.textContent);
      const hasAction = [...node.querySelectorAll('button,a,[role="button"]')].some((item) => clean(item.textContent).includes('ver publicações'));
      if (text.includes('explora por aqui') && hasAction) return node;
    }
    return null;
  }

  function layoutControls(carousel) {
    const arrows = [...carousel.querySelectorAll('button,[role="button"]')].filter((item) => {
      const label = clean(`${item.textContent} ${item.getAttribute('aria-label') || ''}`);
      return /^(←|→|anterior|seguinte|previous|next|próximo|próxima|slide anterior|slide seguinte)$/.test(label);
    });
    if (arrows.length < 2) return;
    let parent = arrows[0].parentElement;
    while (parent && parent !== carousel && !parent.contains(arrows[1])) parent = parent.parentElement;
    if (parent && parent !== carousel) parent.classList.add('impacta-explore-carousel-controls');

    let copy = [...carousel.children].find((child) => child.contains(exactHeading('Descobre publicações')));
    if (!copy) copy = exactHeading('Descobre publicações')?.parentElement;
    if (copy && copy !== carousel) copy.classList.add('impacta-explore-carousel-copy');
  }

  function mount() {
    const resultsTitle = exactHeading('Resultados');
    const tabs = findTabs();
    if (!resultsTitle || !tabs) {
      document.documentElement.classList.remove('impacta-explore-view');
      document.querySelectorAll('.impacta-explore-results-panel').forEach((item) => item.classList.remove('impacta-explore-results-panel'));
      return;
    }
    const panel = commonPanel(resultsTitle, tabs);
    const carousel = findCarousel();
    if (!panel || !carousel) return;
    document.documentElement.classList.add('impacta-explore-view');
    panel.classList.add('impacta-explore-results-panel');
    carousel.classList.add('impacta-explore-carousel-card');
    layoutControls(carousel);

    const origin = carousel.parentElement;
    const tabsBranch = branch(panel, tabs);
    if (tabsBranch && (carousel.parentElement !== panel || carousel.nextElementSibling !== tabsBranch)) panel.insertBefore(carousel, tabsBranch);
    else if (!tabsBranch && carousel.parentElement !== panel) panel.insertBefore(carousel, panel.firstChild);

    if (origin && origin !== panel && !origin.contains(carousel)) {
      const hasVisibleContent = Boolean((origin.innerText || '').trim() || origin.querySelector('button,a,input,img,video,canvas'));
      if (!hasVisibleContent) origin.hidden = true;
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
