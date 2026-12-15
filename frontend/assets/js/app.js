/* ============================================================
   IMPACTA — Navegação da aplicação e inicialização (três colunas e telemóvel)
   ============================================================ */

class ImpactaApp {
  constructor() {
    this.currentPage = 'home';
    this.previousPage = null;
    this.pages = ['home', 'reels', 'discover', 'jobs', 'games', 'inbox', 'profile', 'search', 'users', 'communities', 'institutions'];
    this.topbarConfig = {
      home:        { type: 'logo',  actions: ['lang', 'search', 'bell'] },
      reels:       { type: 'logo',  actions: ['lang', 'search', 'bell'] },
      discover:    { type: 'logo',  actions: ['lang', 'search', 'bell'] },
      inbox:       { type: 'logo',  actions: ['lang', 'search', 'bell'] },
      games:       { type: 'logo',  actions: ['lang', 'search', 'bell'] },
      profile:     { type: 'logo',  actions: ['lang', 'search', 'bell'] },
      search:      { type: 'logo',  actions: ['lang', 'search', 'bell'] },
      users:       { type: 'logo',  actions: ['lang', 'search', 'bell'] },
      communities: { type: 'logo',  actions: ['lang', 'search', 'bell'] },
      institutions:{ type: 'logo',  actions: ['lang', 'search', 'bell'] },
      admin:       { type: 'logo',  actions: ['lang'] },
    };
    this.modules = {};
    this.twoFactorSettings = null;
    this.twoFactorEnrollment = null;
    this.twoFactorRecoveryCodes = [];
  }

  init() {
    window.ImpactaApp = this;
    this._buildShell();
    if (!this._widgetImageFallbackBound) {
      this._widgetImageFallbackBound = true;
      document.addEventListener('error', (event) => {
        const image = event.target;
        if (image instanceof HTMLImageElement && image.matches('img[data-widget-image]')) image.remove();
      }, true);
    }
    this._syncCenterModalSize();
    const centerColumn = document.querySelector('.app-shell');
    if (centerColumn && window.ResizeObserver) {
      this._centerModalResizeObserver = new ResizeObserver(() => this._syncCenterModalSize());
      this._centerModalResizeObserver.observe(centerColumn);
    }
    this._initModules();
    this._navigate('home');
    window.InboxModule?.startUnreadSync?.();
    this._bindGlobal();
    window.addEventListener('impacta:open-language', () => this.openLangModal());
    window.addEventListener('resize', () => {
      this._syncPageBack(this.currentPage);
      this._syncCenterModalSize();
    }, { passive: true });
    this._setupTopbarScroll();
    this._setupFooterReveal();
    window.I18n?.applyDOM(document.body);
    // Evento de troca de idioma
    window.addEventListener('impacta:langchange', () => {
      const activeLanguage = window.I18n?.currentLang;
      document.querySelectorAll('[data-set-lang]').forEach(button => {
        button.classList.toggle('btn--joined', button.dataset.setLang === activeLanguage);
      });
      document.querySelectorAll('[data-settings-lang]').forEach(button => {
        button.classList.toggle('active', button.dataset.settingsLang === activeLanguage);
      });
      this._updateNav(this.currentPage);
      this._updateTopbar(this.currentPage);
      this._updateDesktopWidgets();
      const container = document.getElementById(`page-${this.currentPage}`);
      if (container) {
        delete container.dataset.rendered;
        this._renderPage(this.currentPage, container);
      }
      window.I18n?.applyDOM(document.body);
      const infoClose = document.querySelector('#info-modal [data-info-close]');
      if (infoClose) infoClose.setAttribute('aria-label', window.I18n?.t('info.close') || 'Close');
    });
  }

  // ── Estrutura principal para computador e telemóvel ────────
  _buildShell() {
    const app = document.getElementById('app');
    const t = (k) => window.I18n ? window.I18n.t(k) : k;
    const unreadCount = this._unreadMessagesCount();

    app.innerHTML = `
      <div class="desktop-layout-wrapper">
        
        <!-- ══════════════════════════════════════════
             COLUNA ESQUERDA (Navegação Desktop)
             ══════════════════════════════════════════ -->
        <aside class="desktop-left-col">
          <div class="desktop-nav-card">
            <div class="desktop-logo" data-nav="home">
              <img src="../public/icons/impactaao-logo.png?v=1.0.2" alt="Impactaao" class="desktop-logo__img" />
            </div>

            <nav class="desktop-menu-list">
              <button class="desktop-menu-btn active" data-nav="home">
                <span class="nav-icon">${ICONS.homeFill}</span>
                <span data-i18n="nav.home">${t('nav.home')}</span>
              </button>

              <button class="desktop-menu-btn" data-nav="discover">
                <span class="nav-icon">${ICONS.discover}</span>
                <span data-i18n="nav.discover">${t('nav.discover')}</span>
              </button>

              <button class="desktop-menu-btn" data-nav="jobs">
                <span class="nav-icon"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="7" width="18" height="14" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 12h18M10 12v2h4v-2"/></svg></span>
                <span>Vagas e estágios</span>
              </button>

              <button class="desktop-menu-btn" data-nav="games">
                <span class="nav-icon"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 7h10a4 4 0 0 1 3.8 5.2l-1.1 3.6a2 2 0 0 1-3.3.9L14 14H10l-2.4 2.7a2 2 0 0 1-3.3-.9l-1.1-3.6A4 4 0 0 1 7 7Z"/><path d="M7 10v4M5 12h4M16.5 11.5h.01M18.5 13.5h.01"/></svg></span>
                <span>Jogos educativos</span>
              </button>

              <button class="desktop-menu-btn" data-nav="reels">
                <span class="nav-icon">${ICONS.video}</span>
                <span data-i18n="tabs.videos">${t('tabs.videos')}</span>
              </button>

              <button class="desktop-menu-btn" data-nav="communities">
                <span class="nav-icon">${ICONS.users}</span>
                <span data-i18n="communities.title">${t('communities.title')}</span>
              </button>

              <button class="desktop-menu-btn" data-nav="inbox">
                <span class="nav-icon" style="position:relative;">
                  ${ICONS.inbox}
                  ${unreadCount ? `<span class="badge" style="top:-3px; right:-6px; min-width:14px; height:14px; font-size:9px;">${unreadCount}</span>` : ''}
                </span>
                <span data-i18n="nav.inbox">${t('nav.inbox')}</span>
              </button>
            </nav>

            <button class="btn btn--primary btn--full btn--lg" id="desktop-create-btn" style="border-radius:var(--radius-lg); padding:13px; font-weight:700; margin-top:2px;">
              ✏️ <span data-i18n="nav.create">${t('nav.create')}</span>
            </button>

            <!-- Perfil do utilizador com sessão iniciada, dentro do menu. -->
            <div class="desktop-user-pill" data-nav="profile">
              <div class="avatar avatar--sm avatar-wrap" style="flex-shrink:0;" id="sidebar-avatar-wrap">
                ${IMPACTA_DATA.currentUser.avatarUrl
                  ? `<img src="${escapeHTML(IMPACTA_DATA.currentUser.avatarUrl)}" alt="${escapeHTML(IMPACTA_DATA.currentUser.name)}" class="sidebar-avatar-img" />`
                  : `<div class="avatar-placeholder">${IMPACTA_DATA.currentUser.initials}</div>`
                }
              </div>
              <div style="flex:1; min-width:0;">
                <div data-current-user-name style="font-size:13px; font-weight:700; color:var(--color-text-primary);" class="truncate">
                  ${escapeHTML(IMPACTA_DATA.currentUser.name)}${IMPACTA_DATA.currentUser.verified ? `<span class="profile-verified-badge" role="img" aria-label="Conta verificada">${ICONS.verified}</span>` : ''}
                </div>
                <div style="font-size:11px; color:var(--color-primary); font-weight:600;" class="truncate">
                  ${escapeHTML([IMPACTA_DATA.currentUser.faculty, IMPACTA_DATA.currentUser.university || IMPACTA_DATA.currentUser.location].filter(Boolean).join(' · ') || 'Impactaao')}
                </div>
              </div>
              <button class="topbar__btn desktop-user-more-btn" id="desktop-user-more-btn" title="Mais opções" aria-label="Mais opções" style="color:var(--color-text-secondary); width:32px; height:32px; flex-shrink:0;">
                ${ICONS.more}
              </button>

              <!-- Menu de opções do perfil. -->
              <div class="user-context-menu" id="user-context-menu">
                <button type="button" id="impacta-footer-show" class="context-menu-item impacta-footer-menu-item" hidden>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 18h14M7 15V5h10v10M9 9h6M9 12h6"/></svg>
                  <span data-i18n="auth.footerShow">Mostrar rodapé</span>
                </button>
                <button type="button" class="context-menu-item" data-ctx-action="lang">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>
                  <span data-i18n="ui.language">Idioma</span>
                </button>
                <button type="button" class="context-menu-item" data-impacta-theme-toggle aria-label="Modo escuro" aria-pressed="false">
                  <span class="impacta-theme-toggle-icon" aria-hidden="true"></span>
                  <span class="impacta-theme-toggle-label">Modo escuro</span>
                </button>
                <button class="context-menu-item context-menu-item--danger" data-ctx-action="logout">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>
                  <span>Terminar Sessão</span>
                </button>
              </div>
            </div>
          </div>
        </aside>

        <!-- ══════════════════════════════════════════
             COLUNA CENTRAL (Feed / Conteúdo SPA)
             ══════════════════════════════════════════ -->
        <div class="app-shell">
          ${this._renderTopbar()}
          <main class="pages-container" id="pages-container">
            ${this.pages.map(p => `<div class="page" id="page-${p}" data-page="${p}"></div>`).join('')}
            <footer class="impacta-footer" id="impacta-footer" aria-label="Impactaao">
              <div class="impacta-footer__toolbar">
                <div class="impacta-footer__identity">
                  <a class="impacta-footer__brand" href="index.html"><img src="../public/icons/impactaao-logo.png?v=1.0.2" alt="Impactaao" /></a>
                  <p data-i18n="auth.footerIntro">Um espaço para aprender, partilhar e avançar em conjunto.</p>
                </div>
                <button class="impacta-footer__hide" id="impacta-footer-hide" type="button" data-i18n="auth.footerHide">Ocultar rodapé</button>
              </div>
              <section class="impacta-footer__newsletter" aria-labelledby="footer-news-title">
                <div><h2 id="footer-news-title" data-i18n="auth.footerNewsTitle">Novidades da Impactaao</h2><p data-i18n="auth.footerNewsText">Recebe novidades sobre a comunidade e novas ferramentas de aprendizagem.</p></div>
                <form class="impacta-footer__form" id="impacta-newsletter-form">
                  <label class="sr-only" for="impacta-newsletter-email" data-i18n="auth.email">Email</label>
                  <input id="impacta-newsletter-email" type="email" autocomplete="email" required maxlength="254" placeholder="O teu email" data-i18n-placeholder="auth.footerNewsPlaceholder" />
                  <button type="submit" data-i18n="auth.footerNewsButton">Avise-me</button>
                  <p class="impacta-footer__form-note" id="impacta-newsletter-status" role="status" aria-live="polite" hidden></p>
                </form>
              </section>
              <div class="impacta-footer__main">
                <nav class="impacta-footer__group" aria-label="Funcionalidades">
                  <strong data-i18n="auth.footerFeatureHeading">Explorar</strong>
                  <button type="button" data-nav="home" data-i18n="auth.footerHome">Início</button>
                  <button type="button" data-nav="discover" data-i18n="auth.footerExplore">Temas</button>
                  <button type="button" data-nav="reels" data-i18n="auth.footerVideos">Vídeos curtos</button>
                  <button type="button" data-nav="communities" data-i18n="auth.footerCommunities">Comunidades</button>
                </nav>
                <nav class="impacta-footer__group" aria-label="Apoio">
                  <strong data-i18n="auth.footerSupportHeading">Apoio</strong>
                  <button type="button" data-nav="inbox" data-i18n="auth.footerMessages">Mensagens</button>
                  <button type="button" data-nav="profile" data-i18n="auth.footerProfile">Perfil</button>
                  <button type="button" data-nav="info" data-info-target="help" data-i18n="auth.footerHelp">Ajuda</button>
                </nav>
                <nav class="impacta-footer__group" aria-label="Informações">
                  <strong data-i18n="auth.footerLegalHeading">Informações</strong>
                  <button type="button" data-nav="info" data-info-target="privacy" data-i18n="auth.footerPrivacy">Privacidade</button>
                  <button type="button" data-nav="info" data-info-target="terms" data-i18n="auth.footerTerms">Termos de utilização</button>
                  <button type="button" data-nav="info" data-info-target="cookies" data-i18n="auth.footerCookies">Cookies</button>
                </nav>
              </div>
              <div class="impacta-footer__bottom"><span>© <span id="impacta-footer-year"></span> Impactaao</span><span data-i18n="auth.footerTagline">Aproximar pessoas, conhecimento e oportunidades.</span></div>
            </footer>
          </main>
          ${this._renderBottomNav()}
          ${this._renderFilterPanel()}
          ${this._renderCreateModal()}
          ${this._renderLangModal()}
          ${this._renderSettingsModal()}
          ${this._renderLogoutModal()}
          ${window.ImpactaInfoModule?.render() || ''}
        </div>

        <!-- ══════════════════════════════════════════
             COLUNA DIREITA (informação académica e descoberta)
             ══════════════════════════════════════════ -->
        <aside class="desktop-right-col">
          
          <!-- Pesquisa rápida. -->
          <div class="desktop-widget-card" style="padding:14px 16px;">
            <div class="search-input-wrap" style="background:var(--color-surface); cursor:pointer;" data-action="go-search">
              ${ICONS.search}
              <input type="text" placeholder="${t('discover.searchPlaceholder')}" readonly style="flex:1; background:none; font-size:13px; cursor:pointer;" />
            </div>
          </div>

          ${this._renderDesktopWidgets(t)}

        </aside>

      </div>
    `;

    const publishButton = document.getElementById('desktop-create-btn');
    publishButton?.childNodes.forEach((node) => {
      if (node.nodeType === Node.TEXT_NODE) node.textContent = node.textContent.replace(/\u270f\uFE0F?/gu, '');
    });
  }

  _unreadMessagesCount() {
    const exactCount = IMPACTA_DATA.inbox?.unreadCounts?.messages;
    if (Number.isFinite(exactCount)) return Math.max(0, Math.trunc(exactCount));
    const messages = IMPACTA_DATA.inbox?.messages || [];
    return messages.reduce((sum, item) => sum + Math.max(0, Number(item.unread) || 0), 0);
  }

  _unreadNotificationsCount() {
    const inbox = IMPACTA_DATA.inbox || {};
    const exactCount = inbox.unreadCounts?.notifications;
    if (Number.isFinite(exactCount)) return Math.max(0, Math.trunc(exactCount));
    const items = [...(inbox.notifications || []), ...(inbox.mentions || [])];
    const unique = new Map();
    items.filter(Boolean).forEach((item, index) => {
      const id = item.id ?? `notification-${index}`;
      if (!unique.has(id)) unique.set(id, item);
    });
    return [...unique.values()].filter((item) => {
      if (Object.prototype.hasOwnProperty.call(item, 'unread')) return Boolean(item.unread);
      return !item.read_at;
    }).length;
  }

  _unreadCount() {
    return this._unreadMessagesCount();
  }

  updateUnreadBadges() {
    const messageCount = this._unreadMessagesCount();
    const messageTargets = [
      document.querySelector('.desktop-menu-btn[data-nav="inbox"] .nav-icon'),
      document.querySelector('.bottom-nav [data-nav="inbox"]'),
      document.querySelector('.mobile-more__item[data-nav="inbox"], .mobile-more__item[data-mobile-more-proxy="destination-inbox"]')
    ];
    messageTargets.forEach((target) => {
      if (!target) return;
      let badge = target.querySelector('.badge, .mobile-more__badge');
      if (!messageCount) {
        badge?.remove();
        return;
      }
      if (!badge) {
        badge = document.createElement('span');
        badge.className = target.classList.contains('mobile-more__item') ? 'mobile-more__badge' : 'badge';
        target.appendChild(badge);
      }
      badge.textContent = messageCount > 99 ? '99+' : String(messageCount);
    });

    const notificationCount = this._unreadNotificationsCount();
    const bell = document.querySelector('#topbar-notifications-btn');
    if (bell) {
      let badge = bell.querySelector('[data-notification-count]');
      if (!badge && notificationCount) {
        badge = document.createElement('span');
        badge.dataset.notificationCount = '';
        badge.className = 'notification-count-badge';
        badge.setAttribute('aria-hidden', 'true');
        bell.appendChild(badge);
      }
      if (badge) {
        badge.textContent = notificationCount > 99 ? '99+' : String(notificationCount);
        badge.hidden = notificationCount === 0;
      }
      bell.setAttribute('aria-label', notificationCount ? `Notificações, ${notificationCount} não lidas` : 'Notificações');
    }
    window.InboxModule?.updateUnreadIndicators?.();
  }

