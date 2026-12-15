(function () {
  'use strict';

  function selectedData() {
    const filters = window.ImpactaDiscoveryFilters || { type: 'all', institutionId: '', sort: 'relevant' };
    const institutionMatches = (item) => !filters.institutionId || item.institutionId === filters.institutionId;
    const allPosts = (IMPACTA_DATA.posts || []).filter((post) => post.visibility === 'public' && institutionMatches(post));
    const users = (IMPACTA_DATA.users || []).filter((user) => user.id !== IMPACTA_DATA.currentUser.id && institutionMatches(user));
    const communities = [...(IMPACTA_DATA.communities?.mine || []), ...(IMPACTA_DATA.communities?.popular || [])]
      .filter((community, index, list) => list.findIndex((item) => item.id === community.id) === index && institutionMatches(community));
    const posts = [...allPosts].sort((a, b) => {
      if (filters.sort === 'latest') return new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
      if (filters.sort === 'popular') return Number(b.likes || 0) - Number(a.likes || 0);
      const scoreA = Number(a.likes || 0) * 2 + Number(a.comments || 0);
      const scoreB = Number(b.likes || 0) * 2 + Number(b.comments || 0);
      return scoreB - scoreA || new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
    }).slice(0, 20);
    const orderedUsers = [...users].sort((a, b) => filters.sort === 'popular'
      ? Number(b.followers || 0) - Number(a.followers || 0)
      : a.name.localeCompare(b.name, window.I18n?.currentLang || 'pt-AO')).slice(0, 20);
    return { filters, posts, users: orderedUsers, communities: communities.slice(0, 20) };
  }

  window.DiscoverModule = {
    render() {
      const { filters, posts, users, communities } = selectedData();
      const topics = filters.institutionId || !['all', 'posts'].includes(filters.type) ? [] : (IMPACTA_DATA.discover?.trending || []);
      const showPosts = ['all', 'posts'].includes(filters.type);
      const showUsers = ['all', 'users'].includes(filters.type);
      const showCommunities = ['all', 'communities'].includes(filters.type);
      const sections = [];
      const topInstitutions = IMPACTA_DATA.discover?.topInstitutions || [];
      const translate = (key) => window.I18n?.t(key) || key;

      if (!filters.institutionId) {
        const institutionRows = topInstitutions.length
          ? topInstitutions.map((institution, index) => {
              const count = Math.max(0, Math.trunc(Number(institution.memberCount) || 0));
              const countLabel = translate(count === 1 ? 'discover.institutionMemberSingular' : 'discover.institutionMemberPlural');
              const formattedCount = new Intl.NumberFormat(window.I18n?.currentLang || 'pt-AO').format(count);
              const name = String(institution.name || '').trim();
              const registeredAcronym = String(institution.acronym || '').trim();
              const generatedAcronym = name.split(/\s+/)
                .filter((word) => word && !/^(de|do|da|dos|das|e)$/i.test(word))
                .map((word) => word[0]).join('').toUpperCase();
              const acronym = registeredAcronym || generatedAcronym;
              const useAcronym = name.length > 22;
              const displayName = useAcronym ? acronym : name;
              return `<button class="discover-institution-card" type="button" data-action="${institution.id ? 'filter-institution' : ''}" data-institution-id="${escapeHTML(institution.id || '')}">
                <span class="discover-institution-card__rank">${String(index + 1).padStart(2, '0')}</span>
                <span class="discover-institution-card__mark" aria-hidden="true">🏛️</span>
                <span class="discover-institution-card__copy"><strong title="${escapeHTML(name)}">${escapeHTML(displayName)}</strong>${!useAcronym && acronym ? `<small>${escapeHTML(acronym)}</small>` : ''}</span>
                <span class="discover-institution-card__count">${formattedCount} ${escapeHTML(countLabel)}</span>
              </button>`;
            }).join('')
          : `<p class="discover-institution-empty">${escapeHTML(translate('discover.topInstitutionsEmpty'))}</p>`;
        sections.push(`<section class="discover-institutions-section" aria-labelledby="discover-institutions-title">
          <div class="section-header"><div><h2 class="section-header__title" id="discover-institutions-title">${escapeHTML(translate('discover.topInstitutionsTitle'))}</h2><p>${escapeHTML(translate('discover.topInstitutionsSubtitle'))}</p></div><button type="button" class="section-header__link" data-action="open-institutions">Ver todas <span aria-hidden="true">→</span></button></div>
          <div class="discover-institutions-grid">${institutionRows}</div>
        </section>`);
      }

      if (topics.length || (showPosts && !filters.institutionId)) sections.push(`<section aria-labelledby="discover-topics-title">
        <div class="section-header"><h2 class="section-header__title" id="discover-topics-title">Temas em destaque</h2></div>
        ${topics.length ? `<div class="trending-grid">${topics.map((item) => {
          const count = Number(item.posts || 0);
          const countLabel = translate(count === 1 ? 'discover.trendingPostsSingular' : 'discover.trendingPostsPlural');
          const topicCategory = item.categories?.join(' · ') || item.category || 'Outros';
          return `<button class="trending-item" type="button" data-action="search-topic" data-query="${escapeHTML(item.label)}">
            <span class="trending-item__label">${escapeHTML(item.label)}</span><span class="desktop-trend-meta">${escapeHTML(topicCategory)} · ${count} ${escapeHTML(countLabel)}</span>
          </button>`;
        }).join('')}</div>` : ''}
      </section>`);
      if (showPosts) sections.push(`<section aria-labelledby="discover-posts-title">
        <div class="section-header"><h2 class="section-header__title" id="discover-posts-title">Publicações</h2></div>
        ${posts.length ? posts.map((post) => window.FeedModule._renderPost(post)).join('') : renderEmptyState('Não encontrámos publicações', 'Quando houver conteúdo público nesta selecção, vai aparecer aqui.')}
      </section>`);
      if (showUsers) sections.push(`<section aria-labelledby="discover-users-title">
        <div class="section-header"><h2 class="section-header__title" id="discover-users-title">Pessoas</h2></div>
        ${users.length ? users.map((user) => `<article class="user-card"><div class="avatar avatar--md">${user.avatarUrl ? `<img src="${escapeHTML(user.avatarUrl)}" alt="" class="sidebar-avatar-img" />` : `<div class="avatar-placeholder">${escapeHTML(user.initials)}</div>`}</div>
          <div class="user-card__info"><button class="user-card__name user-card__profile-link" type="button" data-action="view-profile" data-user-id="${escapeHTML(user.id)}">${escapeHTML(user.name)} ${user.verified ? `<span class="profile-verified-badge" role="img" aria-label="Conta verificada">${ICONS.verified}</span>` : ''}</button><div class="user-card__uni">${escapeHTML(user.university || '')}</div></div>
          <button class="btn btn--sm ${user.followed ? 'btn--joined following' : 'btn--primary'}" type="button" data-action="follow-user" data-user-id="${escapeHTML(user.id)}">${user.followed ? 'A seguir' : 'Seguir'}</button></article>`).join('') : renderEmptyState('Não encontrámos pessoas', 'As pessoas com perfil público vão aparecer aqui.')}
      </section>`);
      if (showCommunities) sections.push(`<section aria-labelledby="discover-communities-title">
        <div class="section-header"><h2 class="section-header__title" id="discover-communities-title">Comunidades</h2></div>
        ${communities.length ? communities.map((community) => `<article class="community-card"><div class="community-icon" aria-hidden="true">${escapeHTML(community.name.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase())}</div>
          <div class="community-card__info"><div class="community-card__name">${escapeHTML(community.name)}</div>
            ${community.institutionName ? `<div class="community-card__members">${escapeHTML(community.institutionName)}</div>` : ''}
            <span class="community-visibility-pill community-visibility-pill--${community.visibility === 'private' ? 'private' : 'public'}">${community.visibility === 'private' ? 'Privada · acesso após aprovação' : 'Aberta · adesão imediata'}</span>
            <div class="community-card__members">${escapeHTML(community.description || community.category || '')}</div></div>
          <div class="community-card__actions">${community.joined ? `<button class="community-chat-open-btn" type="button" data-open-community-chat="${escapeHTML(community.id)}">Abrir chat</button>` : ''}
            <button class="btn btn--sm ${community.joined ? 'btn--joined' : community.membershipStatus === 'pending' ? 'community-join-pending' : 'btn--primary'}" type="button" data-action="join-community" data-community-id="${escapeHTML(community.id)}" data-membership-status="${community.membershipStatus || ''}">${community.joined ? 'Aderiste' : community.membershipStatus === 'pending' ? 'Verificar pedido' : 'Aderir'}</button></div></article>`).join('') : renderEmptyState('Não encontrámos comunidades', 'As comunidades disponíveis vão aparecer aqui.')}
      </section>`);

      return `<div class="page-content">
        <div class="search-bar discover-search-bar">
          <button class="search-input-wrap discover-search-trigger" type="button" data-action="go-search" aria-label="Pesquisar temas, pessoas e comunidades">
            ${ICONS.search}<span class="discover-search-placeholder">Pesquisar temas, pessoas e comunidades</span><span class="discover-search-hint" aria-hidden="true">Enter ↵</span>
          </button>
          <button class="search-filter-btn discover-search-filter" type="button" data-action="open-filter" aria-label="Abrir filtros de pesquisa" title="Filtrar publicações">${ICONS.filter}</button>
        </div>
        ${sections.join('')}
        <section class="join-banner" data-action="go-communities" role="button" tabindex="0"><div><h2 class="join-banner__text">Aprende em conjunto</h2><p class="join-banner__sub">Encontra uma comunidade ligada aos teus estudos.</p></div><span class="join-banner__arrow">${ICONS.arrow}</span></section>
      </div>`;
    },

    afterRender(container) {
      window.CommunityChatUI?.attach(container);
    },
  };
})();
