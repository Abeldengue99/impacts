(function () {
  'use strict';
  const norm = (node) => (node?.textContent || '').replace(/\s+/g, ' ').trim();
  const all = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  let carouselIndex = 0;

  function findTopicCards(root) {
    const candidates = all('a,button,[role="button"],li,div', root).filter((node) => {
      if (node.closest('.post-card, .reel-item, [data-post-id]') || node.querySelector('.post-card, .reel-item, [data-post-id]')) return false;
      const value = norm(node);
      return value.length < 120 && (value.match(/#[\p{L}\d_]+/gu) || []).length === 1;
    });
    const tags = new Set();
    const cards = [];
    candidates.forEach((node) => {
      const tag = (norm(node).match(/#([\p{L}\d_]+)/u) || [])[1];
      if (!tag || tags.has(tag.toLowerCase())) return;
      tags.add(tag.toLowerCase());
      cards.push({ node, tag });
    });
    return cards;
  }

  function makeCarousel() {
    const heading = all('h1,h2,h3,h4').find((node) => /^temas em destaque$/i.test(norm(node)));
    if (!heading) return;
    let section = heading.parentElement;
    let cards = [];
    for (let depth = 0; section && depth < 8; depth += 1, section = section.parentElement) {
      cards = findTopicCards(section);
      if (cards.length >= 3) break;
    }
    if (!section || cards.length < 3) return;
    section.classList.add('impacta-explore-topics-section');
    if (section.dataset.exploreCarousel === 'true') return;
    section.dataset.exploreCarousel = 'true';
    if (!section.querySelector('.impacta-explore-topics-intro')) {
      const intro = document.createElement('p');
      intro.className = 'impacta-explore-topics-intro';
      intro.textContent = 'Descobre os assuntos que estão a gerar conversa na comunidade.';
      heading.insertAdjacentElement('afterend', intro);
    }

    let track = cards[0].node.parentElement;
    while (track && track !== section && !cards.every(({ node }) => track.contains(node))) track = track.parentElement;
    if (!track || track === section || track.contains(heading)) {
      const childTrack = Array.from(section.children).find((child) => !child.contains(heading)
        && cards.every(({ node }) => child === node || child.contains(node)));
      if (childTrack) track = childTrack;
    }
    if (!track || track === section || track.contains(heading)) { section.dataset.exploreCarousel = 'false'; return; }

    const wrapper = document.createElement('div'); wrapper.className = 'impacta-explore-carousel';
    const previous = document.createElement('button'); previous.type = 'button'; previous.className = 'impacta-explore-arrow';
    previous.setAttribute('aria-label', 'Temas anteriores'); previous.textContent = '‹';
    const next = document.createElement('button'); next.type = 'button'; next.className = 'impacta-explore-arrow';
    next.setAttribute('aria-label', 'Temas seguintes'); next.textContent = '›';
    const dots = document.createElement('div'); dots.className = 'impacta-explore-dots';
    const parent = track.parentElement; parent.insertBefore(wrapper, track); wrapper.append(previous, track, next, dots);
    track.classList.add('impacta-explore-track');
    track.setAttribute('aria-label', 'Temas em destaque');
    track.setAttribute('tabindex', '0');
    cards.forEach(({ node, tag }) => {
      node.classList.add('impacta-explore-topic-chip');
      node.dataset.exploreTopic = tag;
      if (!node.matches('a,button,[role="button"]')) { node.setAttribute('role', 'button'); node.tabIndex = 0; }
    });

    const stepSize = () => Math.max(180, Math.min(track.clientWidth * .82, track.clientWidth));
    const maxScroll = () => Math.max(0, track.scrollWidth - track.clientWidth);
    const pageCount = () => Math.max(1, Math.ceil(maxScroll() / Math.max(1, stepSize())) + 1);
    const currentPage = () => Math.min(pageCount() - 1, Math.round(track.scrollLeft / Math.max(1, stepSize())));
    const renderDots = () => {
      const count = pageCount();
      dots.replaceChildren();
      for (let index = 0; index < count; index += 1) {
        const dot = document.createElement('button'); dot.type = 'button'; dot.className = 'impacta-explore-dot';
        dot.setAttribute('aria-label', `Mostrar grupo de temas ${index + 1}`);
        dot.setAttribute('aria-current', String(index === currentPage()));
        dot.addEventListener('click', () => track.scrollTo({ left: Math.min(maxScroll(), index * stepSize()), behavior: 'smooth' }));
        dots.append(dot);
      }
      const canMove = track.scrollWidth > track.clientWidth + 8;
      previous.hidden = next.hidden = !canMove;
      dots.hidden = !canMove;
      update();
    };
    const update = () => {
      carouselIndex = currentPage();
      Array.from(dots.children).forEach((dot, index) => dot.setAttribute('aria-current', String(index === carouselIndex)));
      previous.disabled = track.scrollLeft <= 2;
      next.disabled = track.scrollLeft + track.clientWidth >= track.scrollWidth - 3;
    };
    const move = (direction) => track.scrollTo({ left: Math.max(0, Math.min(maxScroll(), track.scrollLeft + direction * stepSize())), behavior: 'smooth' });
    track.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      move(event.key === 'ArrowRight' ? 1 : -1);
    });
    previous.addEventListener('click', () => move(-1)); next.addEventListener('click', () => move(1));
    track.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', renderDots, { passive: true });
    if ('ResizeObserver' in window) new ResizeObserver(renderDots).observe(track);
    window.requestAnimationFrame(() => {
      renderDots();
      if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        let timer = null;
        const start = () => {
          if (!timer && track.scrollWidth > track.clientWidth + 8) {
            timer = window.setInterval(() => {
              if (track.scrollLeft + track.clientWidth >= track.scrollWidth - 4) track.scrollTo({ left: 0, behavior: 'smooth' });
              else move(1);
            }, 7000);
          }
        };
        const pause = () => { window.clearInterval(timer); timer = null; };
        wrapper.addEventListener('mouseenter', pause); wrapper.addEventListener('mouseleave', start);
        wrapper.addEventListener('focusin', pause); wrapper.addEventListener('focusout', (event) => { if (!wrapper.contains(event.relatedTarget)) start(); });
        document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); else start(); });
        start();
      }
    });
  }

  function apiBase() {
    if (window.ImpactaApi?.base) return String(window.ImpactaApi.base).replace(/\/$/, '');
    const config = window.ImpactaConfig || window.impactaConfig || {};
    const appMount = window.location.pathname.split('/frontend/')[0].replace(/\/$/, '');
    const sameOriginApiBase = `${window.location.origin}${appMount}/api`;
    return String(config.API_BASE_URL || config.API_URL || config.apiBaseUrl || config.apiUrl || window.IMPACTA_API_URL || sameOriginApiBase).replace(/\/$/, '');
  }

  function showTopicResults(tag, data) {
    document.querySelector('.impacta-explore-topic-modal-overlay')?.remove();
    const overlay = document.createElement('div'); overlay.className = 'impacta-explore-topic-modal-overlay';
    const modal = document.createElement('section'); modal.className = 'impacta-explore-topic-modal';
    modal.setAttribute('role', 'dialog'); modal.setAttribute('aria-modal', 'true');
    const header = document.createElement('header'); const title = document.createElement('h2'); title.textContent = `#${tag}`;
    const close = document.createElement('button'); close.type = 'button'; close.textContent = '×'; close.setAttribute('aria-label', 'Fechar');
    header.append(title, close);
    const list = document.createElement('div'); list.className = 'impacta-explore-topic-results';
    let items = Array.isArray(data) ? data : data?.results || data?.items || data?.posts || [];
    if (data && !Array.isArray(data) && Array.isArray(data.posts) && data.posts.length) items = data.posts;
    items = items.filter((item) => !item.type || /post|publication|publicação/i.test(item.type));
    if (!items.length) { const empty = document.createElement('p'); empty.textContent = 'Ainda não há publicações para este tema.'; list.append(empty); }
    items.slice(0, 30).forEach((item) => {
      const card = document.createElement('article'); card.className = 'impacta-explore-topic-result';
      const author = document.createElement('strong'); author.textContent = item.author_name || item.display_name || item.username || 'Publicação';
      const identity = document.createElement('div'); identity.className = 'impacta-explore-topic-result__identity';
      const avatarUrl = item.userAvatarUrl || item.avatarUrl || item.post?.userAvatarUrl || null;
      const avatar = document.createElement(avatarUrl ? 'img' : 'span');
      avatar.className = 'impacta-explore-topic-result__avatar';
      if (avatarUrl) {
        avatar.src = window.ImpactaApi?.mediaUrl?.(avatarUrl) || avatarUrl;
        avatar.alt = '';
        avatar.loading = 'lazy';
      } else {
        avatar.textContent = author.textContent.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || '?';
        avatar.setAttribute('aria-hidden', 'true');
      }
      identity.append(avatar, author);
      const body = document.createElement('p'); body.textContent = item.content || item.body || item.text || item.title || '';
      card.append(identity, body);
      card.addEventListener('click', () => {
        const id = item.post_id || item.id;
        const existing = id && document.querySelector(`[data-post-id="${CSS.escape(String(id))}"]`);
        if (existing) { overlay.remove(); existing.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
        else if (item.url || item.href) window.location.href = item.url || item.href;
      });
      list.append(card);
    });
    const dismiss = () => overlay.remove(); close.addEventListener('click', dismiss);
    overlay.addEventListener('click', (event) => { if (event.target === overlay) dismiss(); });
    modal.append(header, list); overlay.append(modal); document.body.append(overlay); close.focus();
  }

  async function openTopic(tag) {
    if (typeof window.impactaOpenCommunityTopic === 'function') { window.impactaOpenCommunityTopic(tag); return; }
    const api = window.ImpactaApi || window.impactaApi || {};
    try {
      const data = typeof api.search === 'function'
        ? await api.search(`#${tag}`)
        : await fetch(`${apiBase()}/search?q=${encodeURIComponent(`#${tag}`)}`, { credentials: 'include', headers: { Accept: 'application/json' } }).then((response) => {
          if (!response.ok) throw new Error('Não foi possível pesquisar este tema.');
          return response.json();
        });
      showTopicResults(tag, data);
    } catch (_) {
      const app = window.ImpactaApp;
      if (app && typeof app._navigate === 'function') app._navigate('explore', { query: `#${tag}`, q: `#${tag}`, searchQuery: `#${tag}`, force: true });
    }
  }

  function bindTopicClicks() {
    if (window.__impactaExploreTopicClickBound) return;
    window.__impactaExploreTopicClickBound = true;
    document.addEventListener('click', (event) => {
      const chip = event.target.closest?.('.impacta-explore-topic-chip');
      if (!chip || chip.closest('.post-card, .reel-item, [data-post-id]')) return;
      event.preventDefault(); event.stopImmediatePropagation(); openTopic(chip.dataset.exploreTopic);
    }, true);
    document.addEventListener('keydown', (event) => {
      const chip = event.target.closest?.('.impacta-explore-topic-chip');
      if (chip && !chip.closest('.post-card, .reel-item, [data-post-id]') && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); openTopic(chip.dataset.exploreTopic); }
    }, true);
  }

  function organizeExplore() {
    const search = all('input').find((input) => /pesquisar temas, pessoas e comunidades/i.test(input.placeholder || ''));
    const topicsHeading = all('h1,h2,h3,h4').find((node) => /^temas em destaque$/i.test(norm(node)));
    if (topicsHeading) {
      let header = topicsHeading.parentElement;
      for (let depth = 0; header && depth < 8; depth += 1, header = header.parentElement) {
        if (search && header.contains(search)) { header.classList.add('impacta-explore-search-header'); break; }
      }
    }
    const postsHeading = all('h1,h2,h3,h4').find((node) => /^publicações$/i.test(norm(node)));
    postsHeading?.classList.add('impacta-explore-posts-heading');
  }

  function run() { organizeExplore(); makeCarousel(); bindTopicClicks(); }
  run();
  new MutationObserver(run).observe(document.documentElement, { childList: true, subtree: true });
})();