  _renderDesktopWidgets(t) {
    const trending = [...(IMPACTA_DATA.discover?.trending || [])]
      .sort((a, b) => (Number(b.posts) || 0) - (Number(a.posts) || 0)
        || String(a.label || '').localeCompare(String(b.label || ''), 'pt'))
      .slice(0, 5);
    const communitySources = [
      ...(IMPACTA_DATA.communities?.mine || []),
      ...(IMPACTA_DATA.communities?.popular || [])
    ];
    const communities = [...new Map(communitySources
      .filter((community) => community?.id)
      .map((community) => [community.id, community]))
      .values()]
      .sort((a, b) => (Number(b.memberCount) || 0) - (Number(a.memberCount) || 0)
        || String(a.name || '').localeCompare(String(b.name || ''), 'pt'))
      .slice(0, 5);
    const topInstitutions = (IMPACTA_DATA.discover?.topInstitutions || []).slice(0, 5);
    const imageUrl = (value) => window.ImpactaApi?.mediaUrl?.(value) || value || '';
    const bookDecoration = `<div class="community-flying-books-inline" aria-hidden="true"><span class="community-flying-book-inline book-1"></span><span class="community-flying-book-inline book-2"></span><span class="community-flying-book-inline book-3"></span><span class="community-flying-book-inline book-4"></span></div>`;
    const topicContent = trending.length
      ? trending.map((item, index) => {
          const postCount = Math.max(0, Math.trunc(Number(item.posts) || 0));
          const topicCountLabel = t(postCount === 1 ? 'discover.trendingPostsSingular' : 'discover.trendingPostsPlural');
          const topicCategory = item.categories?.join(' · ') || item.category || 'Outros';
          return `
          <button class="desktop-trend-item" type="button" data-action="search-topic" data-query="${escapeHTML(item.label)}">
            <span class="desktop-trend-rank" aria-hidden="true">${String(index + 1).padStart(2, '0')}</span>
            <span class="desktop-trend-copy">
              <span class="desktop-trend-name">${escapeHTML(item.label)}</span>
              <span class="desktop-trend-meta">${escapeHTML(topicCategory)} · ${postCount} ${escapeHTML(topicCountLabel)}</span>
            </span>
            <span class="desktop-trend-arrow" aria-hidden="true">→</span>
          </button>`;
        }).join('')
      : renderEmptyState('Ainda não há temas em destaque', 'Os temas vão aparecer quando houver publicações na comunidade.');
    const communityContent = communities.length
      ? communities.map((community, index) => `
          <div class="desktop-comm-item">
            <span class="desktop-community-rank" aria-label="Rank ${index + 1}">${String(index + 1).padStart(2, '0')}</span>
            <span class="community-icon" aria-hidden="true"><span>${escapeHTML(String(community.name || '?').split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase())}</span>${community.imageUrl ? `<img data-widget-image src="${escapeHTML(imageUrl(community.imageUrl))}" alt="" loading="lazy" />` : ''}</span>
            <div class="desktop-community-copy" style="flex:1;min-width:0;">
              <div style="font-size:13px;font-weight:700;" class="truncate">${escapeHTML(community.name)}</div>
              <div class="desktop-community-count">${community.institutionName ? `${escapeHTML(community.institutionName)} · ` : ''}${Math.max(0, Math.trunc(Number(community.memberCount) || 0))} ${escapeHTML(t('ui.members') || 'membros')}</div>
            </div>
                    ${community.joined
                        ? `<button type="button" class="desktop-community-member" data-action="open-community-chat" data-community-id="${escapeHTML(community.id)}">Abrir chat</button>`
              : community.membershipStatus === 'pending'
                ? `<button class="desktop-community-join community-join-pending" type="button" data-action="join-community" data-community-id="${escapeHTML(community.id)}" data-membership-status="pending">Verificar pedido</button>`
                : `<button class="desktop-community-join" type="button" data-action="join-community" data-community-id="${escapeHTML(community.id)}" data-membership-status="${escapeHTML(community.membershipStatus || '')}">${escapeHTML(t('ui.join'))}</button>`}
          </div>`).join('')
      : renderEmptyState('Ainda não há comunidades', 'As comunidades disponíveis vão aparecer aqui.');

    const institutionContent = topInstitutions.length
      ? topInstitutions.map((institution, index) => {
          const count = Math.max(0, Math.trunc(Number(institution.memberCount) || 0));
          const countLabel = t(count === 1 ? 'discover.institutionMemberSingular' : 'discover.institutionMemberPlural');
          const formattedCount = new Intl.NumberFormat(window.I18n?.currentLang || 'pt-AO').format(count);
          const mark = String(institution.acronym || institution.name || '?').trim().slice(0, 2).toUpperCase();
          const logoUrl = imageUrl(institution.imageUrl);
          const institutionName = String(institution.name || '').trim();
          const registeredAcronym = String(institution.acronym || '').trim();
          const generatedAcronym = institutionName.split(/\s+/)
            .filter((word) => word && !/^(de|do|da|dos|das|e)$/i.test(word))
            .map((word) => word[0]).join('').toUpperCase();
          const institutionAcronym = registeredAcronym || generatedAcronym;
          const useAcronym = institutionName.length > 22;
          const displayName = useAcronym ? institutionAcronym : institutionName;
          const meta = [!useAcronym && institutionAcronym, `${formattedCount} ${countLabel}`].filter(Boolean).join(' · ');
          const copy = `
            <span class="desktop-institution-rank" aria-hidden="true">${String(index + 1).padStart(2, '0')}</span>
            <span class="desktop-institution-mark" aria-hidden="true"><span>${escapeHTML(mark)}</span>${logoUrl ? `<img data-widget-image src="${escapeHTML(logoUrl)}" alt="" loading="lazy" />` : ''}</span>
            <span class="desktop-institution-copy"><strong title="${escapeHTML(institutionName)}">${escapeHTML(displayName)}</strong><small>${escapeHTML(meta)}</small></span>
          `;
          return institution.id
            ? `<button class="desktop-institution-item" type="button" data-action="open-institutions" data-institution-id="${escapeHTML(institution.id)}" aria-label="Ver todas as instituições; destacar ${escapeHTML(institutionName)}">${copy}<span class="desktop-institution-arrow" aria-hidden="true">→</span></button>`
            : `<div class="desktop-institution-item desktop-institution-item--static">${copy}</div>`;
        }).join('')
      : `<p class="desktop-institution-empty">${escapeHTML(t('discover.topInstitutionsEmpty'))}</p>`;

    return `
      <div class="desktop-widget-card desktop-widget-card--trending">
        <div class="desktop-widget-title desktop-widget-title--trending"><span>${t('discover.trendingTitle')}</span><button type="button" class="section-header__link" data-action="go-search">Ver tudo <span aria-hidden="true">→</span></button></div>
        <div class="desktop-trend-list">${topicContent}</div>
      </div>
      <div class="desktop-widget-card desktop-widget-card--institutions community-topics-animated-bg">${bookDecoration}
        <div class="desktop-widget-title desktop-widget-title--institutions"><div><strong>${escapeHTML(t('discover.topInstitutionsTitle'))}</strong><small>${escapeHTML(t('discover.topInstitutionsSubtitle'))}</small></div><button type="button" class="desktop-institutions-explore" data-action="open-institutions">Ver todas <span aria-hidden="true">→</span></button></div>
        <div class="desktop-institution-list">${institutionContent}</div>
      </div>
      <div class="desktop-widget-card desktop-widget-card--communities">
        <div class="desktop-widget-title desktop-widget-title--communities"><span>Comunidades sugeridas</span><button type="button" class="desktop-communities-explore" data-action="go-communities">Explorar <span aria-hidden="true">&#8594;</span></button></div>
        <div class="desktop-community-list">${communityContent}</div>
      </div>`;
  }

  _refreshDesktopWidgets() {
    const rightColumn = document.querySelector('.desktop-right-col');
    if (!rightColumn) return;
    const t = (key) => window.I18n ? window.I18n.t(key) : key;
    rightColumn.innerHTML = this._renderDesktopWidgets(t);
  }

  _renderTopbar() {
    return `
      <header class="topbar" id="topbar">
        <div class="topbar__logo" id="topbar-logo">
          <img src="../public/icons/impactaao-logo.png?v=1.0.2" alt="Impactaao" class="topbar__logo-img" />
        </div>
        <button class="topbar__btn" id="topbar-back" style="display:none" aria-label="Voltar">
          ${ICONS.arrowLeft}
        </button>
        <h1 class="topbar__title" id="topbar-title" style="display:none"></h1>
        <div class="topbar__actions" id="topbar-actions"></div>
      </header>
    `;
  }

  _renderBottomNav() {
    const t = (k) => window.I18n ? window.I18n.t(k) : k;
    const unreadCount = this._unreadMessagesCount();
    const items = [
      { id: 'home',        icon: ICONS.home,        iconActive: ICONS.homeFill,    labelKey: 'nav.home',     badge: 0 },
      { id: 'discover',    icon: ICONS.discover,    iconActive: ICONS.discoverFill,labelKey: 'nav.discover', badge: 0 },
      { id: 'reels',       icon: ICONS.video,       iconActive: ICONS.video,       labelKey: 'nav.videos',    badge: 0 },
      { id: 'create',      icon: ICONS.plus,        iconActive: ICONS.plus,        labelKey: '',             badge: 0, isCreate: true },
      { id: 'inbox',       icon: ICONS.inbox,       iconActive: ICONS.inboxFill,   labelKey: 'nav.inbox',    badge: unreadCount },
      { id: 'profile',     icon: ICONS.profile,     iconActive: ICONS.profileFill, labelKey: 'nav.profile',  badge: 0 },
    ];

    return `
      <nav class="bottom-nav" role="navigation" aria-label="Navegação móvel">
        ${items.map(item => {
          if (item.isCreate) {
            return `
              <button class="nav-item nav-item--create" id="nav-create" aria-label="${t('nav.create')}">
                <div class="create-btn">${item.icon}</div>
                <span>${t('nav.create')}</span>
              </button>`;
          }
          return `
            <button class="nav-item" data-nav="${item.id}" aria-label="${t(item.labelKey)}" aria-current="false">
              <span class="nav-icon">${item.icon}</span>
              ${item.badge ? `<span class="badge">${item.badge}</span>` : ''}
              <span>${t(item.labelKey)}</span>
            </button>`;
        }).join('')}
      </nav>
    `;
  }

  _renderLangModal() {
    const curLang = window.I18n ? window.I18n.currentLang : 'pt-AO';
    return `
      <div class="modal-overlay" id="lang-modal" role="dialog" aria-modal="true" aria-label="Selecionar Idioma">
        <div class="bottom-sheet">
          <div class="bottom-sheet__handle"></div>
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:16px;">
            <h2 style="font-size:16px; font-weight:700;">🌐 Escolhe o idioma</h2>
            <button class="filter-panel__close" id="lang-modal-close">${ICONS.close}</button>
          </div>
          <div style="display:flex; flex-direction:column; gap:10px;">
            <button class="btn btn--ghost ${curLang === 'pt-AO' ? 'btn--joined' : ''}" data-set-lang="pt-AO" style="justify-content:flex-start; padding:12px 16px; font-size:15px;">
              🇦🇴 Português (Angola) ${curLang === 'pt-AO' ? '✓' : ''}
            </button>
            <button class="btn btn--ghost ${curLang === 'en' ? 'btn--joined' : ''}" data-set-lang="en" style="justify-content:flex-start; padding:12px 16px; font-size:15px;">
              🇺🇸 English ${curLang === 'en' ? '✓' : ''}
            </button>
            <button class="btn btn--ghost ${curLang === 'fr' ? 'btn--joined' : ''}" data-set-lang="fr" style="justify-content:flex-start; padding:12px 16px; font-size:15px;">
              🇫🇷 Français ${curLang === 'fr' ? '✓' : ''}
            </button>
          </div>
        </div>
      </div>
    `;
  }

