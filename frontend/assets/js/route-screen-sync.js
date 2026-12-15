/* Mantém a opção seleccionada no menu sincronizada com o ecrã central visível. */
(function () {
  'use strict';

  const routeByLabel = new Map([
    ['inicio', 'home'], ['explorar', 'discover'], ['vídeos curtos', 'reels'],
    ['videos curtos', 'reels'], ['comunidades de estudantes', 'communities'],
    ['comunidades', 'communities'], ['mensagens', 'inbox']
  ]);
  const aliases = {
    home: ['home', 'inicio', 'feed'],
    discover: ['discover'],
    explore: ['search', 'explore', 'explorar'],
    reels: ['reels', 'video', 'videos', 'short'],
    communities: ['communit', 'comunidade', 'grupos'],
    inbox: ['inbox', 'message', 'mensagem', 'chat']
  };
  const normalize = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const pageNodes = () => Array.from(document.querySelectorAll('.pages-container > .page[id], .app-shell > .page[id]'));

  function routeFromControl(control) {
    const explicit = normalize([control.getAttribute('data-page'), control.getAttribute('data-route'), control.getAttribute('href'), control.id].filter(Boolean).join(' '));
    for (const [route, keys] of Object.entries(aliases)) if (keys.some(key => explicit.includes(key))) return route;
    const label = normalize(control.innerText || control.textContent).replace(/\s+/g, ' ');
    return routeByLabel.get(label) || Array.from(routeByLabel.entries()).find(([name]) => label.startsWith(name))?.[1] || null;
  }

  function pageForRoute(route) {
    const keys = aliases[route] || [];
    const pages = pageNodes();
    const activeMatch = pages.find(page => page.classList.contains('active') && keys.some(key => normalize(page.id).includes(key)));
    if (activeMatch) return activeMatch;
    for (const key of keys) {
      const match = pages.find(page => normalize(page.id).includes(key));
      if (match) return match;
    }
    return null;
  }

  function hideExploreHero(isReels) {
    document.querySelectorAll('.impacta-route-explore-hero-hidden').forEach(node => {
      node.classList.remove('impacta-route-explore-hero-hidden');
    });
    if (!isReels) return;
    const candidates = Array.from(document.querySelectorAll('.app-shell *'))
      .filter(node => node.children.length < 8 && normalize(node.textContent).includes('explora por aqui'))
      .map(node => ({ node, rect: node.getBoundingClientRect() }))
      .filter(item => item.rect.width >= 320 && item.rect.height >= 180)
      .sort((a, b) => a.rect.width * a.rect.height - b.rect.width * b.rect.height);
    candidates[0]?.node.classList.add('impacta-route-explore-hero-hidden');
  }

  function hideBackButtons() {
    const scopes = new Set([
      ...document.querySelectorAll('.pages-container .page.active[id], .app-shell > .page.active[id]'),
      document.querySelector('.app-shell')
    ].filter(Boolean));
    scopes.forEach(page => {
      const pageRect = page.getBoundingClientRect();
      page.querySelectorAll('button, a, [role="button"]').forEach(control => {
        const identity = normalize([
          control.getAttribute('aria-label'), control.getAttribute('title'),
          control.getAttribute('data-action'), control.className, control.textContent
        ].filter(Boolean).join(' '));
        const namedBack = /\b(voltar|retornar|retroceder|back|go back)\b/.test(identity) || /(?:^|\s)(?:back|voltar)(?:-button|\s|$)/.test(identity);
        const rect = control.getBoundingClientRect();
        const text = normalize(control.innerText || control.textContent).replace(/[←↶‹⟵]/g, '').trim();
        const iconOnlyTopLeft = !text && !!control.querySelector('svg, img, i, [class*="icon"]') &&
          rect.width >= 34 && rect.width <= 84 && rect.height >= 34 && rect.height <= 84 &&
          rect.top >= pageRect.top - 2 && rect.top <= pageRect.top + 105 &&
          rect.left >= pageRect.left - 2 && rect.left <= pageRect.left + 135;
        if (namedBack || iconOnlyTopLeft) control.classList.add('impacta-back-control-hidden');
      });
    });
  }

  function syncRoute(route, preferredPage = null) {
    const pages = pageNodes();
    if (!pages.length) return;
    const target = route ? pageForRoute(route) : null;
    const active = pages.filter(page => page.classList.contains('active'));
    const current = target || (preferredPage?.classList.contains('active') ? preferredPage : null) || active.at(-1) || pages[0];
    if (target) {
      pages.forEach(page => {
        page.classList.toggle('active', page === target);
        page.setAttribute('aria-hidden', page === target ? 'false' : 'true');
      });
    } else if (active.length > 1) {
      const keep = preferredPage && active.includes(preferredPage) ? preferredPage : active.at(-1);
      active.filter(page => page !== keep).forEach(page => {
        page.classList.remove('active');
        page.setAttribute('aria-hidden', 'true');
      });
      keep.setAttribute('aria-hidden', 'false');
    }
    const id = normalize(current.id);
    const isReels = route === 'reels' || id.includes('reel') || id.includes('video');
    document.documentElement.classList.toggle('impacta-reels-view', isReels);
    document.documentElement.classList.toggle('impacta-explore-view', route === 'discover' || route === 'explore' || id.includes('explor') || id.includes('search'));
    hideExploreHero(isReels);
    hideBackButtons();
    window.dispatchEvent(new CustomEvent('impacta:screenchange', { detail: { page: current.id } }));
  }

  function installRouteStyles() {
    if (document.getElementById('impacta-route-screen-sync-styles')) return;
    const style = document.createElement('style');
    style.id = 'impacta-route-screen-sync-styles';
    style.textContent = `
      .pages-container .page[id]:not(.active) { display: none !important; }
      .pages-container .page[id].active { box-sizing: border-box; width: 100%; min-width: 0; max-width: none; height: auto; min-height: 0; }
      .impacta-route-explore-hero-hidden { display: none !important; }
      .impacta-back-control-hidden { display: none !important; }
      .impacta-help-details { margin-top: 12px; padding-top: 12px; border-top: 1px solid #eeeaff; color: #716d8e; line-height: 1.65; }
      .impacta-help-details summary { color: #604be8; font-weight: 700; cursor: pointer; }
      .impacta-help-details p { margin: 10px 0 0; }
      .impacta-help-center-modal { box-sizing: border-box !important; width: min(var(--impacta-center-feed-width, 100%), calc(100vw - 32px)) !important; height: min(var(--impacta-center-feed-height, calc(100dvh - 32px)), calc(100dvh - 32px)) !important; max-width: none !important; max-height: none !important; margin: auto !important; overflow: auto !important; border-radius: 28px !important; }
      .impacta-compact-dialog, .modal-overlay > .bottom-sheet.impacta-compact-dialog { box-sizing: border-box !important; width: min(520px, calc(100vw - 32px)) !important; min-width: 0 !important; height: auto !important; min-height: 0 !important; max-height: min(80dvh, 680px) !important; max-width: calc(100vw - 32px) !important; margin: auto !important; overflow: auto !important; align-self: center !important; justify-self: center !important; }
      @media (min-width: 1024px) {
      .desktop-layout-wrapper {
        grid-template-columns: minmax(240px, 280px) minmax(0, 1fr) minmax(280px, 340px) !important;
        grid-template-areas: none !important;
        align-items: start !important;
        height: auto !important;
        min-height: 100dvh !important;
        overflow: visible !important;
      }
      .desktop-layout-wrapper > .desktop-left-col {
        grid-column: 1 !important;
        grid-area: auto !important;
        align-self: start !important;
        position: sticky !important;
        top: 20px !important;
        height: fit-content !important;
        max-height: none !important;
        overflow: visible !important;
      }
      .desktop-layout-wrapper > .app-shell {
        grid-column: 2 !important;
        grid-area: auto !important;
        width: 100% !important;
        min-width: 0 !important;
        height: auto !important;
        min-height: calc(100dvh - 40px) !important;
        max-height: none !important;
        overflow: visible !important;
      }
      .desktop-layout-wrapper > .desktop-right-col {
        grid-column: 3 !important;
        grid-area: auto !important;
        align-self: start !important;
        position: sticky !important;
        top: 24px !important;
        height: fit-content !important;
        max-height: none !important;
        overflow: visible !important;
      }
      .desktop-layout-wrapper > .app-shell > .pages-container {
        flex: 0 0 auto !important;
        height: auto !important;
        min-height: 0 !important;
        max-height: none !important;
        overflow: visible !important;
      }
      .desktop-layout-wrapper > .app-shell > .pages-container > .page.active {
        height: auto !important;
        min-height: 0 !important;
        max-height: none !important;
        overflow: visible !important;
      }
      html.impacta-reels-view,
      html.impacta-reels-view body {
        height: auto !important;
        min-height: 100dvh !important;
        overflow-x: clip !important;
        overflow-y: auto !important;
      }
      }
    `;
    document.head.appendChild(style);
  }

  function normalizeCompactDialogs() {
    const compactTitles = ['nova conversa', 'escolhe o idioma'];
    Array.from(document.querySelectorAll('h1, h2, h3')).forEach(heading => {
      if (!compactTitles.some(title => normalize(heading.textContent).includes(title))) return;
      let dialog = heading.closest('.modal-content, .modal-card, .impacta-modal, .dialog, dialog');
      if (!dialog) {
        const roleDialog = heading.closest('[role="dialog"]');
        dialog = roleDialog?.querySelector(':scope > .bottom-sheet, .modal-content, .modal-card, .impacta-modal, .dialog') || roleDialog;
      }
      if (!dialog) {
        let candidate = heading;
        for (let depth = 0; depth < 7 && candidate.parentElement; depth++) {
          candidate = candidate.parentElement;
          const rect = candidate.getBoundingClientRect();
          const hasClose = Array.from(candidate.querySelectorAll('button')).some(button => {
            const label = normalize(`${button.getAttribute('aria-label') || ''} ${button.textContent || ''}`);
            const controlRect = button.getBoundingClientRect();
            const topRightIcon = controlRect.width <= 90 && controlRect.height <= 90 && controlRect.top <= rect.top + 120 && controlRect.right >= rect.right - 120;
            return label.includes('fechar') || label.includes('close') || label === '×' || label === 'x' || topRightIcon;
          });
          if (rect.width >= 600 && rect.width <= 1000 && rect.height >= 600 && rect.height <= 1000 && hasClose) {
            dialog = candidate;
            break;
          }
        }
      }
      dialog?.classList.add('impacta-compact-dialog');
    });
  }

  function populateHelpCards() {
    const content = {
      'privacidade': {
        summary: 'Partilha apenas a informação necessária e protege os teus dados pessoais.',
        detail: 'Evita publicar palavras-passe, códigos de acesso, documentos ou dados privados teus ou de outras pessoas. Antes de publicar, confirma se a informação e as imagens podem ser partilhadas com a comunidade.'
      },
      'termos de utilizacao': {
        summary: 'Usa a Impactaao para aprender e partilhar com respeito pela comunidade.',
        detail: 'Publica conteúdos relacionados com aprendizagem e que tens autorização para partilhar. Respeita os outros membros e não publiques ameaças, assédio, spam, conteúdo enganador ou material que viole direitos de terceiros.'
      },
      'cookies': {
        summary: 'O navegador pode guardar preferências para facilitar a utilização da plataforma.',
        detail: 'As definições do teu navegador permitem consultar ou limpar cookies e outros dados locais. Ao removê-los, poderás ter de iniciar sessão novamente ou voltar a escolher algumas preferências.'
      },
      'ajuda': {
        summary: 'Encontra uma resposta ou descreve o problema para receber apoio.',
        detail: 'Indica a página onde ocorreu o problema e os passos que o reproduzem. Nunca envies palavras-passe nem códigos de acesso. Para questões da comunidade, contacta a equipa pelos canais de apoio disponíveis na plataforma.'
      }
    };
    const headings = Array.from(document.querySelectorAll('h2, h3, h4'));
    headings.forEach(heading => {
      const key = normalize(heading.textContent);
      const entry = content[key];
      if (!entry) return;
      let card = heading;
      for (let depth = 0; depth < 5 && card.parentElement; depth++) {
        card = card.parentElement;
        if (normalize(card.textContent).includes('em preparacao') && card.querySelector('p')) break;
      }
      if (!normalize(card.textContent).includes('em preparacao')) return;
      const status = Array.from(card.querySelectorAll('*')).find(node => normalize(node.textContent) === 'em preparacao');
      if (status) status.textContent = 'Informação';
      const paragraph = card.querySelector('p');
      if (paragraph) paragraph.textContent = entry.summary;
      if (!card.querySelector('.impacta-help-details')) {
        const details = document.createElement('details');
        details.className = 'impacta-help-details';
        details.innerHTML = '<summary>Ver mais informações</summary><p></p>';
        details.querySelector('p').textContent = entry.detail;
        card.appendChild(details);
      }
    });
    syncHelpModalSize();
    normalizeCompactDialogs();
    hideBackButtons();
  }

  function syncHelpModalSize() {
    const shell = document.querySelector('.app-shell');
    if (!shell) return;
    const rect = shell.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      document.documentElement.style.setProperty('--impacta-center-feed-width', `${rect.width}px`);
      document.documentElement.style.setProperty('--impacta-center-feed-height', `${rect.height}px`);
    }
    const helpHeading = Array.from(document.querySelectorAll('h1, h2')).find(node => normalize(node.textContent) === 'informacoes e ajuda');
    const modal = helpHeading?.closest('[role="dialog"], .modal-content, .info-modal, .help-modal');
    modal?.classList.add('impacta-help-center-modal');
  }

  let replayingLanguageClick = false;
  window.addEventListener('click', async event => {
    if (replayingLanguageClick) return;
    const control = event.target.closest('button, a, [role="button"]');
    if (!control) return;
    const label = normalize(control.innerText || control.textContent);
    const languageChoice = /portugues|english|francais/.test(label);
    if (!languageChoice) return;
    let context = control;
    for (let depth = 0; depth < 5 && context.parentElement; depth++) {
      context = context.parentElement;
      if (normalize(context.innerText || context.textContent).includes('escolhe o idioma')) break;
    }
    if (!normalize(context.innerText || context.textContent).includes('escolhe o idioma')) return;

    event.preventDefault();
    event.stopImmediatePropagation();
    try {
      if ('caches' in window) {
        const cacheNames = await caches.keys();
        const appCacheSuffix = `-${new URL('../', window.location.href).pathname.replace(/\/$/, '').replace(/[^a-z0-9]+/gi, '_')}`;
        await Promise.all(cacheNames.filter(name => name.startsWith('impacta-v') && name.endsWith(appCacheSuffix)).map(name => caches.delete(name)));
      }
      const registration = await navigator.serviceWorker?.getRegistration?.();
      if (registration) await Promise.race([registration.update().catch(() => {}), new Promise(resolve => setTimeout(resolve, 1200))]);
    } catch (error) {
      console.warn('[Impactaao] Não foi possível atualizar o cache antes da troca de idioma.', error);
    }
    replayingLanguageClick = true;
    control.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
    replayingLanguageClick = false;
  }, true);

  const helpObserver = new MutationObserver(populateHelpCards);
  if (document.body) helpObserver.observe(document.body, { childList: true, subtree: true });
  const feedSizeObserver = new ResizeObserver(syncHelpModalSize);
  const initialShell = document.querySelector('.app-shell');
  if (initialShell) feedSizeObserver.observe(initialShell);
  window.addEventListener('resize', syncHelpModalSize, { passive: true });
  populateHelpCards();

  document.addEventListener('click', event => {
    const control = event.target.closest('a, button, [role="button"]');
    if (!control || !control.closest('.impacta-sidebar-navigation, .sidebar-navigation, .sidebar-menu, .menu-sidebar, [data-sidebar-navigation], aside[role="navigation"], nav')) return;
    const route = routeFromControl(control);
    if (!route) return;
    window.setTimeout(() => syncRoute(), 80);
    window.setTimeout(() => syncRoute(), 260);
  }, true);

  const observer = new MutationObserver(records => {
    const activated = records.filter(record => record.attributeName === 'class')
      .map(record => record.target).filter(node => node.matches?.('.page[id].active')).at(-1);
    if (activated) syncRoute(null, activated);
  });

  function start() {
    installRouteStyles();
    pageNodes().forEach(page => observer.observe(page, { attributes: true, attributeFilter: ['class'] }));
    syncRoute();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
