/* Navegação móvel compacta: quatro destinos fixos e um menu para as restantes opções. */
(function () {
  'use strict';

  const mobile = window.matchMedia('(max-width: 760px)');
  let observer;
  let menuSequence = 0;

  function getMenuPanel(wrapper) {
    if (!wrapper) return null;
    return wrapper.querySelector('.mobile-more__panel')
      || (wrapper.id ? document.getElementById(`${wrapper.id}-panel`) : null);
  }

  function ensureMoreBackdrop() {
    let backdrop = document.querySelector('.mobile-more__backdrop');
    if (!backdrop) {
      backdrop = document.createElement('div');
      backdrop.className = 'mobile-more__backdrop';
      backdrop.hidden = true;
      backdrop.setAttribute('aria-hidden', 'true');
      backdrop.addEventListener('click', closeMoreMenus);
      document.body.appendChild(backdrop);
    }
    return backdrop;
  }

  function closeMoreMenus() {
    document.querySelectorAll('.mobile-more').forEach((wrapper) => {
      const panel = getMenuPanel(wrapper);
      if (panel) {
        panel.hidden = true;
        if (panel.parentElement !== wrapper) wrapper.appendChild(panel);
      }
      wrapper.querySelector('.mobile-more__trigger')?.setAttribute('aria-expanded', 'false');
    });
    const backdrop = document.querySelector('.mobile-more__backdrop');
    if (backdrop) backdrop.hidden = true;
    document.body.classList.remove('mobile-more-open');
  }

  function setMoreMenuOpen(wrapper, open) {
    const panel = getMenuPanel(wrapper);
    const trigger = wrapper.querySelector('.mobile-more__trigger');
    if (!panel || !trigger) return;
    if (open) {
      if (panel.parentElement !== document.body) document.body.appendChild(panel);
      panel.dataset.mobileMoreOwner = wrapper.id;
    } else if (panel.parentElement !== wrapper) {
      wrapper.appendChild(panel);
    }
    panel.hidden = !open;
    trigger.setAttribute('aria-expanded', String(open));
    ensureMoreBackdrop().hidden = !open;
    document.body.classList.toggle('mobile-more-open', open);
    if (open) window.requestAnimationFrame(() => panel.querySelector('[role="menuitem"]')?.focus({ preventScroll: true }));
  }

  function isMobileBottomNav(element) {
    if (!(element instanceof HTMLElement)) return false;
    const rect = element.getBoundingClientRect();
    const style = window.getComputedStyle(element);
    const buttons = element.querySelectorAll('a,button,[role="button"]');
    return buttons.length >= 5 && rect.width > 220 && rect.bottom >= window.innerHeight - 110 &&
      (style.position === 'fixed' || style.position === 'sticky' || element.matches('[data-bottom-nav],.bottom-nav,.mobile-nav,.app-bottom-nav'));
  }

  function navKey(item) {
    const values = [item.dataset.nav, item.dataset.action, item.getAttribute('aria-label'), item.title, item.textContent]
      .filter(Boolean).join(' ').toLocaleLowerCase();
    if (/home|in[ií]cio|feed/.test(values)) return 'home';
    if (/explor|discover|pesquis|search/.test(values)) return 'explore';
    if (/public|post|create|criar|partilhar/.test(values)) return 'publish';
    if (/perfil|profile|conta/.test(values)) return 'profile';
    return '';
  }

  function itemLabel(item) {
    return item.getAttribute('aria-label') || item.title ||
      item.querySelector('[data-label],.nav-item__label,.nav-item__text')?.textContent?.trim() ||
      item.innerText?.trim() || item.textContent.trim() || 'Abrir';
  }

  function ensureMenu(nav, extras) {
    let wrapper = nav.querySelector(':scope > .mobile-more');
    if (!wrapper) {
      wrapper = document.createElement('div');
      wrapper.className = 'mobile-more';
      wrapper.id = `mobile-more-${++menuSequence}`;
      wrapper.innerHTML = `<button type="button" class="mobile-more__trigger" aria-expanded="false"><span class="mobile-more__dots" aria-hidden="true">•••</span><span>Mais</span></button><div class="mobile-more__panel" hidden role="menu"></div>`;
      nav.appendChild(wrapper);
      wrapper.querySelector('.mobile-more__trigger').addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        const panel = getMenuPanel(wrapper);
        const open = panel.hidden;
        setMoreMenuOpen(wrapper, open);
      });
    }
    if (!wrapper.id) wrapper.id = `mobile-more-${++menuSequence}`;
    const panel = getMenuPanel(wrapper);
    if (panel && !panel.id) panel.id = `${wrapper.id}-panel`;
    wrapper.querySelector('.mobile-more__trigger')?.setAttribute('aria-controls', `${wrapper.id}-panel`);
    const signature = extras.map((item) => `${item.dataset.nav || ''}:${item.dataset.action || ''}:${itemLabel(item)}`).join('|');
    if (wrapper.dataset.menuSignature === signature) return;
    const supplementalItems = [...panel.querySelectorAll('[data-mobile-more-proxy]')];
    wrapper.dataset.menuSignature = signature;
    panel.replaceChildren();
    extras.forEach((item) => {
      const proxy = document.createElement('button');
      proxy.type = 'button';
      proxy.setAttribute('role', 'menuitem');
      proxy.className = 'mobile-more__item';
      if (item.dataset.nav) proxy.dataset.nav = item.dataset.nav;
      if (item.dataset.action) proxy.dataset.action = item.dataset.action;
      proxy.textContent = itemLabel(item);
      proxy.addEventListener('click', () => {
        setMoreMenuOpen(wrapper, false);
        item.click();
      });
      panel.appendChild(proxy);
    });
    supplementalItems.forEach((item) => panel.appendChild(item));
  }

  function ensureMoreShortcuts(nav) {
    const wrapper = nav.querySelector(':scope > .mobile-more');
    const panel = getMenuPanel(wrapper);
    const trigger = wrapper?.querySelector('.mobile-more__trigger');
    if (!panel || !trigger) return;

    const addShortcut = (key, label, source, onActivate) => {
      let shortcut = panel.querySelector(`[data-mobile-more-proxy="${key}"]`);
      if (!shortcut) {
        shortcut = document.createElement('button');
        shortcut.type = 'button';
        shortcut.setAttribute('role', 'menuitem');
        shortcut.className = 'mobile-more__item';
        shortcut.dataset.mobileMoreProxy = key;
        panel.appendChild(shortcut);
      }
      if (shortcut.textContent !== label) shortcut.textContent = label;
      shortcut.hidden = false;
      shortcut.removeAttribute('hidden');
      shortcut.classList.remove('mobile-profile-logout-hidden');
      shortcut.removeAttribute('data-mobile-profile-logout-hidden');
      shortcut.onclick = () => {
        setMoreMenuOpen(wrapper, false);
        if (source) source.click();
        else onActivate?.();
      };
    };

    const footerToggle = document.getElementById('impacta-footer-show');
    if (footerToggle) {
      const footerLabel = footerToggle.querySelector('[data-i18n="auth.footerShow"]')?.textContent?.trim()
        || footerToggle.textContent.trim()
        || 'Mostrar rodapé';
      addShortcut('show-footer', footerLabel, footerToggle);
      syncFooterShortcut();
    }

    const library = document.querySelector('.feed-library-shortcut[data-material-action="library"]')
      || document.querySelector('[data-material-action="library"]');
    if (library) {
      library.hidden = true;
      library.dataset.mobileMoreSource = 'offline-library';
      addShortcut('offline-library', 'Biblioteca offline', library);
    }

    const destinationLabels = {
      discover: 'Explorar',
      games: 'Jogos educativos',
      jobs: 'Vagas e estágios',
      reels: 'Vídeos curtos',
      communities: 'Comunidades de estudantes',
      inbox: 'Mensagens',
      profile: 'Perfil',
      admin: 'Área de administração',
    };
    const destinations = [...document.querySelectorAll('.desktop-menu-list [data-nav], .desktop-user-pill[data-nav], [data-nav="admin"]')];
    destinations.forEach((source) => {
      const key = source.dataset.nav;
      if (!destinationLabels[key]) return;
      const alreadyListed = [...panel.querySelectorAll('.mobile-more__item')]
        .some((item) => item.dataset.nav === key || item.dataset.mobileMoreProxy === key);
      if (alreadyListed) return;
      const proxyKey = `destination-${key}`;
      let shortcut = panel.querySelector(`[data-mobile-more-proxy="${proxyKey}"]`);
      if (!shortcut) {
        shortcut = document.createElement('button');
        shortcut.type = 'button';
        shortcut.setAttribute('role', 'menuitem');
        shortcut.className = 'mobile-more__item';
        shortcut.dataset.mobileMoreProxy = proxyKey;
        shortcut.dataset.nav = key;
        panel.appendChild(shortcut);
      }
      if (key === 'inbox') {
        let label = shortcut.querySelector('[data-mobile-more-label]');
        if (!label) {
          shortcut.replaceChildren();
          label = document.createElement('span');
          label.dataset.mobileMoreLabel = '';
          shortcut.appendChild(label);
        }
        label.textContent = destinationLabels[key];
        const count = window.ImpactaApp?._unreadMessagesCount?.() || 0;
        let badge = shortcut.querySelector('.mobile-more__badge');
        if (count && !badge) {
          badge = document.createElement('span');
          badge.className = 'mobile-more__badge';
          shortcut.appendChild(badge);
        }
        if (badge) {
          badge.textContent = count > 99 ? '99+' : String(count);
          if (!count) badge.remove();
        }
      } else if (shortcut.textContent !== destinationLabels[key]) {
        shortcut.textContent = destinationLabels[key];
      }
      shortcut.onclick = () => {
        setMoreMenuOpen(wrapper, false);
        source.click();
      };
    });

    addShortcut('logout', 'Terminar sess\u00e3o', null, () => {
      const app = window.ImpactaApp;
      if (typeof app?.openLogoutModal === 'function') {
        app.openLogoutModal();
        return;
      }
      const logout = document.querySelector('[data-ctx-action="logout"]')
        || document.querySelector('[data-mobile-logout-button]');
      if (logout) {
        logout.click();
        return;
      }
      window.Toast?.error('N\u00e3o foi poss\u00edvel abrir a confirma\u00e7\u00e3o de sa\u00edda. Atualiza a p\u00e1gina e tenta novamente.');
    });
  }

  function syncFooterShortcut() {
    const source = document.getElementById('impacta-footer-show');
    const shortcut = document.querySelector('.mobile-more__item[data-mobile-more-proxy="show-footer"]');
    if (!source || !shortcut) return;
    shortcut.hidden = source.hidden;
    const label = source.querySelector('[data-i18n="auth.footerShow"]')?.textContent?.trim()
      || source.textContent.trim()
      || 'Mostrar rodapé';
    if (shortcut.textContent !== label) shortcut.textContent = label;
  }

  function ensurePublishShortcut(nav, original) {
    let shortcut = nav.querySelector(':scope > .mobile-publish-shortcut');
    if (!shortcut) {
      shortcut = document.createElement('button');
      shortcut.type = 'button';
      shortcut.className = 'mobile-publish-shortcut';
      shortcut.setAttribute('aria-label', 'Publicar');
      shortcut.innerHTML = '<span class="mobile-publish-shortcut__plus" aria-hidden="true">+</span><span class="mobile-publish-shortcut__label">Publicar</span>';
      nav.appendChild(shortcut);
    }
    shortcut.onclick = () => original.click();
  }

  document.addEventListener('click', (event) => {
    if (event.target.closest?.('.mobile-more__backdrop, .mobile-more, .mobile-more__panel')) return;
    closeMoreMenus();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !document.querySelector('.mobile-more__panel:not([hidden])')) return;
    closeMoreMenus();
    document.querySelector('.mobile-more__trigger')?.focus({ preventScroll: true });
  });

  function compactNavigation() {
    if (!mobile.matches) {
      closeMoreMenus();
      document.querySelector('.mobile-more__backdrop')?.remove();
    document.querySelectorAll('[data-mobile-profile-menu-hidden]').forEach((item) => {
      item.hidden = false;
      item.removeAttribute('data-mobile-profile-menu-hidden');
    });
      document.querySelectorAll('.mobile-more').forEach((item) => item.remove());
      document.querySelectorAll('.mobile-publish-shortcut').forEach((item) => item.remove());
      document.querySelectorAll('[data-mobile-nav-hidden]').forEach((item) => {
        item.hidden = false;
        item.removeAttribute('data-mobile-nav-hidden');
      });
      document.querySelectorAll('[data-mobile-more-source="offline-library"]').forEach((item) => {
        item.hidden = false;
        item.removeAttribute('data-mobile-more-source');
      });
      return;
    }
    const nav = [...document.querySelectorAll('nav,[data-bottom-nav],.bottom-nav,.mobile-nav,.app-bottom-nav')].find(isMobileBottomNav);
    if (!nav) return;
    const items = [...nav.querySelectorAll('a,button,[role="button"]')]
      .filter((item) => !item.closest('.mobile-more') && !item.matches('.mobile-publish-shortcut'));
    const keep = new Set();
    for (const wanted of ['home', 'explore']) {
      const item = items.find((candidate) => navKey(candidate) === wanted && !keep.has(candidate));
      if (item) keep.add(item);
    }
    const publishItem = items.find((candidate) => navKey(candidate) === 'publish');
    const otherButtons = [...document.querySelectorAll('button,[role="button"]')].filter((item) => {
      if (nav.contains(item) || item.closest('header, [role="dialog"], .modal-overlay, aside, [class*="sidebar"], [class*="drawer"], [class*="menu"]')) return false;
      const label = `${item.textContent} ${item.getAttribute('aria-label') || ''} ${item.title || ''}`.toLocaleLowerCase();
      return /defini[cç][aã]o|settings|preferences/.test(label) && item.getBoundingClientRect().width > 0;
    });
    const extras = items.filter((item) => !keep.has(item) && item !== publishItem);
    const exploreItem = items.find((item) => navKey(item) === 'explore');
    if (exploreItem && !extras.includes(exploreItem)) extras.unshift(exploreItem);
    const sidebarDestinations = [...document.querySelectorAll('.desktop-menu-list [data-nav], .desktop-user-pill[data-nav], [data-nav="admin"]')];
    sidebarDestinations.forEach((item) => {
      if (!['discover', 'jobs', 'reels', 'communities', 'inbox', 'profile', 'admin'].includes(item.dataset.nav)) return;
      if (!extras.some((extra) => extra.dataset.nav === item.dataset.nav)) extras.push(item);
    });
    otherButtons.forEach((item) => {
      item.dataset.mobileNavHidden = '';
      item.hidden = true;
      extras.push(item);
    });
    items.forEach((item) => {
      const show = keep.has(item);
      item.hidden = !show;
      if (!show) item.dataset.mobileNavHidden = '';
      else item.removeAttribute('data-mobile-nav-hidden');
    });
    if (publishItem) ensurePublishShortcut(nav, publishItem);
    ensureMenu(nav, extras);
    ensureMoreShortcuts(nav);
  }