  _renderSettingsModal() {
    const user = IMPACTA_DATA.currentUser;
    const supportedSettingsLanguages = ['pt-AO', 'en', 'fr'];
    const curLang = supportedSettingsLanguages.includes(user.preferredLang)
      ? user.preferredLang
      : (supportedSettingsLanguages.includes(window.I18n?.currentLang) ? window.I18n.currentLang : 'pt-AO');
    const socials = user.socialLinks || { linkedin: '', github: '', instagram: '', whatsapp: '' };
    const customInstitutionName = user.customInstitutionName || user.customSchool || '';
    const customInstitutionProvince = user.customInstitutionProvince || '';
    const selectedInstitution = customInstitutionName ? 'other' : (user.institutionId || '');
    const learning = user.learningPreferences || {};
    const accessibility = user.accessibilityPreferences || {};
    const selectedFeedFilters = new Set(user.feedFilters?.categories || []);
    const feedAreaOptions = [
      ['engineering_it', 'Engenharia Informática'], ['economics', 'Economia'], ['law', 'Direito'],
      ['civil_engineering', 'Engenharia Civil'], ['electrical_engineering', 'Engenharia Electrotécnica'],
      ['mechanical_engineering', 'Engenharia Mecânica'], ['telecommunications', 'Telecomunicações'],
      ['data_science', 'Ciência de Dados'], ['cybersecurity', 'Cibersegurança'], ['mathematics', 'Matemática'],
      ['statistics', 'Estatística'], ['physics', 'Física'], ['chemistry', 'Química'], ['biology', 'Biologia'],
      ['medicine', 'Medicina'], ['nursing', 'Enfermagem'], ['pharmacy', 'Farmácia'], ['public_health', 'Saúde Pública'],
      ['agriculture', 'Agronomia e Agricultura'], ['veterinary', 'Medicina Veterinária'], ['education', 'Educação e Pedagogia'],
      ['accounting', 'Contabilidade e Auditoria'], ['management', 'Gestão e Administração'], ['architecture', 'Arquitectura'],
      ['geology', 'Geologia'], ['environment', 'Ciências do Ambiente'], ['psychology', 'Psicologia'], ['sociology', 'Sociologia'],
      ['communication', 'Comunicação e Jornalismo'], ['languages', 'Línguas e Tradução'], ['tourism', 'Turismo e Hotelaria'],
      ['arts_design', 'Artes e Design'], ['public_administration', 'Administração Pública'], ['political_science', 'Ciência Política e Relações Internacionais']
    ];
    const currentFeedArea = feedAreaOptions.find(([key]) => key === user.contentArea)?.[1] || user.contentArea || '';
    const selectedCustomFeedAreas = [...selectedFeedFilters].filter((item) => item.startsWith('area:custom:'));
    const offlineBudget = [100, 250, 500, 1024, 2048].includes(Number(learning.offlineBudgetMb)) ? Number(learning.offlineBudgetMb) : 250;
    const packageScope = ['library', 'institution', 'course', 'community'].includes(learning.packageScope) ? learning.packageScope : 'library';

    return `
      <div class="modal-overlay" id="settings-modal" role="dialog" aria-modal="true" aria-label="Definições">
        <div class="bottom-sheet settings-modal-sheet" style="max-height:92dvh; display:flex; flex-direction:column;">
          <div class="bottom-sheet__handle"></div>
          
          <div class="settings-modal-header">
            <div style="display:flex; align-items:center; gap:10px;">
              <span style="font-size:22px;">⚙️</span>
              <div>
                <h2 style="font-size:17px; font-weight:800; color:var(--color-text-primary); line-height:1.2;">Definições da conta</h2>
                <span style="font-size:12px; color:var(--color-text-muted);">Personaliza o teu perfil, idioma e privacidade</span>
              </div>
            </div>
            <button class="filter-panel__close" id="settings-modal-close" aria-label="Fechar">${ICONS.close}</button>
          </div>

          <div class="settings-modal-body" style="overflow-y:auto; padding-right:4px; display:flex; flex-direction:column; gap:16px;">
            
            <!-- Secção: Idioma Preferido da Plataforma -->
            <div class="settings-card-group">
              <label class="settings-group-title">🌐 Idioma da plataforma</label>
              <div class="settings-lang-grid">
                <button type="button" class="settings-lang-btn ${curLang === 'pt-AO' ? 'active' : ''}" data-settings-lang="pt-AO">
                  <span class="lang-flag">🇦🇴</span>
                  <div class="lang-btn-text">
                    <span class="lang-btn-label">Português</span>
                    <span class="lang-btn-sub">Angola (Padrão)</span>
                  </div>
                </button>
                <button type="button" class="settings-lang-btn ${curLang === 'en' ? 'active' : ''}" data-settings-lang="en">
                  <span class="lang-flag">🇺🇸</span>
                  <div class="lang-btn-text">
                    <span class="lang-btn-label">English</span>
                    <span class="lang-btn-sub">International</span>
                  </div>
                </button>
                <button type="button" class="settings-lang-btn ${curLang === 'fr' ? 'active' : ''}" data-settings-lang="fr">
                  <span class="lang-flag">🇫🇷</span>
                  <div class="lang-btn-text">
                    <span class="lang-btn-label">Français</span>
                    <span class="lang-btn-sub">Afrique Francophone</span>
                  </div>
                </button>
              </div>
            </div>

            <!-- Secção: Bio & Apresentação -->
            <div class="settings-card-group">
              <label class="settings-group-title">✍️ Sobre ti</label>
              <div class="settings-row">
                <label class="settings-label" for="settings-bio-input">Sobre mim</label>
                <textarea id="settings-bio-input" class="settings-input" rows="3" maxlength="500"
                  placeholder="Conta um pouco sobre ti..."
                  style="resize:vertical; min-height:72px; font-family:var(--font-family);">${escapeHTML(user.bio || '')}</textarea>
              </div>
              <div class="settings-row">
                <label class="settings-label" for="settings-location-input">Cidade</label>
                <input type="text" id="settings-location-input" class="settings-input"
                  placeholder="Indica a tua cidade" value="${escapeHTML(user.city || '')}" maxlength="120" />
              </div>
              <div class="settings-row">
                <label class="settings-label" for="settings-province-input">Província</label>
                <input type="text" id="settings-province-input" class="settings-input"
                  placeholder="Indica a tua província" value="${escapeHTML(user.province || '')}" maxlength="120" />
              </div>
            </div>

            <!-- Secção: Perfil Universitário & Dados Académicos -->
            <div class="settings-card-group">
              <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
              <label class="settings-group-title" style="margin-bottom:0;">🏛️ Dados de estudo e trabalho</label>
                <div class="settings-role-pills">
                  <button type="button" class="role-pill-btn ${user.role === 'student' ? 'active' : ''}" data-academic-role="student">
                    🎓 Estudante
                  </button>
                  <button type="button" class="role-pill-btn ${user.role === 'professor' ? 'active' : ''}" data-academic-role="professor">
                    👨‍🏫 Docente
                  </button>
                  <button type="button" class="role-pill-btn ${user.role === 'creator' ? 'active' : ''}" data-academic-role="creator">
                    ✨ Outro
                  </button>
                </div>
              </div>

              <!-- Seleção de Universidade / Instituição -->
              <div id="settings-institution-field" class="settings-input-row settings-academic-field">
                <label class="settings-field-label" for="settings-university-select">Instituição:</label>
                <select id="settings-university-select" class="filter-select" style="flex:1; padding:8px 12px; font-size:13px;">
                  <option value="" ${!selectedInstitution ? 'selected' : ''}>Não indicada</option>
                  ${(IMPACTA_DATA.institutions || []).map((institution) => `<option value="${escapeHTML(institution.id)}" ${String(user.institutionId || '') === String(institution.id) ? 'selected' : ''}>${escapeHTML(institution.name)}</option>`).join('')}
                  <option value="other" ${selectedInstitution === 'other' ? 'selected' : ''}>Outra (escrever)</option>
                </select>
              </div>

              <div class="settings-input-row settings-academic-field">
                <label class="settings-field-label" for="settings-major-input">Área de formação:</label>
                <input type="text" id="settings-major-input" value="${escapeHTML(user.faculty || '')}" maxlength="200" class="settings-input" style="flex:1;" placeholder="Ex.: Engenharia Informática" />
              </div>

              <div class="settings-input-row settings-academic-field">
                <label class="settings-field-label" for="settings-content-area">Área dos conteúdos:</label>
                <input id="settings-content-area" class="settings-input" list="settings-academic-area-options" value="${escapeHTML(currentFeedArea)}" maxlength="100" style="flex:1;" placeholder="Escreve ou procura a tua área" />
                <datalist id="settings-academic-area-options">${feedAreaOptions.map(([, label]) => `<option value="${escapeHTML(label)}"></option>`).join('')}</datalist>
              </div>
              <label class="impacta-learning-check settings-academic-field"><input type="checkbox" id="settings-content-creator" ${user.isContentCreator ? 'checked' : ''}><span>Publico conteúdo como criador</span></label>
              <p class="settings-toggle-desc settings-academic-field">A área, a função docente e o perfil de criador são indicações do utilizador; não confirmam formação ou credenciais.</p>

              <!-- Caixa de Escola / Universidade Não Listada (Custom) -->
              <div id="settings-custom-school-box" class="settings-custom-school-box" style="display:${selectedInstitution === 'other' ? 'flex' : 'none'};">
                <div class="custom-school-notice">
                  Escreve o nome da instituição. A entrada no diretório oficial depende de revisão pela Impactaao.
                </div>
                <div class="settings-input-row" style="margin-top:6px;">
                  <label class="settings-field-label" for="settings-custom-school-name">Nome da instituição:</label>
                  <input type="text" id="settings-custom-school-name" value="${escapeHTML(customInstitutionName)}" maxlength="255" class="settings-input" style="flex:1;" placeholder="Ex.: Instituto Superior Politécnico de Luanda" autocomplete="organization" />
                </div>
                <div class="settings-input-row" style="margin-top:8px;">
                  <label class="settings-field-label" for="settings-school-province">Província:</label>
                  <select id="settings-school-province" data-selected-province="${escapeHTML(customInstitutionProvince)}" class="filter-select" style="flex:1; padding:8px 12px; font-size:13px;">
                    <option value="" ${customInstitutionProvince ? '' : 'selected'}>Seleciona a província</option>
                    <option value="Luanda">Luanda</option>
                    <option value="Benguela">Benguela</option>
                    <option value="Huambo">Huambo</option>
                    <option value="Huíla">Huíla (Lubango)</option>
                    <option value="Cabinda">Cabinda</option>
                    <option value="Cuanza Sul">Cuanza Sul (Sumbe)</option>
                    <option value="Cuanza Norte">Cuanza Norte</option>
                    <option value="Malanje">Malanje</option>
                    <option value="Uíge">Uíge</option>
                    <option value="Namibe">Namibe</option>
                    <option value="Zaire">Zaire (Soyo/Mbanza Kongo)</option>
                    <option value="Bié">Bié (Cuito)</option>
                    <option value="Moxico">Moxico (Luena)</option>
                    <option value="Lunda Norte">Lunda Norte</option>
                    <option value="Lunda Sul">Lunda Sul</option>
                    <option value="Cuando Cubango">Cuando Cubango</option>
                    <option value="Cunene">Cunene (Ondjiva)</option>
                    <option value="Bengo">Bengo (Caxito)</option>
                    <option value="Exterior">Internacional / Diáspora</option>
                  </select>
                </div>
              </div>

              <!-- ── Campos Exclusivos para ESTUDANTE ── -->
              <div id="settings-student-fields" class="settings-academic-field" style="display:${user.role === 'student' ? 'flex' : 'none'}; flex-direction:column; gap:10px;">
                <div class="settings-input-row">
                  <span class="settings-field-label">Ano Curricular:</span>
                  <select id="settings-year-select" class="filter-select" style="flex:1; padding:8px 12px; font-size:13px;">
                    <option value="" ${user.academicYear ? '' : 'selected'}>Ainda não indicado</option>
                    <option value="1º Ano" ${user.academicYear === '1º Ano' ? 'selected' : ''}>1º Ano</option>
                    <option value="2º Ano" ${user.academicYear === '2º Ano' ? 'selected' : ''}>2º Ano</option>
                    <option value="3º Ano" ${user.academicYear === '3º Ano' ? 'selected' : ''}>3º Ano</option>
                    <option value="4º Ano" ${user.academicYear === '4º Ano' ? 'selected' : ''}>4º Ano</option>
                    <option value="5º Ano" ${user.academicYear === '5º Ano' ? 'selected' : ''}>5º Ano</option>
                    <option value="Mestrado" ${user.academicYear === 'Mestrado' ? 'selected' : ''}>Mestrado</option>
                    <option value="Doutoramento" ${user.academicYear === 'Doutoramento' ? 'selected' : ''}>Doutoramento</option>
                  </select>
                </div>
              </div>

              <!-- ── Campos Exclusivos para DOCENTE / PROFESSOR ── -->
              <div id="settings-teacher-fields" class="settings-academic-field" style="display:${user.role === 'professor' ? 'flex' : 'none'}; flex-direction:column; gap:10px;">
                <div class="settings-input-row">
                  <span class="settings-field-label">Titulação / Grau:</span>
                  <select id="settings-teacher-degree" class="filter-select" style="flex:1; padding:8px 12px; font-size:13px;">
                    <option value="" ${user.degree ? '' : 'selected'}>Ainda não indicado</option>
                    <option value="Doutoramento" ${user.degree === 'Doutoramento' ? 'selected' : ''}>Doutoramento</option>
                    <option value="Mestrado" ${user.degree === 'Mestrado' ? 'selected' : ''}>Mestrado</option>
                    <option value="Licenciatura" ${user.degree === 'Licenciatura' ? 'selected' : ''}>Licenciatura</option>
                    <option value="Professor catedrático" ${user.degree === 'Professor catedrático' ? 'selected' : ''}>Professor catedrático</option>
                    <option value="Assistente" ${user.degree === 'Assistente' ? 'selected' : ''}>Assistente</option>
                  </select>
                </div>
                <div class="settings-input-row">
                  <span class="settings-field-label">Departamento:</span>
                  <input type="text" id="settings-teacher-dept" value="${escapeHTML(user.department || '')}" maxlength="160" class="settings-input" style="flex:1;" placeholder="Ex.: Departamento de Ciências da Computação" />
                </div>
                <div class="settings-input-row">
                  <span class="settings-field-label">Disciplinas:</span>
                  <input type="text" id="settings-teacher-courses" value="${escapeHTML(user.teachingCourses || '')}" maxlength="300" class="settings-input" style="flex:1;" placeholder="Ex.: Cálculo I, Álgebra Linear, Redes" />
                </div>
                <div class="settings-input-row">
                  <span class="settings-field-label">Atendimento:</span>
                  <input type="text" id="settings-teacher-hours" value="${escapeHTML(user.officeHours || '')}" maxlength="160" class="settings-input" style="flex:1;" placeholder="Ex.: Sala 204 · Quartas, das 14h às 16h" />
                </div>
              </div>

              <div id="settings-other-role-fields" class="settings-other-role-note" style="display:${user.role === 'creator' ? 'block' : 'none'};">
                Não precisas indicar dados académicos. Este perfil é para profissionais, criadores e outros membros da comunidade.
              </div>

            </div>

            <section class="settings-card-group" id="settings-feed-preferences" aria-labelledby="settings-feed-preferences-title" data-feed-preferences>
              <label class="settings-group-title" id="settings-feed-preferences-title">Conteúdo do Feed e Vídeos curtos</label>
              <p class="settings-toggle-desc">Escolhe até 3 critérios. Pesquisa uma área ou escreve outra; podes combinar área e perfil. Sem critérios, vês todos os conteúdos.</p>
              <label class="settings-input-row" for="settings-feed-content-type" style="gap:12px;">
                <span class="settings-field-label" style="flex:1;">Tipo de publicação</span>
                <select id="settings-feed-content-type" class="filter-select" style="flex:1; padding:8px 12px; font-size:13px;">
                  <option value="all" ${(user.feedFilters?.contentType || 'all') === 'all' ? 'selected' : ''}>Todas as publicações</option>
                  <option value="materials" ${user.feedFilters?.contentType === 'materials' ? 'selected' : ''}>Só materiais (PDF e e-books)</option>
                  <option value="photos" ${user.feedFilters?.contentType === 'photos' ? 'selected' : ''}>Só fotos</option>
                  <option value="videos" ${user.feedFilters?.contentType === 'videos' ? 'selected' : ''}>Só vídeos</option>
                </select>
              </label>
              <div class="settings-input-row" style="gap:8px;">
                <input type="search" id="settings-feed-area-search" class="settings-input" list="settings-feed-area-options" maxlength="80" placeholder="Procurar ou escrever uma área" aria-label="Procurar ou escrever uma área de conteúdo" />
                <datalist id="settings-feed-area-options">${feedAreaOptions.map(([key, label]) => `<option value="${escapeHTML(label)}" data-area-key="${key}"></option>`).join('')}</datalist>
                <button type="button" class="btn btn--outline btn--sm" data-feed-area-add>Adicionar</button>
              </div>
              <div class="impacta-feed-filter-options">
                <div data-feed-area-options-container>${feedAreaOptions.map(([key, label]) => `<label class="impacta-learning-check" data-feed-area-option data-area-key="${key}" data-area-search="${escapeHTML(`${key} ${label}`.toLocaleLowerCase('pt-AO'))}"><input type="checkbox" data-feed-filter-checkbox value="area:${key}" ${selectedFeedFilters.has(`area:${key}`) ? 'checked' : ''}><span>${escapeHTML(label)}</span></label>`).join('')}${selectedCustomFeedAreas.map((item) => { const label = item.slice('area:custom:'.length); return `<label class="impacta-learning-check" data-feed-area-option data-area-search="${escapeHTML(label.toLocaleLowerCase('pt-AO'))}"><input type="checkbox" data-feed-filter-checkbox value="${escapeHTML(item)}" checked><span>${escapeHTML(label)}</span></label>`; }).join('')}</div>
                <label class="impacta-learning-check"><input type="checkbox" data-feed-filter-checkbox value="role:professor" ${selectedFeedFilters.has('role:professor') ? 'checked' : ''}><span>Docentes</span></label>
                <label class="impacta-learning-check"><input type="checkbox" data-feed-filter-checkbox value="role:creator" ${selectedFeedFilters.has('role:creator') ? 'checked' : ''}><span>Criadores de conteúdo</span></label>
              </div>
              <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:10px;">
                <span class="settings-toggle-desc" data-feed-filter-count>${selectedFeedFilters.size}/3 seleccionados</span>
                <button type="button" class="btn btn--outline btn--sm" data-feed-filter-clear>Limpar filtros</button>
              </div>
            </section>

            <!-- Secção: Redes Sociais & Portfólio Externo -->
            <div class="settings-card-group">
              <label class="settings-group-title">🔗 Redes sociais e contactos</label>
              <div style="font-size:11px; color:var(--color-text-muted); margin-bottom:8px;">
                Os teus colegas podem falar contigo através das tuas redes sociais e profissionais.
              </div>
              
              <div class="settings-social-input-row">
                <span class="social-icon-badge" style="background:#0A66C2; color:white;">in</span>
                <input type="text" id="settings-social-linkedin" value="${escapeHTML(socials.linkedin || '')}" placeholder="linkedin.com/in/teu-perfil" class="settings-input" style="flex:1;" />
              </div>

              <div class="settings-social-input-row" style="margin-top:10px;">
                <span class="social-icon-badge" style="background:#24292F; color:white;">🐙</span>
                <input type="text" id="settings-social-github" value="${escapeHTML(socials.github || '')}" placeholder="github.com/teu-utilizador" class="settings-input" style="flex:1;" />
              </div>

              <div class="settings-social-input-row" style="margin-top:10px;">
                <span class="social-icon-badge" style="background:linear-gradient(45deg, #F58529, #DD2A7B, #8134AF); color:white;">📸</span>
                <input type="text" id="settings-social-instagram" value="${escapeHTML(socials.instagram || '')}" placeholder="@teu_instagram" class="settings-input" style="flex:1;" />
              </div>

              <div class="settings-social-input-row" style="margin-top:10px;">
                <span class="social-icon-badge" style="background:#25D366; color:white;">💬</span>
                <input type="text" id="settings-social-whatsapp" value="${escapeHTML(socials.whatsapp || '')}" placeholder="+244 9XX XXX XXX" class="settings-input" style="flex:1;" />
              </div>
            </div>

            <!-- Secção: Privacidade & Visibilidade de Estudos -->
            <div class="settings-card-group">
              <label class="settings-group-title">🔒 Privacidade & partilha de materiais de estudo</label>
              <div class="settings-input-row">
                <span class="settings-field-label">Visibilidade:</span>
                <select id="settings-privacy-select" class="filter-select" style="flex:1; padding:8px 12px; font-size:13px;">
                  <option value="public" ${user.studyPrivacy !== 'private' ? 'selected' : ''}>🌍 Público — qualquer pessoa pode ver o teu perfil</option>
                  <option value="private" ${user.studyPrivacy === 'private' ? 'selected' : ''}>🔒 Privado — apenas tu podes ver o perfil</option>
                </select>
              </div>

              <div class="settings-toggle-row" style="margin-top:12px;">
                <div>
                  <div class="settings-toggle-label">Exibir redes sociais no meu perfil público</div>
                  <div class="settings-toggle-desc">Permitir que colegas vejam o teu LinkedIn e GitHub</div>
                </div>
                <label class="apple-switch">
                  <input type="checkbox" id="settings-toggle-showsocials" ${user.showSocialLinks ? 'checked' : ''}>
                  <span class="apple-slider"></span>
                </label>
              </div>
            </div>

            <div class="settings-card-group settings-connection-mode-card">
              <label class="settings-group-title" for="settings-connection-mode">📶 Impactaao Ligação Inteligente</label>
              <p class="settings-toggle-desc">Controla o carregamento de vídeos e imagens. A qualidade original mantém-se quando abres o conteúdo.</p>
              <select id="settings-connection-mode" class="filter-select" style="width:100%; margin-top:10px; padding:10px 12px;">
                <option value="automatic" ${user.connectionMode !== 'save_data' && user.connectionMode !== 'full_quality' ? 'selected' : ''}>Automático</option>
                <option value="save_data" ${user.connectionMode === 'save_data' ? 'selected' : ''}>Poupar dados</option>
                <option value="full_quality" ${user.connectionMode === 'full_quality' ? 'selected' : ''}>Qualidade total</option>
              </select>
              <p class="settings-connection-mode-hint">Automático adapta-se à rede quando o navegador fornece esse sinal. Poupar dados impede a reprodução automática e adia imagens fora do ecrã. A escolha fica guardada na tua conta.</p>
            </div>

            <section class="settings-card-group impacta-learning-settings" aria-labelledby="settings-offline-title">
              <label class="settings-group-title" id="settings-offline-title">📦 Pacotes Impacta sem rede</label>
              <p class="settings-toggle-desc">Agrupa materiais da tua biblioteca por instituição, curso ou comunidade e prepara-os neste aparelho. A lista fica na conta; os ficheiros precisam de ser transferidos em cada aparelho.</p>
              <div class="impacta-learning-settings__grid">
                <label class="impacta-learning-field" for="settings-offline-budget">Limite de armazenamento offline
                  <select id="settings-offline-budget" class="filter-select">
                    ${[100, 250, 500, 1024, 2048].map((value) => `<option value="${value}" ${offlineBudget === value ? 'selected' : ''}>${value >= 1024 ? `${value / 1024} GB` : `${value} MB`}</option>`).join('')}
                  </select>
                </label>
                <label class="impacta-learning-field" for="settings-package-scope">Organizar pacotes por
                  <select id="settings-package-scope" class="filter-select">
                    <option value="library" ${packageScope === 'library' ? 'selected' : ''}>Biblioteca</option>
                    <option value="institution" ${packageScope === 'institution' ? 'selected' : ''}>Instituição</option>
                    <option value="course" ${packageScope === 'course' ? 'selected' : ''}>Curso</option>
                    <option value="community" ${packageScope === 'community' ? 'selected' : ''}>Comunidade</option>
                  </select>
                </label>
              </div>
              <label class="impacta-learning-check"><input type="checkbox" id="settings-wifi-only" ${learning.wifiOnly !== false ? 'checked' : ''}><span>Transferir pacotes automaticamente apenas por Wi-Fi</span></label>
              <p class="settings-toggle-desc" data-offline-auto-status role="status">A consultar transferencias automaticas...</p>
              <div class="impacta-device-storage" data-impacta-device-storage role="status">A consultar o espaço deste aparelho…</div>
              <div class="impacta-offline-packages" data-offline-packages></div>
              <button type="button" class="btn btn--outline btn--sm" data-offline-package-manage>Gerir pacotes sem rede</button>
              <button type="button" class="btn btn--outline btn--sm impacta-persist-storage" data-persist-device-storage>Proteger armazenamento neste aparelho</button>
            </section>

            <section class="settings-card-group impacta-outbox-settings" aria-labelledby="settings-outbox-title">
              <label class="settings-group-title" id="settings-outbox-title">↻ Fila de acções offline</label>
              <p class="settings-toggle-desc">Publicações, comentários e mensagens com anexos ficam guardados neste aparelho e são enviados quando a ligação regressa. Os envios têm identificadores para evitar duplicações.</p>
              <div class="impacta-outbox-status" data-offline-queue-status role="status">A consultar a fila…</div>
              <div class="impacta-queued-actions" data-offline-queue-items></div>
              <button type="button" class="btn btn--outline btn--sm" data-offline-queue-sync>Sincronizar agora</button>
            </section>

            <section class="settings-card-group impacta-accessibility-settings" aria-labelledby="settings-accessibility-title">
              <label class="settings-group-title" id="settings-accessibility-title">◉ Acessibilidade pessoal</label>
              <p class="settings-toggle-desc">Estas opções acompanham a tua conta e aplicam-se quando iniciares sessão noutro aparelho.</p>
              <div class="impacta-accessibility-grid">
                <label class="impacta-learning-field" for="settings-text-size">Tamanho do texto
                  <select id="settings-text-size" class="filter-select">
                    <option value="normal" ${(accessibility.textSize || 'normal') === 'normal' ? 'selected' : ''}>Normal</option>
                    <option value="large" ${accessibility.textSize === 'large' ? 'selected' : ''}>Grande</option>
                    <option value="xlarge" ${accessibility.textSize === 'xlarge' ? 'selected' : ''}>Muito grande</option>
                  </select>
                </label>
                ${[
                  ['highContrast', 'Contraste reforçado'], ['reduceMotion', 'Reduzir animações'],
                  ['captions', 'Mostrar legendas disponíveis'], ['readAloud', 'Activar leitura em voz alta'],
                  ['largeTargets', 'Controlos maiores'], ['easyReading', 'Leitura simplificada']
                ].map(([key, label]) => `<label class="impacta-learning-check"><input type="checkbox" data-accessibility-option="${key}" ${accessibility[key] ? 'checked' : ''}><span>${label}</span></label>`).join('')}
              </div>
              <button type="button" class="btn btn--outline btn--sm" data-read-selected-text>Ler texto seleccionado</button>
              <span class="impacta-a11y-status" data-a11y-status role="status" aria-live="polite"></span>
            </section>

            <div class="settings-card-group">
              <label class="settings-group-title">🛡️ Estado e controlo da conta</label>
              <p class="settings-toggle-desc">${user.deletionScheduledFor
                ? `A eliminação está agendada para ${new Intl.DateTimeFormat(window.I18n?.currentLang || 'pt-AO', { dateStyle: 'long' }).format(new Date(user.deletionScheduledFor))}. Podes cancelar durante os próximos 30 dias.`
                : user.accountPaused
                  ? 'O teu perfil está pausado e oculto para outras pessoas. Podes reactivá-lo quando quiseres.'
                  : 'Pausa a visibilidade do perfil ou agenda a eliminação da conta. Os pedidos de eliminação têm 30 dias para recuperação.'}</p>
              <div style="display:flex; flex-wrap:wrap; gap:10px; margin-top:12px;">
                ${user.deletionScheduledFor
                  ? '<button type="button" class="btn btn--outline btn--sm" data-account-action="cancel-deletion">Cancelar eliminação</button>'
                  : `<button type="button" class="btn btn--outline btn--sm" data-account-action="pause" data-paused="${user.accountPaused ? 'false' : 'true'}">${user.accountPaused ? 'Reactivar perfil' : 'Pausar perfil'}</button><button type="button" class="btn btn--outline btn--sm" data-account-action="delete">Agendar eliminação da conta</button>`}
              </div>
              <p class="settings-toggle-desc" style="margin-top:10px;">Ao concluir a eliminação, os dados de identificação são removidos. Publicações e mensagens que já partilhaste podem permanecer atribuídas a “Conta eliminada”.</p>
              <div id="settings-account-confirmation" hidden style="margin-top:14px; padding:14px; border:1px solid var(--color-border); border-radius:var(--radius-lg);">
                <strong id="settings-account-confirmation-title">Confirmação de segurança</strong>
                <label class="settings-label" for="settings-account-password" style="display:block; margin-top:10px;">Palavra-passe actual</label>
                <input id="settings-account-password" class="settings-input" type="password" autocomplete="current-password" placeholder="Confirma a tua palavra-passe" />
                <div id="settings-account-delete-word-wrap" hidden>
                  <label class="settings-label" for="settings-account-delete-word" style="display:block; margin-top:10px;">Escreve ELIMINAR para confirmar</label>
                  <input id="settings-account-delete-word" class="settings-input" type="text" autocomplete="off" placeholder="ELIMINAR" />
                </div>
                <div style="display:flex; gap:10px; flex-wrap:wrap; margin-top:12px;">
                  <button type="button" class="btn btn--primary btn--sm" data-account-action="confirm">Confirmar</button>
                  <button type="button" class="btn btn--outline btn--sm" data-account-action="dismiss">Cancelar</button>
                </div>
              </div>
            </div>

            <div class="settings-card-group settings-two-factor-card">
              <label class="settings-group-title">🔐 Autenticação em dois factores</label>
              <div id="settings-two-factor-panel" aria-live="polite"><p class="settings-two-factor-muted">A carregar o estado da autenticação…</p></div>
            </div>

            <section class="settings-card-group settings-suggestions-card">
              <label class="settings-group-title">💡 Sugestões para a Impactaao</label>
              <p class="settings-toggle-desc">Partilha uma ideia ou um problema. A equipa vai analisar e podes acompanhar o estado aqui.</p>
              <form data-platform-suggestion-form novalidate>
                <label class="settings-label" for="platform-suggestion-category">Tipo de sugestão</label>
                <select id="platform-suggestion-category" name="category" class="settings-input" required>
                  <option value="feature">Nova funcionalidade</option>
                  <option value="improvement">Melhoria</option>
                  <option value="bug">Problema ou erro</option>
                  <option value="education">Educação e jogos</option>
                  <option value="other">Outro assunto</option>
                </select>
                <label class="settings-label" for="platform-suggestion-title" style="display:block;margin-top:10px;">Título</label>
                <input id="platform-suggestion-title" name="title" class="settings-input" maxlength="160" minlength="5" required placeholder="Resume a tua ideia" />
                <label class="settings-label" for="platform-suggestion-description" style="display:block;margin-top:10px;">Detalhes</label>
                <textarea id="platform-suggestion-description" name="description" class="settings-input" rows="4" maxlength="3000" minlength="20" required placeholder="Explica como funcionaria e quem ajudaria"></textarea>
                <button type="submit" class="btn btn--primary btn--sm" style="margin-top:10px;">Enviar sugestão</button>
                <p class="settings-toggle-desc" data-platform-suggestion-feedback role="status" aria-live="polite"></p>
              </form>
              <div data-platform-suggestion-list aria-live="polite"><p class="settings-two-factor-muted">A carregar as tuas sugestões…</p></div>
            </section>
            ${!user.accountPaused && !user.deletionScheduledFor ? `
              <section class="settings-card-group settings-testimonial-card" aria-labelledby="settings-testimonial-title">
                <label class="settings-group-title" id="settings-testimonial-title">💬 O meu depoimento</label>
                <p class="settings-toggle-desc">Partilha como a Impactaao te ajudou. A equipa analisa o texto antes de o publicar na tela de visita.</p>
                <p class="settings-toggle-desc" data-testimonial-current role="status" aria-live="polite">A consultar o estado do teu depoimento…</p>
                <form data-testimonial-form novalidate>
                  <label class="settings-label" for="settings-testimonial-body">O teu depoimento</label>
                  <textarea id="settings-testimonial-body" name="body" class="settings-input" rows="4" minlength="30" maxlength="700" required placeholder="Conta a tua experiência com a Impactaao (30 a 700 caracteres)."></textarea>
                  <label class="settings-label" for="settings-testimonial-headline" style="display:block;margin-top:10px;">Área de estudo ou actividade (opcional)</label>
                  <input id="settings-testimonial-headline" name="headline" class="settings-input" maxlength="120" placeholder="Ex.: Estudante de Engenharia Informática" />
                  <label class="impacta-learning-check" style="margin-top:12px;">
                    <input type="checkbox" name="publicNameConsent" required />
                    <span>Autorizo a publicação do meu nome e deste depoimento na tela de visita se for aprovado.</span>
                  </label>
                  <button type="submit" class="btn btn--primary btn--sm" style="margin-top:12px;">Enviar para aprovação</button>
                  <p class="settings-toggle-desc" data-testimonial-feedback role="status" aria-live="polite"></p>
                </form>
              </section>
            ` : ''}
          </div>

          <div style="margin-top:16px; padding-top:12px; border-top:1px solid var(--color-border); display:flex; gap:10px;">
            <button type="button" class="btn btn--primary btn--full btn--lg" id="settings-save-btn" style="border-radius:var(--radius-lg); padding:13px; font-weight:700;">
              💾 Guardar definições
            </button>
          </div>
        </div>
      </div>
    `;
  }

  async _handleAccountSettingsAction(action, button) {
    const confirmation = document.getElementById('settings-account-confirmation');
    const passwordInput = document.getElementById('settings-account-password');
    const deleteWordWrap = document.getElementById('settings-account-delete-word-wrap');
    const deleteWordInput = document.getElementById('settings-account-delete-word');
    const title = document.getElementById('settings-account-confirmation-title');

    if (action === 'delete' || action === 'cancel-deletion') {
      if (!confirmation) return;
      confirmation.dataset.mode = action === 'delete' ? 'delete' : 'cancel';
      confirmation.hidden = false;
      if (deleteWordWrap) deleteWordWrap.hidden = action !== 'delete';
      if (title) title.textContent = action === 'delete'
        ? 'O pedido fica pendente durante 30 dias.'
        : 'Confirma que queres cancelar a eliminação agendada.';
      passwordInput?.focus();
      return;
    }
    if (action === 'dismiss') {
      if (confirmation) confirmation.hidden = true;
      if (passwordInput) passwordInput.value = '';
      if (deleteWordInput) deleteWordInput.value = '';
      return;
    }
    if (action === 'pause') {
      const paused = button?.dataset.paused === 'true';
      try {
        button.disabled = true;
        const result = await window.ImpactaApi.setProfilePaused(paused);
        if (!result?.user) throw new Error('Não foi possível actualizar a visibilidade do perfil.');
        this._applySettingsUser(result.user);
        this.closeSettingsModal();
        if (this.currentPage === 'profile') this._navigate('profile', { force: true, preserveProfileUser: true });
        window.Toast?.success(paused ? 'Perfil pausado e oculto.' : 'Perfil reactivado.');
      } catch (error) {
        window.Toast?.error(error.message || 'Não foi possível actualizar a conta.');
      } finally { if (button) button.disabled = false; }
      return;
    }
    if (action !== 'confirm') return;

    const password = passwordInput?.value || '';
    if (!password) {
      window.Toast?.error('Introduz a palavra-passe actual.');
      passwordInput?.focus();
      return;
    }
    const mode = confirmation?.dataset.mode;
    if (mode === 'delete' && deleteWordInput?.value.trim() !== 'ELIMINAR') {
      window.Toast?.error('Escreve ELIMINAR para confirmar o pedido.');
      deleteWordInput?.focus();
      return;
    }
    const confirmButton = button;
    try {
      confirmButton.disabled = true;
      if (mode === 'delete') {
        const result = await window.ImpactaApi.scheduleAccountDeletion(password, 'ELIMINAR');
        this._applySettingsUser({ deletionScheduledFor: result.deletionScheduledFor, accountPaused: false });
        window.Toast?.success('Eliminação agendada. Podes cancelar durante 30 dias.');
      } else if (mode === 'cancel') {
        const result = await window.ImpactaApi.cancelAccountDeletion(password);
        if (!result?.user) throw new Error('Não foi possível cancelar o pedido.');
        this._applySettingsUser(result.user);
        window.Toast?.success('Pedido de eliminação cancelado.');
      } else return;
      this.closeSettingsModal();
      if (this.currentPage === 'profile') this._navigate('profile', { force: true, preserveProfileUser: true });
    } catch (error) {
      window.Toast?.error(error.message || 'Não foi possível actualizar o estado da conta.');
    } finally { if (confirmButton) confirmButton.disabled = false; }
  }

  _applySettingsUser(user) {
    const current = IMPACTA_DATA.currentUser;
    const previousFeedProfile = JSON.stringify({
      categories: current?.feedFilters?.categories || [], role: current?.role || '',
      area: current?.contentArea || '', creator: Boolean(current?.isContentCreator),
      contentType: current?.feedFilters?.contentType || 'all'
    });
    if (current) Object.assign(current, user);
    (IMPACTA_DATA.users || []).forEach((item) => {
      if (String(item.id) === String(current?.id)) Object.assign(item, user);
    });
    window.dispatchEvent(new CustomEvent('impacta:profile-settings-saved', { detail: user }));
    const nextFeedProfile = JSON.stringify({
      categories: current?.feedFilters?.categories || [], role: current?.role || '',
      area: current?.contentArea || '', creator: Boolean(current?.isContentCreator),
      contentType: current?.feedFilters?.contentType || 'all'
    });
    if (previousFeedProfile !== nextFeedProfile) {
      window.dispatchEvent(new CustomEvent('impacta:feed-filters-changed', { detail: user.feedFilters || { categories: [] } }));
    }
  }