(() => {
  if (window.__impactaTextExpansionInstalled) return;
  window.__impactaTextExpansionInstalled = true;

  const css = document.createElement('style');
  css.textContent = `
    .impacta-text-expander-content { display:-webkit-box!important; -webkit-box-orient:vertical!important; -webkit-line-clamp:3!important; overflow:hidden!important; overflow-wrap:anywhere; }
    .impacta-text-expander-content.is-expanded { display:block!important; -webkit-line-clamp:unset!important; overflow:visible!important; }
    .impacta-text-expander-toggle { display:inline-flex; align-items:center; min-height:30px; margin:4px 0 0; padding:2px 0; border:0; border-radius:6px; background:transparent; color:#5746df; font:inherit; font-size:.88em; font-weight:700; line-height:1.25; cursor:pointer; }
    .impacta-text-expander-toggle:hover { color:#392bb7; text-decoration:underline; }
    .impacta-text-expander-toggle:focus-visible { outline:2px solid #7564ff; outline-offset:2px; }
    @media (max-width:760px) { .impacta-search-hero-room { padding-top:28px !important; box-sizing:border-box !important; } }
  `;
  document.head.appendChild(css);

  const selector = 'p,.community-card__members,[class*="description"],[class*="post-text"],[class*="post__text"],[class*="post-content"],[class*="post__content"],[class*="post-body"],[class*="publication-text"],[data-post-content],[data-community-description]';
  function addExpander(element) {
    if (element.closest('.create-post-hashtag-guide')) return;
    if (element.dataset.impactaExpandable === 'true' || element.querySelector('button,input,video,audio,figure')) return;
    const text = (element.innerText || element.textContent || '').replace(/\s+/g, ' ').trim();
    const community = element.closest('[class*="community"]');
    const post = element.closest('article,[data-post-id],[class*="post"],[class*="publication"]');
    const communityOrFeedPage = Boolean(document.querySelector('.community-hero-carousel,[class*="feed-page"],[class*="community-list"]'))
      || /as minhas comunidades|comunidades disponíveis/i.test(document.body?.innerText || '');
    if ((!community && !post && !communityOrFeedPage) || community?.classList.contains('community-hero-carousel')) return;
    if (text.length < (community || !post ? 120 : 170)) return;

    element.dataset.impactaExpandable = 'true';
    element.classList.add('impacta-text-expander-content');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'impacta-text-expander-toggle';
    button.textContent = 'Ver mais';
    button.setAttribute('aria-expanded', 'false');
    button.addEventListener('click', () => {
      const expanded = element.classList.toggle('is-expanded');
      button.textContent = expanded ? 'Ver menos' : 'Ver mais';
      button.setAttribute('aria-expanded', String(expanded));
    });
    const postCard = element.closest('.post-card, article[data-post-id], [data-post-id]');
    const hashtagRow = postCard?.querySelector(':scope > [data-post-hashtags], :scope > .post-card__hashtags');
    const hashtagFollowsContent = Boolean(hashtagRow && (element.compareDocumentPosition(hashtagRow) & Node.DOCUMENT_POSITION_FOLLOWING));
    (hashtagFollowsContent ? hashtagRow : element).insertAdjacentElement('afterend', button);
  }
  function scan(root = document) {
    if (root.nodeType === Node.ELEMENT_NODE && root.matches?.(selector)) addExpander(root);
    root.querySelectorAll?.(selector).forEach(addExpander);
  }
  function adjustSearchHero(root = document) {
    if (!window.matchMedia('(max-width: 760px)').matches) return;
    const headingSelector = 'h1,h2,h3,[role="heading"]';
    const headings = [
      ...(root.nodeType === Node.ELEMENT_NODE && root.matches?.(headingSelector) ? [root] : []),
      ...(root.querySelectorAll?.(headingSelector) || [])
    ];
    headings.forEach((heading) => {
      if (!/descobre publicações/i.test((heading.innerText || heading.textContent || '').trim())) return;
      if (heading.closest('.impacta-search-hero-room')) return;
      let card = heading.closest('[class*="hero"],[class*="carousel"]');
      if (!card) {
        let parent = heading.parentElement;
        while (parent && parent !== document.body) {
          const box = parent.getBoundingClientRect();
          if (box.width >= window.innerWidth * 0.7 && box.height >= 120) { card = parent; break; }
          parent = parent.parentElement;
        }
      }
      card?.classList.add('impacta-search-hero-room');
    });
  }
  function start() {
    scan();
    adjustSearchHero();
    new MutationObserver((records) => records.forEach((record) => record.addedNodes.forEach((node) => {
      if (node.nodeType === Node.ELEMENT_NODE) {
        scan(node);
        adjustSearchHero(node);
      }
    }))).observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else if (document.body) start();
})();

function compactCommunityHero() {
    if (!mobile.matches) {
      document.querySelectorAll('.mobile-hero-compact').forEach((item) => item.classList.remove('mobile-hero-compact'));
      document.querySelectorAll('[data-mobile-hero-height]').forEach((item) => {
        const values = item.dataset.mobileHeroHeight.split('|');
        ['height', 'min-height', 'max-height'].forEach((property, index) => {
          if (values[index]) item.style.setProperty(property, values[index]);
          else item.style.removeProperty(property);
        });
        delete item.dataset.mobileHeroHeight;
      });
      return;
    }
    const heading = [...document.querySelectorAll('h1,h2,h3')].find((item) => /a tua comunidade|your community|ta communaut[eé]/i.test(item.textContent.trim()));
    if (!heading) return;
    const target = heading.closest('.community-hero-carousel');
    if (!target) return;
    if (!target.dataset.mobileHeroHeight) {
      target.dataset.mobileHeroHeight = ['height', 'min-height', 'max-height']
        .map((property) => target.style.getPropertyValue(property)).join('|');
    }
    target.classList.add('mobile-hero-compact');
    target.style.setProperty('height', 'auto', 'important');
    target.style.setProperty('min-height', '0', 'important');
    target.style.setProperty('max-height', 'none', 'important');
  }

  function tidyProfileDock() {
    if (mobile.matches) {
      document.querySelectorAll('button, a, [role="button"], [data-ctx-action="logout"], [data-mobile-logout-button]')
        .forEach((item) => {
          if (item.closest('.mobile-more, .mobile-more__panel, .modal-overlay') || item.matches('.mobile-more__item[data-mobile-more-proxy="logout"]') || item.hasAttribute('data-mobile-profile-logout-hidden')) return;
          const label = (item.innerText || item.textContent || '')
            .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            .replace(/[^\p{L}\p{N}]+/gu, ' ').trim().toLocaleLowerCase();
          if (!/^(?:terminar sessao|sair|log\s?out|logout)$/.test(label)) return;
          item.hidden = true;
          item.classList.add('mobile-profile-logout-hidden');
          item.setAttribute('data-mobile-profile-logout-hidden', '');
      });
    } else {
      document.querySelectorAll('[data-mobile-profile-logout-hidden]').forEach((item) => {
        item.hidden = false;
        item.classList.remove('mobile-profile-logout-hidden');
        item.removeAttribute('data-mobile-profile-logout-hidden');
      });
    }

    const styleId = 'impacta-mobile-community-layout-style';
    if (!document.getElementById(styleId)) {
      const style = document.createElement('style');
      style.id = styleId;
      style.textContent = '@media (max-width: 760px) { .impacta-mobile-composer-hidden { display: none !important; } }';
      document.head.appendChild(style);
    }

    if (!mobile.matches) {
      document.querySelectorAll('.impacta-mobile-composer-hidden').forEach((item) => {
        item.classList.remove('impacta-mobile-composer-hidden');
        item.removeAttribute('aria-hidden');
      });
      document.querySelectorAll('.mobile-profile-dock').forEach((item) => item.classList.remove('mobile-profile-dock'));
      document.querySelectorAll('[data-mobile-profile-settings-hidden],[data-mobile-profile-menu-hidden]').forEach((item) => {
        item.hidden = false;
        item.removeAttribute('data-mobile-profile-settings-hidden');
        item.removeAttribute('data-mobile-profile-menu-hidden');
      });
      document.querySelectorAll('[data-mobile-logout-button]').forEach((item) => item.remove());
      return;
    }

    const pattern = /escreve uma publica[cç][aã]o para a comunidade/i;
    const composerText = [...document.querySelectorAll('textarea,input,[contenteditable="true"],[placeholder],[aria-label]')]
      .find((item) => pattern.test(item.getAttribute('placeholder') || item.getAttribute('aria-label') || ''))
      || [...document.querySelectorAll('p,span,div')].find((item) => item.children.length === 0 && pattern.test(item.textContent || ''));
    if (!composerText) return;

    let current = composerText;
    for (let depth = 0; depth < 8 && current; depth += 1, current = current.parentElement) {
      const box = current.getBoundingClientRect();
      if (box.width > 260 && box.height > 0 && box.height < 240 && current.querySelector('img') && current.querySelector('button,[role="button"]')) {
        current.classList.add('impacta-mobile-composer-hidden');
        current.setAttribute('aria-hidden', 'true');
        break;
      }
    }
  }
  function refresh() {
    compactNavigation();
    compactCommunityHero();
    tidyProfileDock();
  }

  mobile.addEventListener?.('change', refresh);
  window.addEventListener('impacta:footer-toggle-state', syncFooterShortcut);
  window.addEventListener('impacta:langchange', syncFooterShortcut);
  window.addEventListener('resize', refresh, { passive: true });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', refresh, { once: true });
  else refresh();
  observer = new MutationObserver(refresh);
  observer.observe(document.documentElement, { childList: true, subtree: true });
})();