  _renderLogoutModal() {
    const user = IMPACTA_DATA.currentUser;
    return `
      <div class="modal-overlay" id="logout-modal" role="dialog" aria-modal="true" aria-label="Terminar Sessão">
        <div class="bottom-sheet logout-modal-sheet">
          <div class="bottom-sheet__handle"></div>

          <div class="logout-modal-content">
            <div class="logout-avatar-box">
              <div class="avatar avatar--lg logout-modal-avatar" id="logout-avatar-el">
                ${user.avatarUrl
                  ? `<img src="${user.avatarUrl}" alt="${user.name}" class="profile-avatar-img" />`
                  : `<div class="avatar-placeholder">${user.initials}</div>`
                }
              </div>
              <h2 class="logout-modal-title">Terminar sessão?</h2>
              <p class="logout-modal-copy">
                Tens a certeza de que desejas sair da conta de <strong>${user.name}</strong>?
              </p>
            </div>

            <div class="logout-modal-actions">
              <button type="button" class="btn logout-confirm-btn" id="logout-confirm-btn">
                Terminar sessão
              </button>
              <button type="button" class="btn btn--ghost logout-cancel-btn" id="logout-cancel-btn">
                Cancelar
              </button>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  _renderFilterPanel() {
    const t = (k) => window.I18n ? window.I18n.t(k) : k;
    return `
      <div class="filter-panel-overlay" id="filter-overlay">
        <div class="filter-panel" id="filter-panel">
          <div class="filter-panel__handle"></div>
          <div class="filter-panel__header">
            <h2 class="filter-panel__title">🔍 ${t('actions.filterTitle')}</h2>
            <button class="filter-panel__close" id="filter-close">${ICONS.close}</button>
          </div>

          <div class="filter-section">
            <p class="filter-section__label">Tipo de conteúdo</p>
            <div class="filter-chips">
              <button type="button" class="chip active" data-filter-type="all">${t('tabs.all')}</button>
              <button type="button" class="chip" data-filter-type="posts">${t('tabs.posts')}</button>
              <button type="button" class="chip" data-filter-type="users">${t('tabs.students')}</button>
              <button type="button" class="chip" data-filter-type="communities">${t('communities.title')}</button>
            </div>
          </div>

          <div class="filter-section">
            <p class="filter-section__label">Universidade ou instituto</p>
            <select class="filter-select" id="filter-institution" aria-label="Selecionar universidade">
              <option value="">Todas as instituições</option>
              ${(IMPACTA_DATA.institutions || []).map((institution) => `<option value="${escapeHTML(institution.id)}">${escapeHTML(institution.name)}</option>`).join('')}
            </select>
          </div>

          <div class="filter-section">
            <p class="filter-section__label">Ordenar por</p>
            <div class="filter-sort-chips">
              <button type="button" class="filter-sort-chip active" data-filter-sort="relevant">${t('actions.sortRelevant')}</button>
              <button type="button" class="filter-sort-chip" data-filter-sort="latest">${t('actions.sortRecent')}</button>
              <button type="button" class="filter-sort-chip" data-filter-sort="popular">${t('actions.sortPopular')}</button>
            </div>
          </div>

          <button class="btn btn--primary btn--full" id="apply-filters" style="margin-top: 8px; border-radius: var(--radius-lg); padding: 14px;">
            ${t('actions.applyFilters')}
          </button>
        </div>
      </div>
    `;
  }

  _renderCreateModal() {
    return `
      <div class="modal-overlay" id="create-modal" role="dialog" aria-modal="true" aria-label="Criar publicação">
        <div class="bottom-sheet">
          <div class="bottom-sheet__handle"></div>

          <!-- Cabeçalho -->
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:24px; flex-shrink:0;">
            <div>
              <h2 style="font-size:18px; font-weight:800; color:var(--color-text-primary); line-height:1.2;">✨ O que queres partilhar?</h2>
              <p style="font-size:12px; color:var(--color-text-muted); margin-top:3px; font-weight:400;">Escolhe o tipo de publicação</p>
            </div>
            <button class="filter-panel__close" id="create-modal-close" aria-label="Fechar modal">${ICONS.close}</button>
          </div>

          <!-- Opções -->
          <div style="display:flex; gap:10px; flex-direction:column; flex:1;">
            <button class="modal-option-btn" id="btn-create-write">
              <span class="modal-opt-icon">✏️</span>
              <div style="flex:1; min-width:0;">
                <div style="font-weight:700; font-size:14px; color:var(--color-text-primary);">Pergunta ou publicação</div>
                <div style="font-size:12px; color:var(--color-text-muted); font-weight:400; margin-top:2px; line-height:1.4;">Partilha uma pergunta, ideia ou dica de estudo</div>
              </div>
            </button>
            <button class="modal-option-btn" id="btn-create-video">
              <span class="modal-opt-icon">🎥</span>
              <div style="flex:1; min-width:0;">
                <div style="font-weight:700; font-size:14px; color:var(--color-text-primary);">Vídeo curto ou dica</div>
                <div style="font-size:12px; color:var(--color-text-muted); font-weight:400; margin-top:2px; line-height:1.4;">Partilha um vídeo de estudo com até 60 segundos</div>
              </div>
            </button>
            <button class="modal-option-btn" id="btn-create-resource">
              <span class="modal-opt-icon">📚</span>
              <div style="flex:1; min-width:0;">
                <div style="font-weight:700; font-size:14px; color:var(--color-text-primary);">Material de estudo ou ficheiro PDF</div>
                <div style="font-size:12px; color:var(--color-text-muted); font-weight:400; margin-top:2px; line-height:1.4;">Partilha exames resolvidos, resumos e livros digitais</div>
              </div>
            </button>
          </div>

          <!-- Cancelar -->
          <button class="btn btn--ghost" id="create-modal-cancel"
            style="width:100%; margin-top:16px; color:var(--color-text-muted); font-weight:600; padding:13px; border-radius:14px; font-size:14px; flex-shrink:0;">
            Cancelar
          </button>
        </div>
      </div>
    `;
  }

  // ── Navegação & Atualização Visual ─────────────────────────
  _navigate(pageId, options = {}) {
    if (pageId === 'admin') {
      void this._openAdminWithFreshProfile();
      return;
    }
    if (!this.pages.includes(pageId)) return;
    let forceRender = Boolean(options.force);
    if (pageId === 'profile' && !options.preserveProfileUser) {
      forceRender = this.modules.profile?.showOwnProfile() || forceRender;
    }
    const samePage = pageId === this.currentPage;
    if (samePage && pageId !== 'home' && !forceRender) return;

    if (!samePage) {
      this._closeTransientOverlays();
      this.previousPage = this.currentPage;
    }
    this.currentPage  = pageId;
    window.InboxModule?.startUnreadSync?.();
    document.documentElement.classList.toggle('impacta-reels-view', pageId === 'reels');

    document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));

    let target = document.getElementById(`page-${pageId}`);
    if (!target && pageId === 'admin') {
      const pagesContainer = document.getElementById('pages-container');
      if (pagesContainer) {
        target = document.createElement('section');
        target.id = 'page-admin';
        target.className = 'page';
        pagesContainer.appendChild(target);
      }
    }
    if (target) {
      const wasRendered = target.dataset.rendered === 'true';
      if (forceRender) delete target.dataset.rendered;
      target.classList.add('active');
      this._renderPage(pageId, target);
      if (wasRendered) this.modules[pageId]?.onActivate?.(target);
    }

    this._updateNav(pageId);
    this._updateTopbar(pageId);
    this._updateDocumentTitle(pageId);
    this._syncPageBack(pageId);

    const container = document.getElementById('pages-container');
    if (container) container.scrollTop = 0;

    const pagesContainer = document.getElementById('pages-container');
    const topbar = document.getElementById('topbar');
    if (pageId === 'reels') {
      pagesContainer.classList.add('no-topbar');
      topbar.style.display = 'none';
    } else {
      pagesContainer.classList.remove('no-topbar');
      topbar.style.display = '';
    }
  }

  _closeTransientOverlays() {
    this.closeInfoModal();
    this.closeCreateModal();
    this.closeLangModal();
    this.closeSettingsModal();
    this.closeLogoutModal();
    this.closeFilterPanel();
    window.ImpactaDialogs?.close?.(null);
    window.CommentModal?.close?.();
    window.CreatePostModal?.close?.();
    window.DocPreviewModal?.close?.();
    window.ShareModal?.close?.();

    document.querySelectorAll('.modal-overlay.open, .filter-panel-overlay.open, #settings-modal-backdrop.open')
      .forEach((overlay) => {
        overlay.classList.remove('open');
        if (overlay.id === 'info-modal') overlay.setAttribute('aria-hidden', 'true');
      });
    document.body.classList.remove('modal-open', 'logout-modal-open');
  }

  _syncPageBack(pageId) {
    let button = document.getElementById('global-page-back');
    const page = document.getElementById(`page-${pageId}`);
    const pageContent = pageId === 'reels'
      ? (document.querySelector('.impacta-videos-main-page') || page?.querySelector('.page-content') || page)
      : (page?.querySelector('.page-content') || page);
    const localBack = pageContent && Array.from(pageContent.querySelectorAll('[data-action="go-back"]'))
      .some((item) => item !== button);

    if (pageId === 'home' || !pageContent || localBack) {
      const oldSlot = button?.parentElement?.classList.contains('page-back-slot') ? button.parentElement : null;
      button?.remove();
      oldSlot?.remove();
      return;
    }

    if (!button) {
      button = document.createElement('button');
      button.id = 'global-page-back';
      button.type = 'button';
      button.className = 'global-page-back';
      button.dataset.action = 'go-back';
      button.setAttribute('aria-label', 'Voltar à página anterior');
      button.title = 'Voltar';
      button.innerHTML = ICONS.arrowLeft;
      button.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        this._navigate(this.previousPage || 'discover');
      });
    }

    const oldSlot = button.parentElement?.classList.contains('page-back-slot') ? button.parentElement : null;
    let slot = pageContent.querySelector(':scope > .page-back-slot');
    if (!slot) {
      slot = document.createElement('div');
      slot.className = 'page-back-slot';
      pageContent.insertBefore(slot, pageContent.firstChild);
    }
    if (button.parentElement !== slot) slot.appendChild(button);
    if (oldSlot && oldSlot !== slot) oldSlot.remove();
    button.hidden = false;
  }

  async _openAdminWithFreshProfile() {
    try {
      const session = await window.ImpactaApi.me({ timeoutMs: 8000, cache: 'no-store' });
      if (!session?.user?.id) {
        throw new Error('Não foi possível confirmar a tua sessão. Inicia sessão novamente.');
      }

      // O acesso administrativo é decidido pela rota protegida, não por dados do perfil em cache.
      await window.ImpactaApi.adminData('overview', { days: 7 });
      window.location.assign(new URL('admin.html', window.location.href).href);
    } catch (error) {
      window.Toast?.error(error?.message || 'Não foi possível confirmar o acesso à administração. Tenta novamente.');
    }
  }

  _hasAdminAccess() {
    const user = window.IMPACTA_DATA?.currentUser;
    return user?.isAdmin === true || user?.roles?.includes('admin') === true;
  }

  _renderPage(pageId, container) {
    if (!container.dataset.rendered || pageId === 'home' || pageId === 'admin') {
      const module = this.modules[pageId];
      if (module && typeof module.render === 'function') {
        container.innerHTML = module.render();
        window.I18n?.applyDOM(container);
        if (typeof module.afterRender === 'function') module.afterRender(container);
      }
      if (pageId !== 'home') container.dataset.rendered = 'true';
    }
  }

  _setupFooterReveal() {
    const scroller = document.getElementById('pages-container');
    const footer = document.getElementById('impacta-footer');
    const hideButton = document.getElementById('impacta-footer-hide');
    const showButton = document.getElementById('impacta-footer-show');
    if (!scroller || !footer) return;
    const announceFooterToggleState = () => window.dispatchEvent(new Event('impacta:footer-toggle-state'));
    document.getElementById('impacta-newsletter-form')?.addEventListener('submit', (event) => {
      event.preventDefault();
      const status = document.getElementById('impacta-newsletter-status');
      if (!status) return;
      status.hidden = false;
      status.dataset.i18n = 'auth.newsletterUnavailable';
      status.textContent = window.I18n?.t('auth.newsletterUnavailable') || 'A lista de novidades ainda não está ligada.';
    });
    const year = document.getElementById('impacta-footer-year');
    if (year) year.textContent = String(new Date().getFullYear());

    let hiddenByChoice = true;
    try {
      const savedVisibility = sessionStorage.getItem('impacta.footerHiddenSession');
      if (savedVisibility !== null) hiddenByChoice = savedVisibility === 'true';
    } catch (_) {}
    footer.hidden = hiddenByChoice;
    if (showButton) showButton.hidden = !hiddenByChoice;
    if (!hiddenByChoice) footer.classList.add('is-visible');
    announceFooterToggleState();

    hideButton?.addEventListener('click', () => {
      hiddenByChoice = true;
      try { sessionStorage.setItem('impacta.footerHiddenSession', 'true'); } catch (_) {}
      footer.classList.remove('is-visible');
      window.setTimeout(() => {
        if (hiddenByChoice) footer.hidden = true;
      }, 420);
      if (showButton) showButton.hidden = false;
      announceFooterToggleState();
    });
    showButton?.addEventListener('click', () => {
      hiddenByChoice = false;
      try { sessionStorage.setItem('impacta.footerHiddenSession', 'false'); } catch (_) {}
      showButton.hidden = true;
      document.getElementById('user-context-menu')?.classList.remove('open');
      footer.hidden = false;
      announceFooterToggleState();
      window.requestAnimationFrame(() => {
        if (!hiddenByChoice) footer.classList.add('is-visible');
      });
    });
  }

  _updateNav(pageId) {
    const navMap = { home: 'home', reels: 'reels', discover: 'discover', jobs: 'jobs', games: 'games', inbox: 'inbox', profile: 'profile', search: 'discover', users: 'discover', communities: 'communities', institutions: 'discover', admin: 'profile', info: 'home' };
    const activeNav = navMap[pageId] || pageId;
    const t = (k) => window.I18n ? window.I18n.t(k) : k;

    // Atualizar menu móvel
    document.querySelectorAll('.bottom-nav .nav-item[data-nav]').forEach(btn => {
      const isActive = btn.dataset.nav === activeNav;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-current', isActive ? 'page' : 'false');
    });

    // Actualiza o menu do computador.
    document.querySelectorAll('.desktop-menu-btn[data-nav]').forEach(btn => {
      const isActive = btn.dataset.nav === activeNav;
      btn.classList.toggle('active', isActive);
      const iconEl = btn.querySelector('.nav-icon');
      if (iconEl) {
        if (btn.dataset.nav === 'home') iconEl.innerHTML = isActive ? ICONS.homeFill : ICONS.home;
        if (btn.dataset.nav === 'discover') iconEl.innerHTML = isActive ? ICONS.discoverFill : ICONS.discover;
        if (btn.dataset.nav === 'inbox') iconEl.innerHTML = isActive ? ICONS.inboxFill : ICONS.inbox;
      }
    });

    // Actualiza a etiqueta do utilizador no computador.
    const userPill = document.querySelector('.desktop-user-pill');
    if (userPill) {
      userPill.classList.toggle('active', activeNav === 'profile');
    }
    this.updateUnreadBadges();
  }

  _updateTopbar(pageId) {
    const defaultCfg = { type: 'logo', actions: ['lang', 'search', 'bell'] };
    const cfg = this.topbarConfig[pageId] || defaultCfg;
    const logo    = document.getElementById('topbar-logo');
    const backBtn = document.getElementById('topbar-back');
    const title   = document.getElementById('topbar-title');
    const actions = document.getElementById('topbar-actions');
    const topbar  = document.getElementById('topbar');
    const t = (k) => window.I18n ? window.I18n.t(k) : k;
    const unreadCount = this._unreadNotificationsCount();

    // Cabeçalho unificado idêntico em todas as telas do Impactaao
    if (topbar)  topbar.style.display = 'flex';
    if (logo)    logo.style.display = 'flex';
    if (backBtn) backBtn.style.display = 'none';
    if (title)   title.style.display = 'none';

    // Logo sempre clicável para voltar ao feed inicial
    if (logo) {
      logo.style.cursor = 'pointer';
      logo.onclick = () => this._navigate('home');
    }

    const actionMap = {
      lang:   `<button class="topbar__btn" aria-label="Idioma" id="topbar-lang-btn" style="color:var(--color-primary);">${ICONS.globe || '🌐'}</button>`,
      search: `<button class="topbar__btn" aria-label="Pesquisa" id="topbar-search-btn">${ICONS.search}</button>`,
      bell:   `<button class="topbar__btn" aria-label="Notificações" id="topbar-notifications-btn" data-action="notifications" style="position:relative">
                  ${ICONS.bell}
                  ${unreadCount ? `<span class="notification-count-badge" data-notification-count aria-hidden="true">${unreadCount > 99 ? '99+' : unreadCount}</span>` : ''}
               </button>`,
      filter: `<button class="topbar__btn" aria-label="Filtro" id="topbar-filter-btn">${ICONS.filter}</button>`,
      edit:   `<button class="topbar__btn" aria-label="Nova Mensagem">${ICONS.newMsg}</button>`,
    };

    if (actions) {
      actions.innerHTML = (cfg.actions && cfg.actions.length ? cfg.actions : defaultCfg.actions)
        .map(a => actionMap[a] || '')
        .join('');
    }

    const langBtn = document.getElementById('topbar-lang-btn');
    if (langBtn) langBtn.onclick = () => this.openLangModal();

    const searchBtn = document.getElementById('topbar-search-btn');
    if (searchBtn) searchBtn.onclick = () => this._navigate('search');

    const filterBtn = document.getElementById('topbar-filter-btn');
    if (filterBtn) filterBtn.onclick = () => this.openFilterPanel();
  }

  _updateDocumentTitle(pageId = this.currentPage) {
    const titleKeys = {
      home: 'pageTitleHome',
      reels: 'pageTitleVideos',
      discover: 'pageTitleExplore',
      inbox: 'pageTitleMessages',
      profile: 'pageTitleProfile',
      search: 'pageTitleSearch',
      users: 'pageTitlePeople',
      communities: 'pageTitleCommunities',
      institutions: 'pageTitleInstitutions'
    };
    if (pageId === 'games') {
      document.title = 'Jogos educativos | Impactaao';
      return document.title;
    }
    const pageTitle = pageId === 'jobs'
      ? 'Vagas e estágios'
      : (window.I18n?.t(`ui.${titleKeys[pageId] || titleKeys.home}`) || 'Feed');
    document.title = `${pageTitle} | Impactaao`;
    return document.title;
  }

  _updateDesktopWidgets() {
    const t = (k) => window.I18n ? window.I18n.t(k) : k;
    document.querySelectorAll('[data-i18n]').forEach(el => {
      const key = el.dataset.i18n;
      if (key) el.textContent = t(key);
    });
  }

  _initModules() {
    this.modules = {
      home:        window.FeedModule,
      reels:       window.ReelsModule,
      discover:    window.DiscoverModule,
      inbox:       window.InboxModule,
      games:       window.GamesModule,
      profile:     window.ProfileModule,
      search:      window.SearchModule,
      users:       window.UsersModule,
      communities: window.CommunitiesModule,
      institutions: window.InstitutionsDirectoryModule,
      jobs:        window.JobsModule,
    };
  }

  _bindGlobal() {
    // Trata o cancelamento da saída antes dos restantes controladores de clique.
    document.addEventListener('click', (event) => {
      const cancelButton = event.target instanceof Element
        ? event.target.closest('#logout-modal [data-logout-cancel]')
        : null;
      if (!cancelButton) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      this.closeLogoutModal();
    }, true);
    // Cliques de navegação no telemóvel e no computador.
    document.addEventListener('click', (e) => {
      const infoClose = e.target.closest('[data-info-close]');
      if (infoClose) {
        this.closeInfoModal();
        return;
      }
      // O botão de opções fica dentro de um cartão de perfil clicável.
      // Este clique não deve abrir o perfil.
      if (e.target.closest(
        '#desktop-user-more-btn, .desktop-user-more-btn, #impacta-menu-toggle, #menu-toggle, #sidebar-toggle, #impacta-sidebar-toggle, .menu-toggle, .sidebar-toggle, [data-menu-toggle], [aria-controls*="sidebar"], [aria-controls*="menu"]'
      )) return;
      // O botão dos três pontos abre apenas o menu de opções do perfil.
      if (e.target.closest('#desktop-user-more-btn, .desktop-user-more-btn')) return;

      if (e.defaultPrevented) return;

      const cancelButton = e.target.closest('button, [role="button"]');
      if (cancelButton && cancelButton.textContent.trim().toLocaleLowerCase() === 'cancelar') {
        let parent = cancelButton.parentElement;
        let isLogoutDialog = false;
        while (parent && parent !== document.body) {
          const dialogText = (parent.innerText || parent.textContent || '').toLocaleLowerCase();
          if (dialogText.includes('terminar sessão') && dialogText.includes('cancelar')) {
            isLogoutDialog = true;
            break;
          }
          parent = parent.parentElement;
        }
        if (isLogoutDialog) {
          e.preventDefault();
          e.stopImmediatePropagation();
          return;
        }
      }

      const navBtn = e.target.closest('[data-nav]');
      const clickedControl = e.target.closest('button, a, input, select, [role="button"], [data-action], [data-modal-open], [data-modal-close]');
      const parentControl = clickedControl?.parentElement?.closest('button, a, [role="button"], [data-nav], [data-action]');
      if (parentControl && parentControl !== clickedControl) return;
      const nestedControl = e.target.closest('button, a, input, select, [role="button"], [data-action], [data-modal-open], [data-modal-close]');
      if (navBtn && nestedControl && navBtn !== nestedControl) return;
      if (navBtn) {
        if (navBtn.dataset.nav === 'info') {
          e.preventDefault();
          this.openInfoModal(navBtn.dataset.infoTarget || '');
          return;
        }
        if (navBtn.dataset.nav === 'admin') {
          e.preventDefault();
          if (this._hasAdminAccess()) this._navigate('admin', { force: true });
          else void this._openAdminWithFreshProfile();
          return;
        }
        this._navigate(navBtn.dataset.nav);
        return;
      }
    });

    // Botão de criação no computador.
    const desktopCreate = document.getElementById('desktop-create-btn');
    if (desktopCreate) {
      desktopCreate.onclick = () => window.CreatePostModal?.open('text');
    }

    // Menu de opções no cartão de perfil do computador.
    const ctxMenuBtn = document.getElementById('desktop-user-more-btn');
    const ctxMenu = document.getElementById('user-context-menu');
    if (ctxMenuBtn && ctxMenu) {
      ctxMenuBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        ctxMenu.classList.toggle('open');
        if (window.Haptic) window.Haptic.light();
      });

      document.addEventListener('click', (e) => {
        if (!ctxMenu.contains(e.target) && e.target !== ctxMenuBtn) {
          ctxMenu.classList.remove('open');
        }
      });

      ctxMenu.querySelectorAll('[data-ctx-action]').forEach(item => {
        item.addEventListener('click', async (e) => {
          e.stopPropagation();
          const action = item.dataset.ctxAction;
          ctxMenu.classList.remove('open');
          if (action === 'settings') {
            this.openSettingsModal();
          } else if (action === 'lang') {
            this.openLangModal();
          } else if (action === 'switch-account') {
            try {
              await window.ImpactaApi.logout();
              window.location.replace('login.html');
            } catch (error) {
              if (window.Toast) window.Toast.error(error.message);
            }
          } else if (action === 'logout') {
            this.openLogoutModal();
          }
          if (window.Haptic) window.Haptic.medium();
        });
      });
    }

    // Botão de criação na navegação móvel.
    const createBtn = document.getElementById('nav-create');
    if (createBtn) {
      createBtn.addEventListener('click', () => window.CreatePostModal?.open('text'));
    }

    // Fecha qualquer janela aberta ao premir Escape.
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        this.closeInfoModal();
        this.closeCreateModal();
        this.closeLangModal();
        this.closeSettingsModal();
        this.closeLogoutModal();
        this.closeFilterPanel();
        if (window.CreatePostModal) window.CreatePostModal.close();
        if (window.CommentModal) window.CommentModal.close();
        if (window.DocPreviewModal) window.DocPreviewModal.close();
        return;
      }

      const infoModal = document.getElementById('info-modal');
      if (e.key === 'Tab' && infoModal?.classList.contains('open')) {
        const dialog = infoModal.querySelector('[role="dialog"]');
        const focusable = Array.from(infoModal.querySelectorAll('button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])'))
          .filter(el => !el.hidden && !el.closest('[hidden]') && el.getAttribute('aria-hidden') !== 'true');
        if (!focusable.length) {
          e.preventDefault();
          dialog?.focus();
          return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && (document.activeElement === first || !infoModal.contains(document.activeElement))) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && (document.activeElement === last || !infoModal.contains(document.activeElement))) {
          e.preventDefault();
          first.focus();
        }
      }
    });

    const infoModal = document.getElementById('info-modal');
    infoModal?.addEventListener('click', (e) => {
      if (e.target === infoModal) this.closeInfoModal();
    });

    const createClose = document.getElementById('create-modal-close');
    if (createClose) createClose.addEventListener('click', () => this.closeCreateModal());

    const createCancel = document.getElementById('create-modal-cancel');
    if (createCancel) createCancel.addEventListener('click', () => this.closeCreateModal());

    const createModal = document.getElementById('create-modal');
    if (createModal) {
      createModal.addEventListener('click', (e) => {
        if (e.target === createModal) this.closeCreateModal();
      });
    }

    const btnCreateWrite = document.getElementById('btn-create-write');
    if (btnCreateWrite) btnCreateWrite.onclick = () => {
      this.closeCreateModal();
      if (window.CreatePostModal) window.CreatePostModal.open('text');
    };

    const btnCreateVideo = document.getElementById('btn-create-video');
    if (btnCreateVideo) btnCreateVideo.onclick = () => {
      this.closeCreateModal();
      if (window.CreatePostModal) window.CreatePostModal.open('video');
    };

    const btnCreateResource = document.getElementById('btn-create-resource');
    if (btnCreateResource) btnCreateResource.onclick = () => {
      this.closeCreateModal();
      if (window.CreatePostModal) window.CreatePostModal.open('pdf');
    };

    // Eventos do modal de idioma.
    const langModal = document.getElementById('lang-modal');
    const langClose = document.getElementById('lang-modal-close');
    if (langModal) langModal.addEventListener('click', (e) => {
      if (e.target === langModal) this.closeLangModal();
    });
    if (langClose) langClose.addEventListener('click', () => this.closeLangModal());

    document.querySelectorAll('[data-set-lang]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const lang = btn.dataset.setLang;
        const languageButtons = [...document.querySelectorAll('[data-set-lang]')];
        languageButtons.forEach(button => { button.disabled = true; });
        window.I18n?.setLanguage(lang);
        this.closeLangModal();
        try {
          const result = await window.ImpactaApi.updateProfile({ preferredLang: lang });
          if (!result?.user) throw new Error('Não foi possível guardar a preferência de idioma.');
          this._applySettingsUser(result.user);
        } catch (error) {
          window.Toast?.error(`O idioma mudou neste aparelho, mas não foi guardado na conta. ${error.message || ''}`.trim());
        } finally {
          languageButtons.forEach(button => { button.disabled = false; });
        }
      });
    });

    // Eventos do modal de definições.
    const settingsModal = document.getElementById('settings-modal');
    const settingsClose = document.getElementById('settings-modal-close');
    if (settingsModal) {
      const normalizeAreaText = (value) => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-AO').replace(/\s+/g, ' ').trim();
      const updateFeedFilterCount = () => {
        const count = settingsModal.querySelector('[data-feed-filter-count]');
        if (count) count.textContent = `${settingsModal.querySelectorAll('[data-feed-filter-checkbox]:checked').length}/3 seleccionados`;
      };
      const areaSearch = settingsModal.querySelector('#settings-feed-area-search');
      areaSearch?.addEventListener('input', () => {
        const query = normalizeAreaText(areaSearch.value);
        settingsModal.querySelectorAll('[data-feed-area-option]').forEach((option) => {
          option.hidden = Boolean(query) && !normalizeAreaText(option.dataset.areaSearch).includes(query);
        });
      });
      const addAreaFilter = () => {
        const term = String(areaSearch?.value || '').replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80);
        if (term.length < 2) { window.Toast?.error('Escreve uma área com pelo menos 2 letras.'); areaSearch?.focus(); return; }
        const normalizedTerm = normalizeAreaText(term);
        const catalogMatch = [...settingsModal.querySelectorAll('#settings-feed-area-options option')]
          .find((option) => normalizeAreaText(option.value) === normalizedTerm || option.dataset.areaKey === normalizedTerm);
        const category = catalogMatch ? `area:${catalogMatch.dataset.areaKey}` : `area:custom:${term}`;
        const input = [...settingsModal.querySelectorAll('[data-feed-filter-checkbox]')].find((item) => item.value === category);
        if (input?.checked) return;
        if (settingsModal.querySelectorAll('[data-feed-filter-checkbox]:checked').length >= 3) {
          window.Toast?.error('Podes escolher no máximo 3 critérios.'); return;
        }
        if (input) input.checked = true;
        else {
          const option = document.createElement('label');
          option.className = 'impacta-learning-check';
          option.dataset.feedAreaOption = '';
          option.dataset.areaSearch = normalizedTerm;
          const customInput = document.createElement('input');
          customInput.type = 'checkbox'; customInput.checked = true;
          customInput.dataset.feedFilterCheckbox = ''; customInput.value = category;
          const label = document.createElement('span'); label.textContent = term;
          option.append(customInput, label);
          settingsModal.querySelector('[data-feed-area-options-container]')?.append(option);
        }
        if (areaSearch) { areaSearch.value = ''; areaSearch.dispatchEvent(new Event('input', { bubbles: true })); }
        updateFeedFilterCount();
      };
      settingsModal.querySelector('[data-feed-area-add]')?.addEventListener('click', addAreaFilter);
      areaSearch?.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') { event.preventDefault(); addAreaFilter(); }
      });
      settingsModal.addEventListener('click', (e) => {
        if (e.target === settingsModal) this.closeSettingsModal();
        const button = e.target.closest('[data-two-factor-action]');
        if (button) void this._handleTwoFactorAction(button.dataset.twoFactorAction);
        if (e.target.closest('[data-two-factor-copy-secret]')) void this._copyTwoFactorText(this.twoFactorEnrollment?.secret || '');
        if (e.target.closest('[data-two-factor-copy-recovery]')) void this._copyTwoFactorText(this.twoFactorRecoveryCodes.join('\n'));
        const accountButton = e.target.closest('[data-account-action]');
        if (accountButton) void this._handleAccountSettingsAction(accountButton.dataset.accountAction, accountButton);
        if (e.target.closest('[data-feed-filter-clear]')) {
          settingsModal.querySelectorAll('[data-feed-filter-checkbox]').forEach((input) => { input.checked = false; });
          if (areaSearch) { areaSearch.value = ''; areaSearch.dispatchEvent(new Event('input', { bubbles: true })); }
          updateFeedFilterCount();
        }
      });
      settingsModal.addEventListener('change', (e) => {
        const input = e.target.closest('[data-feed-filter-checkbox]');
        if (!input) return;
        const selected = settingsModal.querySelectorAll('[data-feed-filter-checkbox]:checked');
        if (selected.length > 3) {
          input.checked = false;
          window.Toast?.error('Podes escolher no máximo 3 critérios.');
        }
        updateFeedFilterCount();
      });
      settingsModal.addEventListener('submit', (event) => {
        const form = event.target.closest('[data-platform-suggestion-form]');
        if (form) {
          event.preventDefault();
          void this._submitPlatformSuggestion(form);
          return;
        }
        const testimonialForm = event.target.closest('[data-testimonial-form]');
        if (testimonialForm) {
          event.preventDefault();
          void this._submitTestimonial(testimonialForm);
        }
      });
    }
    if (settingsClose) settingsClose.addEventListener('click', () => this.closeSettingsModal());

    // Seleção de idioma preferido dentro de definições
    let selectedSettingsLang = ['pt-AO', 'en', 'fr'].includes(IMPACTA_DATA.currentUser.preferredLang)
      ? IMPACTA_DATA.currentUser.preferredLang
      : (['pt-AO', 'en', 'fr'].includes(window.I18n?.currentLang) ? window.I18n.currentLang : 'pt-AO');
    document.querySelectorAll('[data-settings-lang]').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-settings-lang]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        selectedSettingsLang = btn.dataset.settingsLang;
        if (window.Haptic) window.Haptic.light();
      });
    });

    // Categoria do perfil: os campos académicos só aparecem para estudante/docente.
    document.querySelectorAll('[data-academic-role]').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-academic-role]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        const role = btn.dataset.academicRole;
        const isStudent = role === 'student';
        const isProf = role === 'professor';
        const isCreator = role === 'creator';
        const stuFields = document.getElementById('settings-student-fields');
        const teachFields = document.getElementById('settings-teacher-fields');
        const otherFields = document.getElementById('settings-other-role-fields');
        document.querySelectorAll('.settings-input-row.settings-academic-field').forEach((field) => {
          field.style.display = field.id === 'settings-institution-field' || !isCreator ? 'flex' : 'none';
        });
        const customSchool = document.getElementById('settings-custom-school-box');
        if (customSchool) customSchool.style.display = document.getElementById('settings-university-select')?.value === 'other' ? 'flex' : 'none';
        if (stuFields) stuFields.style.display = isStudent ? 'flex' : 'none';
        if (teachFields) teachFields.style.display = isProf ? 'flex' : 'none';
        if (otherFields) otherFields.style.display = isCreator ? 'block' : 'none';
        if (window.Haptic) window.Haptic.light();
      });
    });

    // Escola personalizada: mostrar caixa quando "outra" selecionada
    const uniSelectEl = document.getElementById('settings-university-select');
    const schoolProvinceEl = document.getElementById('settings-school-province');
    if (schoolProvinceEl?.dataset.selectedProvince) schoolProvinceEl.value = schoolProvinceEl.dataset.selectedProvince;
    if (uniSelectEl) {
      uniSelectEl.addEventListener('change', () => {
        const customBox = document.getElementById('settings-custom-school-box');
        if (customBox) customBox.style.display = uniSelectEl.value === 'other' ? 'flex' : 'none';
      });
    }

    const settingsSave = document.getElementById('settings-save-btn');
    if (settingsSave) {
      settingsSave.addEventListener('click', async () => {
        const savedUser = IMPACTA_DATA.currentUser;
        const accountType = document.querySelector('[data-academic-role].active')?.dataset.academicRole || savedUser.role || 'student';
        const profile = {
          accountType,
          academicMajor: document.getElementById('settings-major-input')?.value.trim() || '',
          academicYear: document.getElementById('settings-year-select')?.value || '',
          bio: document.getElementById('settings-bio-input')?.value.trim() || '',
          city: document.getElementById('settings-location-input')?.value.trim() || '',
          province: document.getElementById('settings-province-input')?.value.trim() || '',
          preferredLang: selectedSettingsLang,
          profileVisibility: document.getElementById('settings-privacy-select')?.value || savedUser.studyPrivacy || 'public',
          identityLabel: document.getElementById('profileIdentityLabel')?.value.trim() ?? savedUser.identityLabel ?? '',
          profileDetails: {
            degree: document.getElementById('settings-teacher-degree')?.value || '',
            department: document.getElementById('settings-teacher-dept')?.value.trim() || '',
            teachingCourses: document.getElementById('settings-teacher-courses')?.value.trim() || '',
            officeHours: document.getElementById('settings-teacher-hours')?.value.trim() || '',
            feedArea: document.getElementById('settings-content-area')?.value || '',
            contentCreator: Boolean(document.getElementById('settings-content-creator')?.checked)
          },
          feedFilters: {
            categories: [...document.querySelectorAll('[data-feed-filter-checkbox]:checked')].map((input) => input.value),
            contentType: document.getElementById('settings-feed-content-type')?.value || 'all'
          },
          socialLinks: {
            linkedin: document.getElementById('settings-social-linkedin')?.value.trim() || '',
            github: document.getElementById('settings-social-github')?.value.trim() || '',
            instagram: document.getElementById('settings-social-instagram')?.value.trim() || '',
            whatsapp: document.getElementById('settings-social-whatsapp')?.value.trim() || ''
          },
          showSocialLinks: Boolean(document.getElementById('settings-toggle-showsocials')?.checked),
          emailNotifications: savedUser.emailNotifications !== false,
          pushNotifications: savedUser.pushNotifications !== false,
          connectionMode: document.getElementById('settings-connection-mode')?.value || savedUser.connectionMode || 'automatic'
          ,learningPreferences: {
            offlineBudgetMb: Number(document.getElementById('settings-offline-budget')?.value || 250),
            wifiOnly: Boolean(document.getElementById('settings-wifi-only')?.checked),
            packageScope: document.getElementById('settings-package-scope')?.value || 'library',
            offlinePackages: Array.isArray(savedUser.learningPreferences?.offlinePackages) ? savedUser.learningPreferences.offlinePackages : []
          },
          accessibilityPreferences: {
            textSize: document.getElementById('settings-text-size')?.value || 'normal',
            highContrast: Boolean(document.querySelector('[data-accessibility-option="highContrast"]')?.checked),
            reduceMotion: Boolean(document.querySelector('[data-accessibility-option="reduceMotion"]')?.checked),
            captions: Boolean(document.querySelector('[data-accessibility-option="captions"]')?.checked),
            readAloud: Boolean(document.querySelector('[data-accessibility-option="readAloud"]')?.checked),
            largeTargets: Boolean(document.querySelector('[data-accessibility-option="largeTargets"]')?.checked),
            easyReading: Boolean(document.querySelector('[data-accessibility-option="easyReading"]')?.checked)
          }
        };
          const institutionSelection = document.getElementById('settings-university-select')?.value || '';
          if (institutionSelection === 'other') {
            const customNameInput = document.getElementById('settings-custom-school-name');
            const customInstitutionName = customNameInput?.value.trim() || '';
            if (customInstitutionName.length < 2) {
              if (window.Toast) window.Toast.error('Escreve o nome da instituição.');
              customNameInput?.focus();
              return;
            }
            profile.institutionId = null;
            profile.customInstitutionName = customInstitutionName;
            profile.customInstitutionProvince = document.getElementById('settings-school-province')?.value || '';
          } else {
            profile.institutionId = institutionSelection || null;
            profile.customInstitutionName = '';
            profile.customInstitutionProvince = '';
          }
        const profileLocaleChanged = selectedSettingsLang && window.I18n && window.I18n.currentLang !== selectedSettingsLang;
        settingsSave.disabled = true;
        try {
          const result = await window.ImpactaApi.updateProfile(profile);
          if (!result?.user) throw new Error('Não foi possível guardar os dados do perfil.');
          this._applySettingsUser(result.user);
          window.ImpactaConnectionMode?.apply(result.user.connectionMode);
          window.ImpactaAccountExperience?.apply(result.user);
          if (profileLocaleChanged) window.I18n.setLanguage(selectedSettingsLang);
          this.closeSettingsModal();
          if (this.currentPage === 'profile') this._navigate('profile', { force: true, preserveProfileUser: true });
          if (window.Toast) window.Toast.success('As definições do perfil foram guardadas.');
          if (window.Haptic) window.Haptic.success();
        } catch (error) {
          if (window.Toast) window.Toast.error(error.message || 'Não foi possível guardar o perfil.');
        } finally {
          settingsSave.disabled = false;
        }
      });
    }
    // Eventos do modal de terminar sessão.
    const logoutModal = document.getElementById('logout-modal');
    const logoutCancel = document.getElementById('logout-cancel-btn');
    const logoutConfirm = document.getElementById('logout-confirm-btn');
    if (logoutModal) {
      logoutModal.addEventListener('click', (e) => {
        if (e.target === logoutModal) this.closeLogoutModal();
      });
    }
    if (logoutCancel) {
      logoutCancel.type = 'button';
      logoutCancel.dataset.logoutCancel = '';
    }
    if (logoutConfirm) {
      logoutConfirm.addEventListener('click', async () => {
        logoutConfirm.disabled = true;
        try {
          await window.ImpactaApi.logout();
        } catch (error) {
          if (window.Toast) window.Toast.error(error.message);
          logoutConfirm.disabled = false;
          return;
        }
        try { sessionStorage.removeItem('impacta.footerHiddenSession'); } catch (_) {}
        this.closeLogoutModal();
        window.location.replace('login.html');
        if (window.Haptic) window.Haptic.medium();
      });
    }

    // Painel de filtros.
    const filterOverlay = document.getElementById('filter-overlay');
    const filterClose   = document.getElementById('filter-close');
    if (filterOverlay) filterOverlay.addEventListener('click', (e) => {
      if (e.target === filterOverlay) this.closeFilterPanel();
    });
    if (filterClose) filterClose.addEventListener('click', () => this.closeFilterPanel());

    const filterPanel = document.getElementById('filter-panel');
    const savedFilters = window.ImpactaDiscoveryFilters || { type: 'all', institutionId: '', sort: 'relevant' };
    filterPanel?.querySelectorAll('[data-filter-type]').forEach((button) => {
      button.classList.toggle('active', button.dataset.filterType === savedFilters.type);
    });
    filterPanel?.querySelectorAll('[data-filter-sort]').forEach((button) => {
      button.classList.toggle('active', button.dataset.filterSort === savedFilters.sort);
    });
    const institutionFilter = document.getElementById('filter-institution');
    if (institutionFilter) institutionFilter.value = savedFilters.institutionId || '';
    filterPanel?.addEventListener('click', (event) => {
      const typeButton = event.target.closest('[data-filter-type]');
      if (typeButton) {
        filterPanel.querySelectorAll('[data-filter-type]').forEach((button) => button.classList.toggle('active', button === typeButton));
      }
      const sortButton = event.target.closest('[data-filter-sort]');
      if (sortButton) {
        filterPanel.querySelectorAll('[data-filter-sort]').forEach((button) => button.classList.toggle('active', button === sortButton));
      }
    });

    const applyFilters = document.getElementById('apply-filters');
    if (applyFilters) applyFilters.addEventListener('click', () => {
      window.ImpactaDiscoveryFilters = {
        type: filterPanel?.querySelector('[data-filter-type].active')?.dataset.filterType || 'all',
        institutionId: institutionFilter?.value || '',
        sort: filterPanel?.querySelector('[data-filter-sort].active')?.dataset.filterSort || 'relevant'
      };
      this.closeFilterPanel();
      if (this.currentPage === 'discover') {
        const container = document.getElementById('page-discover');
        if (container) {
          delete container.dataset.rendered;
          this._renderPage('discover', container);
        }
      }
    });

    document.getElementById('pages-container').addEventListener('click', (e) => {
      this._handleGlobalClick(e);
    });
    document.addEventListener('click', (e) => {
      if (e.target.closest('#pages-container')) return;
      const actionTarget = e.target.closest('[data-action]');
      if (actionTarget && (actionTarget.closest('.desktop-right-col') || actionTarget.matches('[data-action="view-profile"]'))) {
        this._handleGlobalClick(e);
      }
    });
  }

  _handleGlobalClick(e) {
    const target = e.target.closest('[data-action]');
    if (!target) return;
    const action = target.dataset.action;
    const openMediaAction = () => {
      const card = target.closest('.post-card, .reel-item');
      const media = card?.querySelector('video, audio, img');
      const link = card?.querySelector('a[href]');
      const url = target.dataset.mediaUrl || target.href || media?.currentSrc || media?.src || link?.href;
      window.ImpactaDownload?.openRealFile(url);
    };

        if (action === 'open-community-chat') {
            const communityId = target.dataset.communityId;
            this._navigate('communities', { force: true });
            let attempts = 0;
            const openRequestedChat = () => {
                const communities = window.CommunitiesModule;
                if (typeof communities?.openChat === 'function') {
                    communities.openChat(communityId);
                    return;
                }
                const communityCard = [...document.querySelectorAll('[data-community-id]')]
                    .find((item) => item.dataset.communityId === String(communityId));
                const chatButton = [...(communityCard?.querySelectorAll('button, a') || [])]
                    .find((item) => /chat/i.test(item.textContent || ''));
                if (chatButton) {
                    chatButton.click();
                    return;
                }
                if (++attempts < 30) {
                    window.setTimeout(openRequestedChat, 100);
                    return;
                }
                document.dispatchEvent(new CustomEvent('impacta:open-community-chat', {
                    detail: { communityId }
                }));
            };
            window.setTimeout(openRequestedChat, 100);
            return;
        }

        if (action === 'filter-institution') {
      const institutionId = target.dataset.institutionId;
      if (!institutionId) return;
      window.ImpactaDiscoveryFilters = { type: 'all', institutionId, sort: 'relevant' };
      this._navigate('discover', { force: true });
      return;
    }
    if (action === 'open-institutions') {
      window.InstitutionsDirectoryModule?.open?.(target.dataset.institutionId || '');
      this._navigate('institutions', { force: true });
      return;
    }

    if (action === 'go-search') {
      if (target.closest('.desktop-widget-card--trending') && window.SearchModule) {
        window.SearchModule.query = '';
        window.SearchModule.showAllTopics = true;
        this._navigate('search', { force: true });
        return;
      }
      this._navigate('search');
    }
    if (action === 'go-inbox')        this._navigate('inbox');
    if (action === 'search-topic') {
      if (window.SearchModule) window.SearchModule.query = target.dataset.query || '';
      if (window.SearchModule) window.SearchModule.showAllTopics = false;
      if (window.SearchModule) window.SearchModule.type = 'all';
      this._navigate('search', { force: true });
    }
    if (action === 'go-users')        this._navigate('users');
    if (action === 'go-communities')  this._navigate('communities');
    if (action === 'go-reels')        this._navigate('reels');
    if (action === 'view-profile') {
      const userId = target.dataset.userId;
      if (!userId || !this.modules.profile) return;
      const knownUser = (IMPACTA_DATA.users || []).find((user) => user.id === userId);
      const sourcePostId = target.closest('[data-post-id]')?.dataset.postId;
      const sourcePost = [...(IMPACTA_DATA.posts || []), ...(IMPACTA_DATA.reels || [])]
        .find((post) => post.id === sourcePostId && post.userId === userId);
      const fallbackUser = knownUser || (sourcePost ? {
        id: userId,
        name: sourcePost.userName,
        handle: sourcePost.handle || '',
        initials: sourcePost.userInitials,
        avatarUrl: sourcePost.userAvatarUrl,
        university: sourcePost.userUni || '',
        verified: Boolean(sourcePost.verified),
        posts: 0, followers: 0, following: 0
      } : {
        id: userId,
        name: target.dataset.userName || 'Utilizador',
        handle: target.dataset.userHandle || '',
        initials: target.dataset.userInitials || (target.dataset.userName || '').trim().split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase(),
        avatarUrl: target.dataset.userAvatar || '',
        verified: target.dataset.userVerified === 'true',
        posts: 0, followers: 0, following: 0
      });
      this.modules.profile.openUser(userId, fallbackUser);
      this._navigate('profile', { force: true, preserveProfileUser: true });
      return;
    }
    if (action === 'go-profile')      this._navigate('profile');
    if (action === 'go-back')         this._navigate(this.previousPage || 'discover');
    if (action === 'create-community') void this._createCommunity();
    if (action === 'open-filter')     this.openFilterPanel();
    if (action === 'open-settings') {
      this.openSettingsModal();
      return;
    }
    if (action === 'open-feed-filters') {
      this.openSettingsModal();
      window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
        const section = document.querySelector('[data-feed-preferences]');
        const body = section?.closest('.settings-modal-body');
        if (!section || !body) return;
        const top = body.scrollTop + section.getBoundingClientRect().top - body.getBoundingClientRect().top - 8;
        body.scrollTo({ top, behavior: 'smooth' });
      }));
      return;
    }
    if (action === 'open-logout') {
      this.openLogoutModal();
      return;
    }
    if (action === 'open-create-image') {
      if (window.CreatePostModal) window.CreatePostModal.open('image');
      return;
    }
    if (action === 'open-create-post') {
      if (window.CreatePostModal) window.CreatePostModal.open('text');
      return;
    }
    if (action === 'open-create-video') {
      if (window.CreatePostModal) window.CreatePostModal.open('video');
      return;
    }

    if (action === 'download-doc') {
      openMediaAction();
      return;
    }

    if (action === 'preview-doc') {
      openMediaAction();
      return;
    }

    if (action === 'download-video') {
      openMediaAction();
      return;
    }

    if (action === 'download-image') {
      openMediaAction();
      return;
    }

    if (action === 'download-audio') {
      openMediaAction();
      return;
    }

    if (action === 'play-video') {
      const video = target.closest('.post-card, .reel-item')?.querySelector('video');
      if (video) void video.play().catch(() => window.Toast?.info('Não foi possível reproduzir este vídeo.'));
      else window.Toast?.info('Este conteúdo ainda não tem um vídeo disponível.');
      return;
    }

    if (action === 'play-audio') {
      const card = target.closest('.post-card__audio');
      const audio = card?.querySelector('audio');
      if (!audio) window.Toast?.info('Este conteúdo ainda não tem um áudio disponível.');
      else if (audio.paused) void audio.play().catch(() => window.Toast?.info('Não foi possível reproduzir este áudio.'));
      else audio.pause();
      return;
    }

    if (action === 'like-post') {
      const postId = target.closest('[data-post-id]')?.dataset.postId;
      this._toggleLike(target, postId);
    }

    if (action === 'save-post') {
      const postId = target.closest('[data-post-id]')?.dataset.postId;
      this._toggleSave(target, postId);
    }

    if (action === 'comment-post') {
      const postId = target.closest('[data-post-id]')?.dataset.postId;
      if (window.CommentModal) window.CommentModal.open(postId);
    }

    if (action === 'share-post') {
      const postId = target.closest('[data-post-id]')?.dataset.postId;
      if (typeof window.sharePost === 'function') window.sharePost(postId);
    }

    if (action === 'follow-user') {
      this._toggleFollow(target);
    }

    if (action === 'join-community') {
      this._toggleJoin(target);
    }
  }

  async _toggleLike(btn, postId) {
    const post = [...(IMPACTA_DATA.posts || []), ...(IMPACTA_DATA.reels || [])].find((item) => String(item.id) === String(postId));
    if (!postId) return;
    const liked = !(post?.liked ?? btn.classList.contains('liked'));
    btn.disabled = true;
    try {
      const result = await window.ImpactaApi.like(postId, liked);
      if (post) {
        post.liked = result.liked;
        post.likes = Number(result.count || 0);
      }
      btn.classList.toggle('liked', result.liked);
      const count = btn.querySelector('.action-count, span');
      if (count) count.textContent = formatCount(Number(result.count || 0));
      const svg = btn.querySelector('svg');
      if (svg) svg.outerHTML = result.liked ? ICONS.heartFill : ICONS.heart;
      window.FeedModule?.syncEngagement?.();
    } catch (error) {
      if (window.Toast) window.Toast.error(error.message);
    } finally {
      btn.disabled = false;
    }
  }

  async _createCommunity() {
    let institutions = Array.isArray(IMPACTA_DATA.institutions) ? IMPACTA_DATA.institutions : [];
    if (typeof window.ImpactaApi?.listInstitutions === 'function') {
      try {
        const response = await window.ImpactaApi.listInstitutions();
        institutions = Array.isArray(response?.institutions) ? response.institutions : institutions;
        IMPACTA_DATA.institutions = institutions;
      } catch (error) {
        window.Toast?.error(error.message || 'Não foi possível carregar as instituições.');
        return;
      }
    }
    const details = await window.ImpactaDialogs?.open({
      title: 'Criar comunidade',
      message: 'Dá um nome à comunidade e apresenta o tema aos estudantes.',
      fields: [
        { name: 'name', label: 'Nome da comunidade', placeholder: 'Ex.: Estudantes de Engenharia', maxLength: 180, required: true },
        { name: 'institutionId', label: 'Instituição associada (opcional)', type: 'select', options: [
          { value: '', label: 'Sem instituição associada' },
          ...institutions.map((institution) => ({
            value: String(institution.id),
            label: institution.acronym ? `${institution.name} (${institution.acronym})` : institution.name
          }))
        ] },
        { name: 'visibility', label: 'Tipo de acesso', type: 'select', options: [
          { value: 'public', label: 'Aberta — qualquer membro pode encontrar, aderir e aceder ao chat' },
          { value: 'private', label: 'Privada — aparece nas descobertas; acesso ao chat após aprovação' }
        ] },
        { name: 'description', label: 'Descrição (opcional)', placeholder: 'O que os membros vão encontrar aqui?', type: 'textarea', maxLength: 2000, rows: 4 }
      ],
      confirmLabel: 'Criar comunidade'
    });
    if (!details) return;
    const name = details.name.trim();
    if (!name) return;
    const description = details.description.trim();
    const visibility = details.visibility === 'private' ? 'private' : 'public';
    const institutionId = details.institutionId || null;
    try {
      const result = await window.ImpactaApi.createCommunity(name.trim(), description.trim(), visibility, institutionId);
      const createdCommunity = {
        ...result.community,
        memberCount: Number(result.community?.memberCount ?? 1),
        joined: true
      };
      IMPACTA_DATA.communities.mine.unshift(createdCommunity);
      this._refreshDesktopWidgets();
      const container = document.getElementById('page-communities');
      if (container) {
        delete container.dataset.rendered;
        this._renderPage('communities', container);
      }
      if (window.Toast) window.Toast.success('Comunidade criada.');
    } catch (error) {
      if (window.Toast) window.Toast.error(error.message);
    }
  }

  async _toggleSave(btn, postId) {
    const post = [...(IMPACTA_DATA.posts || []), ...(IMPACTA_DATA.reels || [])].find((item) => String(item.id) === String(postId));
    if (!postId) return;
    const saved = !(post?.saved ?? btn.classList.contains('saved'));
    btn.disabled = true;
    try {
      const result = await window.ImpactaApi.bookmark(postId, saved);
      const t = (key) => window.I18n ? window.I18n.t(key) : key;
      const isSaved = Boolean(result.saved);
      if (post) post.saved = isSaved;
      btn.classList.toggle('saved', isSaved);
      btn.innerHTML = (isSaved ? ICONS.bookmarkFill : ICONS.bookmark) + `<span class="action-count">${isSaved ? t('feed.saved') : t('feed.save')}</span>`;
    } catch (error) {
      if (window.Toast) window.Toast.error(error.message);
    } finally {
      btn.disabled = false;
    }
  }

  async _toggleFollow(btn) {
    const userId = btn.dataset.userId;
    const user = IMPACTA_DATA.users.find((item) => item.id === userId);
    if (!userId) return;
    const followed = !(user?.followed ?? btn.classList.contains('following'));
    btn.disabled = true;
    try {
      const result = await window.ImpactaApi.follow(userId, followed);
      if (user) user.followed = Boolean(result.followed);
      const t = (key) => window.I18n ? window.I18n.t(key) : key;
      const isFollowed = Boolean(result.followed);
      btn.classList.toggle('following', isFollowed);
      btn.classList.toggle('btn--joined', isFollowed);
      btn.classList.toggle('btn--primary', !isFollowed);
      btn.textContent = isFollowed ? t('users.following') : t('users.follow');
    } catch (error) {
      if (window.Toast) window.Toast.error(error.message);
    } finally {
      btn.disabled = false;
    }
  }

  async _toggleJoin(btn) {
    const communityId = btn.dataset.communityId;
    const community = [...(IMPACTA_DATA.communities.mine || []), ...(IMPACTA_DATA.communities.popular || [])]
      .find((item) => item.id === communityId);
    if (!communityId) return;
    const isJoined = community ? Boolean(community.joined) : btn.classList.contains('btn--joined');
    const isPending = community ? community.membershipStatus === 'pending' : btn.dataset.membershipStatus === 'pending';
    const joined = isPending ? true : !isJoined;
    btn.disabled = true;
    try {
      const result = await window.ImpactaApi.join(communityId, joined);
      if (community) {
        const wasJoined = Boolean(community.joined);
        community.joined = Boolean(result.joined);
        community.membershipStatus = result.status || (community.joined ? 'active' : null);
        if (community.joined !== wasJoined) {
          community.memberCount = Math.max(0, (Number(community.memberCount) || 0) + (community.joined ? 1 : -1));
        }
        const mine = IMPACTA_DATA.communities.mine;
        const popular = IMPACTA_DATA.communities.popular;
        IMPACTA_DATA.communities.mine = mine.filter((item) => item.id !== communityId);
        IMPACTA_DATA.communities.popular = popular.filter((item) => item.id !== communityId);
        (community.joined ? IMPACTA_DATA.communities.mine : IMPACTA_DATA.communities.popular).push(community);
        this._refreshDesktopWidgets();
      }
      const t = (key) => window.I18n ? window.I18n.t(key) : key;
      const active = Boolean(result.joined);
      const pending = result.status === 'pending' || Boolean(result.pending);
      btn.dataset.membershipStatus = result.status || (active ? 'active' : '');
      btn.classList.toggle('btn--joined', active);
      btn.classList.toggle('btn--primary', !active && !pending);
      btn.classList.toggle('community-join-pending', pending);
      btn.textContent = active ? t('ui.joined') : pending ? 'Verificar pedido' : t('ui.join');
      if (pending && joined) window.Toast?.info(isPending ? 'O pedido ainda aguarda aprovação.' : 'Pedido enviado. Terás acesso ao chat após a aprovação.');
      else if (active && joined) window.Toast?.success(isPending ? 'Acesso aprovado. Já podes abrir o chat.' : 'Aderiste à comunidade. Já podes abrir o chat.');
      else if (!joined) window.Toast?.info(isPending ? 'Pedido cancelado.' : 'Deixaste a comunidade.');
      const actions = btn.closest('.community-card__actions');
      if (active && actions && !actions.querySelector('[data-open-community-chat]')) {
        const openChat = document.createElement('button');
        openChat.type = 'button';
        openChat.className = 'community-chat-open-btn';
        openChat.dataset.openCommunityChat = communityId;
        openChat.textContent = 'Abrir chat';
        actions.prepend(openChat);
        window.CommunityChatUI?.attach(actions);
      } else if (!active) {
        actions?.querySelectorAll('[data-open-community-chat]').forEach((button) => button.remove());
      }
    } catch (error) {
      if (window.Toast) window.Toast.error(error.message);
    } finally {
      btn.disabled = false;
    }
  }

  openCreateModal()  {
    document.getElementById('create-modal')?.classList.add('open');
    document.body.classList.add('modal-open');
    window.dispatchEvent(new CustomEvent('impacta:settings-opened'));
    if (window.Haptic) window.Haptic.light();
  }
  closeCreateModal() {
    document.getElementById('create-modal')?.classList.remove('open');
    document.body.classList.remove('modal-open');
  }
  openInfoModal(section) {
    const modal = document.getElementById('info-modal');
    if (!modal) return;
    if (modal.classList.contains('open')) {
      if (section) window.ImpactaInfoModule?.openSection(section);
      return;
    }
    this._infoModalReturnFocus = document.activeElement;
    modal.setAttribute('aria-hidden', 'false');
    modal.classList.add('open');
    document.body.classList.add('modal-open');
    if (section) window.ImpactaInfoModule?.openSection(section);
    else window.ImpactaInfoModule?.showHome();
    requestAnimationFrame(() => {
      const target = section ? modal.querySelector('[data-info-back]') : modal.querySelector('[data-info-close]');
      target?.focus();
    });
    if (window.Haptic) window.Haptic.light();
  }
  closeInfoModal() {
    const modal = document.getElementById('info-modal');
    if (!modal?.classList.contains('open')) return;
    modal.classList.remove('open');
    modal.setAttribute('aria-hidden', 'true');
    if (!document.querySelector('.modal-overlay.open, .filter-panel-overlay.open')) {
      document.body.classList.remove('modal-open');
    }
    const returnFocus = this._infoModalReturnFocus;
    this._infoModalReturnFocus = null;
    if (returnFocus?.isConnected && typeof returnFocus.focus === 'function') {
      returnFocus.focus({ preventScroll: true });
    }
  }
  openLangModal()    {
    document.getElementById('lang-modal')?.classList.add('open');
    document.body.classList.add('modal-open');
    if (window.Haptic) window.Haptic.light();
  }
  closeLangModal()   {
    document.getElementById('lang-modal')?.classList.remove('open');
    document.body.classList.remove('modal-open');
  }
  async _loadSettingsInstitutions() {
    const select = document.getElementById('settings-university-select');
    if (!select || !window.ImpactaApi?.listInstitutions) return;

    const currentSelection = String(select.value || '');
    const wasDisabled = select.disabled;
    select.disabled = true;
    try {
      const response = await window.ImpactaApi.listInstitutions();
      const rows = Array.isArray(response?.institutions) ? response.institutions : [];
      const institutions = rows
        .filter((institution) => institution?.id && institution?.name)
        .map((institution) => ({ ...institution, id: String(institution.id) }));

      IMPACTA_DATA.institutions = institutions;
      delete select.dataset.institutionsUnavailable;
      const options = [new Option('Não indicada', '')];
      institutions.forEach((institution) => options.push(new Option(institution.name, institution.id)));
      options.push(new Option('Outra (escrever)', 'other'));
      select.replaceChildren(...options);

      const savedInstitution = String(IMPACTA_DATA.currentUser?.institutionId || '');
      const nextSelection = currentSelection === 'other'
        ? 'other'
        : institutions.some((institution) => institution.id === savedInstitution) ? savedInstitution
          : institutions.some((institution) => institution.id === currentSelection) ? currentSelection
            : '';
      select.value = nextSelection;
      const customSchool = document.getElementById('settings-custom-school-box');
      if (customSchool) customSchool.style.display = nextSelection === 'other' ? 'flex' : 'none';
    } catch (error) {
      // Evita submeter opções locais antigas como se viessem do catálogo oficial.
      IMPACTA_DATA.institutions = [];
      select.replaceChildren(
        new Option('Lista de instituições indisponível', ''),
        new Option('Outra (escrever)', 'other')
      );
      select.value = currentSelection === 'other' ? 'other' : '';
      const savedUser = IMPACTA_DATA.currentUser || {};
      const savedInstitutionId = String(savedUser.institutionId || '');
      const savedInstitutionName = String(savedUser.university || savedUser.uni || '');
      if (savedInstitutionId && savedInstitutionName) {
        select.add(new Option(savedInstitutionName, savedInstitutionId));
        if (currentSelection !== 'other') select.value = savedInstitutionId;
      }
      select.dataset.institutionsUnavailable = 'true';
      const customSchool = document.getElementById('settings-custom-school-box');
      if (customSchool) customSchool.style.display = select.value === 'other' ? 'flex' : 'none';
      console.warn('[Impactaao] Não foi possível actualizar a lista de instituições.', error);
    } finally {
      select.disabled = wasDisabled;
    }
  }
  openSettingsModal() {
    const settingsModal = document.getElementById('settings-modal');
    if (settingsModal && settingsModal.parentElement !== document.body) {
      document.body.appendChild(settingsModal);
    }
    let backdrop = document.getElementById('settings-modal-backdrop');
    if (!backdrop) {
      backdrop = document.createElement('div');
      backdrop.id = 'settings-modal-backdrop';
      backdrop.setAttribute('aria-hidden', 'true');
      backdrop.addEventListener('click', () => this.closeSettingsModal());
      document.body.appendChild(backdrop);
    }
    backdrop.classList.add('open');
    settingsModal?.classList.add('open');
    document.body.classList.add('modal-open');
    void this._loadSettingsInstitutions();
    void this._loadTwoFactorSettings();
    void this._loadPlatformSuggestions();
    void this._loadTestimonialSettings();
    if (window.Haptic) window.Haptic.light();
  }

  async _loadPlatformSuggestions() {
    const panel = document.querySelector('[data-platform-suggestion-list]');
    if (!panel) return;
    panel.innerHTML = '<p class="settings-two-factor-muted">A carregar as tuas sugestões…</p>';
    try {
      const response = await window.ImpactaApi.getMySuggestions();
      const suggestions = Array.isArray(response?.suggestions) ? response.suggestions : [];
      if (!suggestions.length) {
        panel.innerHTML = '<p class="settings-two-factor-muted">Ainda não enviaste sugestões.</p>';
        return;
      }
      const labels = { new: 'Recebida', in_review: 'Em análise', accepted: 'Aceite', rejected: 'Não aceite', implemented: 'Implementada' };
      panel.innerHTML = `<div class="settings-suggestion-history">${suggestions.map((item) => `<article style="padding:10px 0;border-top:1px solid var(--color-border);"><strong data-translate-ignore>${escapeHTML(item.title)}</strong><span style="float:right;">${escapeHTML(labels[item.status] || item.status)}</span><p data-translate-ignore>${escapeHTML(item.description)}</p>${item.adminNote ? `<p><b>Resposta da equipa:</b> <span data-translate-ignore>${escapeHTML(item.adminNote)}</span></p>` : ''}</article>`).join('')}</div>`;
    } catch (error) {
      panel.innerHTML = `<p class="settings-two-factor-error">${escapeHTML(error.message || 'Não foi possível carregar as sugestões.')}</p>`;
    }
  }

  async _submitPlatformSuggestion(form) {
    const feedback = form.querySelector('[data-platform-suggestion-feedback]');
    const submit = form.querySelector('[type="submit"]');
    if (!window.ImpactaValidateForm(form)) return;
    const suggestion = {
      category: form.elements.category.value,
      title: form.elements.title.value.trim(),
      description: form.elements.description.value.trim()
    };
    if (submit) submit.disabled = true;
    if (feedback) feedback.textContent = 'A enviar…';
    try {
      await window.ImpactaApi.submitPlatformSuggestion(suggestion);
      form.reset();
      if (feedback) feedback.textContent = 'Sugestão enviada. Podes acompanhar a análise abaixo.';
      await this._loadPlatformSuggestions();
      window.Toast?.success('A tua sugestão foi enviada para análise.');
    } catch (error) {
      if (feedback) feedback.textContent = error.message || 'Não foi possível enviar a sugestão.';
      window.Toast?.error(error.message || 'Não foi possível enviar a sugestão.');
    } finally {
      if (submit) submit.disabled = false;
    }
  }

  async _loadTestimonialSettings({ populateFields = true } = {}) {
    const form = document.querySelector('[data-testimonial-form]');
    const current = document.querySelector('[data-testimonial-current]');
    if (!form || !current) return;
    const translate = (text) => window.I18n?.translateText(text) || text;
    current.textContent = translate('A consultar o estado do teu depoimento…');
    try {
      const response = await window.ImpactaApi.getMyTestimonial();
      const testimonial = response?.testimonial;
      const body = form.querySelector('[name="body"]');
      const headline = form.querySelector('[name="headline"]');
      const consent = form.querySelector('[name="publicNameConsent"]');
      const submit = form.querySelector('[type="submit"]');
      if (!testimonial) {
        current.textContent = translate('Ainda não enviaste um depoimento.');
        return;
      }
      if (populateFields) {
        if (body) body.value = testimonial.body || '';
        if (headline) headline.value = testimonial.headline || '';
        if (consent) consent.checked = testimonial.publicNameConsent === true;
      }
      const labels = { pending: 'Em análise', approved: 'Aprovado e publicado', rejected: 'Não aprovado' };
      current.textContent = `${translate('Estado:')} ${translate(labels[testimonial.status] || testimonial.status)}.`;
      if (testimonial.adminNote) {
        current.insertAdjacentHTML('beforeend', ` <span>${escapeHTML(translate('Resposta da equipa:'))} <span data-translate-ignore>${escapeHTML(testimonial.adminNote)}</span></span>`);
      }
      if (submit) submit.textContent = translate('Actualizar depoimento e voltar a enviar');
    } catch (error) {
      current.textContent = translate(error.message || 'Não foi possível consultar o teu depoimento.');
    }
  }

  async _submitTestimonial(form) {
    const feedback = form.querySelector('[data-testimonial-feedback]');
    const submit = form.querySelector('[type="submit"]');
    if (!window.ImpactaValidateForm(form)) return;
    const testimonial = {
      body: form.querySelector('[name="body"]')?.value.trim() || '',
      headline: form.querySelector('[name="headline"]')?.value.trim() || '',
      publicNameConsent: form.querySelector('[name="publicNameConsent"]')?.checked === true
    };
    if (submit) submit.disabled = true;
    const translate = (text) => window.I18n?.translateText(text) || text;
    if (feedback) feedback.textContent = translate('A enviar o depoimento para análise…');
    try {
      await window.ImpactaApi.submitTestimonial(testimonial);
      if (feedback) feedback.textContent = translate('Depoimento enviado. Só ficará visível na tela de visita depois de aprovado.');
      await this._loadTestimonialSettings({ populateFields: false });
      form.reset();
      window.Toast?.success(translate('O teu depoimento foi enviado para aprovação.'));
    } catch (error) {
      const message = translate(error.message || 'Não foi possível enviar o depoimento.');
      if (feedback) feedback.textContent = message;
      window.Toast?.error(message);
    } finally {
      if (submit) submit.disabled = false;
    }
  }

  async _loadTwoFactorSettings() {
    const panel = document.getElementById('settings-two-factor-panel');
    if (!panel) return;
    panel.innerHTML = '<p class="settings-two-factor-muted">A carregar o estado da autenticação…</p>';
    try {
      this.twoFactorSettings = await window.ImpactaApi.getTwoFactorSettings();
      panel.innerHTML = this._renderTwoFactorSettings();
    } catch (error) {
      panel.innerHTML = `<p class="settings-two-factor-error">${escapeHTML(error.message || 'Não foi possível carregar as definições de segurança.')}</p><button class="btn btn--outline btn--sm" type="button" data-two-factor-action="refresh">Tentar novamente</button>`;
    }
  }

  _renderTwoFactorSettings() {
    const setup = this.twoFactorEnrollment;
    const status = this.twoFactorSettings || {};
    const recovery = this.twoFactorRecoveryCodes.length ? `<div class="settings-two-factor-recovery"><strong>Guarda estes códigos de recuperação</strong><p>Cada código só pode ser usado uma vez. Esta lista deixa de ser apresentada depois de fechares a sessão.</p><ol>${this.twoFactorRecoveryCodes.map((code) => `<li><code>${escapeHTML(code)}</code></li>`).join('')}</ol><button type="button" class="btn btn--outline btn--sm" data-two-factor-copy-recovery>Copiar códigos</button></div>` : '';
    if (setup) {
      return `${recovery}<div class="settings-two-factor-state"><strong>Conclui a configuração no Google Authenticator</strong><p>Na aplicação, toca em <b>+</b> e escolhe introduzir uma chave de configuração. Usa o tipo de chave baseada no tempo (TOTP).</p><p class="settings-two-factor-account">Conta: <b>${escapeHTML(setup.accountName)}</b></p><label class="settings-label" for="settings-two-factor-secret">Chave de configuração</label><div class="settings-two-factor-secret-row"><code id="settings-two-factor-secret">${escapeHTML(setup.secret.match(/.{1,4}/g)?.join(' ') || setup.secret)}</code><button type="button" class="btn btn--outline btn--sm" data-two-factor-copy-secret>Copiar chave</button></div><label class="settings-label" for="settings-two-factor-confirm-code">Código de 6 dígitos mostrado no autenticador</label><input id="settings-two-factor-confirm-code" class="settings-input" type="text" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" placeholder="000000" /><div class="settings-two-factor-actions"><button type="button" class="btn btn--primary btn--sm" data-two-factor-action="confirm">Confirmar e activar</button><button type="button" class="btn btn--outline btn--sm" data-two-factor-action="cancel">Cancelar</button></div><p class="settings-two-factor-muted">A chave expira em 10 minutos e só é apresentada durante esta configuração.</p></div>`;
    }
    if (status.enabled) {
      return `${recovery}<div class="settings-two-factor-state"><strong>Autenticação em dois factores activa</strong><p>O Google Authenticator gera um código temporário sempre que iniciares sessão. Restam ${Number(status.recoveryCodesRemaining || 0)} códigos de recuperação.</p><label class="settings-label" for="settings-two-factor-password">Palavra-passe actual</label><input id="settings-two-factor-password" class="settings-input" type="password" autocomplete="current-password" placeholder="Confirma a tua palavra-passe" /><label class="settings-label" for="settings-two-factor-action-code">Código autenticador ou código de recuperação</label><input id="settings-two-factor-action-code" class="settings-input" type="text" autocomplete="one-time-code" placeholder="Código actual" /><div class="settings-two-factor-actions"><button type="button" class="btn btn--outline btn--sm" data-two-factor-action="recovery">Gerar novos códigos</button><button type="button" class="btn btn--outline btn--sm settings-two-factor-danger" data-two-factor-action="disable">Desactivar</button></div></div>`;
    }
    return `${recovery}<div class="settings-two-factor-state"><strong>Protege a tua conta com um autenticador</strong><p>Depois da activação, vais precisar da palavra-passe e do código gerado no Google Authenticator para iniciar sessão.</p><label class="settings-label" for="settings-two-factor-password">Palavra-passe actual</label><input id="settings-two-factor-password" class="settings-input" type="password" autocomplete="current-password" placeholder="Confirma a tua palavra-passe" /><button type="button" class="btn btn--primary btn--sm" data-two-factor-action="begin">Configurar Google Authenticator</button></div>`;
  }

  async _handleTwoFactorAction(action) {
    const panel = document.getElementById('settings-two-factor-panel');
    const password = panel?.querySelector('#settings-two-factor-password')?.value || '';
    const code = panel?.querySelector('#settings-two-factor-action-code, #settings-two-factor-confirm-code')?.value?.trim() || '';
    try {
      if (action === 'refresh') return await this._loadTwoFactorSettings();
      if (action === 'begin') {
        if (!password) throw new Error('Introduz a tua palavra-passe actual para começar.');
        this.twoFactorEnrollment = await window.ImpactaApi.beginTwoFactorSetup(password);
        this.twoFactorRecoveryCodes = [];
      } else if (action === 'confirm') {
        if (!/^\d{6}$/.test(code)) throw new Error('Introduz o código de 6 dígitos do Google Authenticator.');
        const result = await window.ImpactaApi.confirmTwoFactorSetup(code);
        this.twoFactorSettings = { enabled: true, recoveryCodesRemaining: result.recoveryCodes.length };
        this.twoFactorEnrollment = null;
        this.twoFactorRecoveryCodes = result.recoveryCodes || [];
        window.Toast?.success('Autenticação em dois factores activada. Guarda os códigos de recuperação.');
      } else if (action === 'cancel') {
        await window.ImpactaApi.cancelTwoFactorSetup();
        this.twoFactorEnrollment = null;
      } else if (action === 'disable') {
        if (!password || !code) throw new Error('Confirma a palavra-passe e introduz o código actual.');
        await window.ImpactaApi.disableTwoFactor(password, code);
        this.twoFactorSettings = { enabled: false, recoveryCodesRemaining: 0 };
        this.twoFactorRecoveryCodes = [];
        window.Toast?.success('Autenticação em dois factores desactivada.');
      } else if (action === 'recovery') {
        if (!password || !code) throw new Error('Confirma a palavra-passe e introduz o código actual.');
        const result = await window.ImpactaApi.regenerateTwoFactorRecoveryCodes(password, code);
        this.twoFactorRecoveryCodes = result.recoveryCodes || [];
        this.twoFactorSettings.recoveryCodesRemaining = this.twoFactorRecoveryCodes.length;
        window.Toast?.success('Foram gerados novos códigos de recuperação.');
      }
      panel.innerHTML = this._renderTwoFactorSettings();
    } catch (error) {
      window.Toast?.error(error.message || 'Não foi possível actualizar a autenticação em dois factores.');
    }
  }

  async _copyTwoFactorText(value) {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      window.Toast?.success('Copiado para a área de transferência.');
    } catch (_) {
      window.Toast?.error('Não foi possível copiar. Selecciona e copia o texto manualmente.');
    }
  }
  closeSettingsModal() {
    document.getElementById('settings-modal')?.classList.remove('open');
    document.getElementById('settings-modal-backdrop')?.classList.remove('open');
    document.body.classList.remove('modal-open');
  }
  openLogoutModal() {
    document.getElementById('logout-modal')?.classList.add('open');
    document.body.classList.add('modal-open');
    document.body.classList.add('logout-modal-open');
    if (window.Haptic) window.Haptic.light();
  }
  closeLogoutModal() {
    document.getElementById('logout-modal')?.classList.remove('open');
    document.body.classList.remove('modal-open');
    document.body.classList.remove('logout-modal-open');
  }
  openFilterPanel()  {
    document.getElementById('filter-overlay')?.classList.add('open');
    document.body.classList.add('modal-open');
    if (window.Haptic) window.Haptic.light();
  }
  closeFilterPanel() {
    document.getElementById('filter-overlay')?.classList.remove('open');
    document.body.classList.remove('modal-open');
  }

  _syncCenterModalSize() {
    const centerColumn = document.querySelector('.app-shell');
    if (!centerColumn) return;
    const width = centerColumn.getBoundingClientRect().width;
    const viewportHeight = window.visualViewport?.height || window.innerHeight;
    if (width > 0) {
      document.documentElement.style.setProperty('--impacta-center-modal-width', `${Math.round(width)}px`);
    }
    if (viewportHeight > 0) {
      document.documentElement.style.setProperty('--impacta-center-modal-height', `${Math.max(0, Math.round(viewportHeight - 40))}px`);
    }
  }

  _setupTopbarScroll() {
    const container = document.getElementById('pages-container');
    const topbar    = document.getElementById('topbar');
    if (!container || !topbar) return;
    container.addEventListener('scroll', () => {
      topbar.classList.toggle('scrolled', container.scrollTop > 8);
    }, { passive: true });
  }

  /**
   * Atualiza todos os avatares da UI após o utilizador alterar a foto de perfil.
   * Garante consistência visual sem recarregar a página.
   * @param {string} dataUrl - Base64 da nova imagem (WebP comprimido)
   */
  _refreshAvatarUI(avatarUrl) {
    const userId = String(IMPACTA_DATA.currentUser?.id || '');
    const replaceWithAvatar = (target, className = 'sidebar-avatar-img', alt = 'Avatar') => {
      if (!target) return;
      if (!avatarUrl) {
        const placeholder = document.createElement('div');
        placeholder.className = 'avatar-placeholder';
        placeholder.textContent = IMPACTA_DATA.currentUser?.initials || '';
        target.replaceChildren(placeholder);
        return;
      }
      const image = document.createElement('img');
      image.src = avatarUrl;
      image.alt = alt;
      image.className = className;
      target.replaceChildren(image);
    };

    replaceWithAvatar(document.getElementById('sidebar-avatar-wrap'));
    replaceWithAvatar(document.getElementById('create-post-avatar'));
    replaceWithAvatar(document.getElementById('comment-current-avatar')?.closest('.avatar'));
    replaceWithAvatar(document.getElementById('logout-avatar-el'), 'profile-avatar-img');

    const replaceNestedAvatar = (container) => {
      const avatar = container?.querySelector('.avatar');
      if (!avatar) return;
      const image = avatar.querySelector('img');
      if (!avatarUrl) {
        replaceWithAvatar(avatar);
        return;
      }
      if (image) {
        image.src = avatarUrl;
        return;
      }
      replaceWithAvatar(avatar);
    };
    (IMPACTA_DATA.posts || []).forEach((post) => {
      if (String(post.userId) === userId) replaceNestedAvatar(document.querySelector('.post-card[data-post-id="' + CSS.escape(String(post.id)) + '"]'));
    });
    (IMPACTA_DATA.reels || []).forEach((post) => {
      if (String(post.userId) === userId) replaceNestedAvatar(document.querySelector('.reel-item[data-post-id="' + CSS.escape(String(post.id)) + '"]'));
    });
    document.querySelectorAll('.comment-item, .user-card, .conv-card, .notif-card').forEach((container) => {
      const author = container.querySelector('[data-user-id]');
      if (author && String(author.dataset.userId) === userId) replaceNestedAvatar(container);
    });
  }
}

let App;
let appInitialized = false;
let appStartupInProgress = false;
let appRetryTimer = null;
async function startImpactaApp() {
  const root = document.getElementById('app');
  if (appInitialized || appStartupInProgress) return;
  appStartupInProgress = true;
  let shouldRetryConnection = false;
  try {
    let session;
    let data;
    const retryDelays = [750, 1500, 3000, 5000];
    for (let attempt = 0; ; attempt += 1) {
      try {
        session = await window.ImpactaApi.me({ timeoutMs: 8000 });
        data = await window.ImpactaApi.bootstrap({ timeoutMs: 8000 });
        break;
      } catch (requestError) {
        const temporaryConnectionFailure = ['ENETWORK', 'ETIMEDOUT'].includes(requestError?.code)
          || requestError?.status === 503;
        if (!temporaryConnectionFailure || attempt >= retryDelays.length) throw requestError;
        await new Promise((resolve) => window.setTimeout(resolve, retryDelays[attempt]));
      }
    }
    if (!data || typeof data !== 'object') throw new Error('A API devolveu dados inválidos para iniciar a comunidade.');
    if (!data.currentUser || typeof data.currentUser !== 'object' || !data.currentUser.id) {
      const sessionUser = session?.user || session?.currentUser || null;
      if (sessionUser?.id) {
        data.currentUser = { ...sessionUser, avatarUrl: window.ImpactaApi.mediaUrl(sessionUser.avatarUrl) };
      } else {
        const authError = new Error('A tua sessão não está ativa. Inicia sessão novamente.');
        authError.status = 401;
        throw authError;
      }
    }
    Object.assign(IMPACTA_DATA, data);
    const preferredLanguage = ['pt-AO', 'en', 'fr'].includes(data.currentUser.preferredLang)
      ? data.currentUser.preferredLang
      : 'pt-AO';
    window.I18n?.setLanguage(preferredLanguage, { silent: true });
    window.ImpactaConnectionMode?.apply(data.currentUser.connectionMode);
    try { if (data.currentUser?.id) localStorage.setItem('impacta_last_user_id', String(data.currentUser.id)); } catch (_) {}
    const linkedPostId = new URLSearchParams(window.location.search).get('post');
    if (linkedPostId) {
      try {
        const linked = await window.ImpactaApi.post(linkedPostId);
        if (linked.post && !IMPACTA_DATA.posts.some((post) => post.id === linked.post.id)) IMPACTA_DATA.posts.unshift(linked.post);
      } catch (_) {}
    }
    App = new ImpactaApp();
    App.init();
    appInitialized = true;
    if (appRetryTimer) window.clearTimeout(appRetryTimer);
    appRetryTimer = null;
    window.ImpactaApp = App;
    const sharedPostId = new URLSearchParams(window.location.search).get('post');
    if (sharedPostId) {
      try {
        const shared = await window.ImpactaApi.post(sharedPostId);
        if (shared?.post && !IMPACTA_DATA.posts.some((item) => item.id === shared.post.id)) {
          IMPACTA_DATA.posts.unshift(shared.post);
        }
        App._navigate('home', { force: true });
        requestAnimationFrame(() => {
          const card = document.querySelector(`[data-post-id="${CSS.escape(sharedPostId)}"]`);
          card?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          card?.classList.add('post-card--shared-highlight');
        });
      } catch (error) {
        window.Toast?.info(error.message || 'Esta publicação já não está disponível.');
      }
    }
    if (linkedPostId) requestAnimationFrame(() => document.querySelector('[data-post-id="' + CSS.escape(linkedPostId) + '"]')?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
  } catch (error) {
    if (error.status === 401) {
      const linkedPostId = new URLSearchParams(window.location.search).get('post');
      if (linkedPostId) {
        try { sessionStorage.setItem('impacta.returnAfterLogin', 'community.html?post=' + encodeURIComponent(linkedPostId)); } catch (_) {}
      }
      window.location.replace('login.html');
      return;
    }
    const temporaryServiceFailure = ['ENETWORK', 'ETIMEDOUT'].includes(error?.code)
      || error?.status === 503 || error?.status >= 500;
    shouldRetryConnection = temporaryServiceFailure || !navigator.onLine;
    if (root && !navigator.onLine) {
      root.innerHTML = `<main class="material-offline-fallback">
        <section>
          <span class="material-offline-fallback__icon" aria-hidden="true">▣</span>
          <p class="material-offline-fallback__eyebrow">MODO DE ESTUDO OFFLINE</p>
          <h1>Continua a estudar</h1>
          <p>Não há ligação à Impactaao neste momento. Os materiais que guardaste continuam disponíveis neste dispositivo.</p>
          <button type="button" data-material-action="library">Abrir biblioteca offline <span data-offline-library-count hidden>0</span></button>
          <button type="button" class="material-offline-fallback__retry" onclick="window.ImpactaRetryStartup()">Tentar novamente</button>
        </section>
      </main>`;
    } else if (root && temporaryServiceFailure) {
      root.innerHTML = `<main class="material-offline-fallback impacta-service-fallback">
        <section>
          <span class="material-offline-fallback__icon" aria-hidden="true">!</span>
          <p class="material-offline-fallback__eyebrow">SERVI&Ccedil;O TEMPORARIAMENTE INDISPON&Iacute;VEL</p>
          <h1>Ops! Estamos inst&aacute;veis neste momento&hellip;</h1>
          <p>Provavelmente &eacute; uma falha tempor&aacute;ria. Estamos a tentar restabelecer o servi&ccedil;o automaticamente. Tenta novamente dentro de alguns instantes.</p>
          <button type="button" data-service-retry onclick="window.ImpactaRetryStartup(this)">Tentar novamente</button>
          <p class="impacta-service-fallback__status" data-service-status role="status" aria-live="polite"></p>
          <a class="impacta-service-fallback__support" href="https://mail.google.com/mail/?view=cm&amp;fs=1&amp;to=impactaa2025%40gmail.com&amp;su=Indisponibilidade%20da%20Impactaao" target="_blank" rel="noopener noreferrer">Contactar o suporte</a>
          <a class="impacta-service-fallback__email" href="mailto:impactaa2025@gmail.com">impactaa2025@gmail.com</a>
        </section>
      </main>`;
    } else if (root) {
      root.innerHTML = `<main style="min-height:70vh;display:grid;place-items:center;padding:24px;">
        <section style="max-width:520px;text-align:center;background:var(--color-surface-solid,#fff);padding:32px;border-radius:20px;box-shadow:0 12px 40px rgba(36,29,80,.1);">
          <h1 style="color:var(--color-text-primary,#211d44);">Não foi possível carregar a Impactaao</h1>
          <p style="color:var(--color-text-secondary,#777);line-height:1.6;">${escapeHTML(error.message || 'Confirma se o servidor e a base de dados estão ligados.')}</p>
          <button type="button" class="btn btn--primary" onclick="window.location.reload()">Tentar novamente</button>
          <a href="login.html" style="display:block;margin-top:16px;">Voltar ao início de sessão</a>
        </section>
      </main>`;
    }
  } finally {
    appStartupInProgress = false;
    if (shouldRetryConnection && !appInitialized) {
      if (appRetryTimer) window.clearTimeout(appRetryTimer);
      appRetryTimer = window.setTimeout(() => {
        appRetryTimer = null;
        void startImpactaApp();
      }, 8000);
    }
    window.dispatchEvent(new Event('impacta:app-ready'));
  }
}

window.ImpactaRetryStartup = async (button) => {
  if (appStartupInProgress) return;
  if (appRetryTimer) window.clearTimeout(appRetryTimer);
  appRetryTimer = null;
  const status = document.querySelector('.impacta-service-fallback__status');
  if (button) {
    button.disabled = true;
    button.textContent = 'A verificar...';
  }
  if (status) status.textContent = 'A verificar se a Impactaao j\u00e1 voltou.';
  await startImpactaApp();
  if (appInitialized) return;
  const nextStatus = document.querySelector('.impacta-service-fallback__status');
  const nextButton = document.querySelector('[data-service-retry]');
  if (nextStatus) nextStatus.textContent = 'O servi\u00e7o continua indispon\u00edvel. Tenta novamente dentro de alguns instantes.';
  if (nextButton) {
    nextButton.disabled = false;
    nextButton.textContent = 'Tentar novamente';
  }
};

document.addEventListener('DOMContentLoaded', () => { void startImpactaApp(); });
