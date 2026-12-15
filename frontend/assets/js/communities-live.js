(function () {
  'use strict';

  window.CommunitiesModule = {
    render() {
      const mine = IMPACTA_DATA.communities?.mine || [];
      const popular = IMPACTA_DATA.communities?.popular || [];
      return `<div class="page-content">
        <section class="hero-banner"><div class="hero-banner__content"><h2 class="hero-banner__title">Estuda em comunidade</h2><p class="hero-banner__desc">Encontra colegas com os mesmos interesses e aprende em conjunto.</p></div></section>
        <section><div class="section-header"><h2 class="section-header__title">As minhas comunidades</h2></div>
          ${mine.length ? mine.map((community) => this._renderCommunity(community)).join('') : renderEmptyState('Ainda não aderiste a uma comunidade', 'Explora as comunidades disponíveis e escolhe as que combinam contigo.')}
        </section>
        <section><div class="section-header"><h2 class="section-header__title">Comunidades disponíveis</h2></div>
          ${popular.length ? popular.map((community) => this._renderCommunity(community)).join('') : renderEmptyState('Não há outras comunidades disponíveis', 'As novas comunidades vão aparecer aqui.')}
        </section>
        <div style="padding:16px;"><button class="btn btn--outline btn--full" type="button" data-action="create-community">Criar comunidade</button></div>
      </div>`;
    },

    afterRender(container) {
      window.CommunityChatUI?.attach(container);
    },

    _renderCommunity(community) {
      const initials = community.name.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
      const pending = community.membershipStatus === 'pending';
      const visibilityLabel = community.visibility === 'private' ? 'Privada · acesso após aprovação' : 'Aberta · adesão imediata';
      const joinLabel = community.joined ? 'Já és membro' : pending ? 'Verificar pedido' : 'Aderir';
      return `<article class="community-card"><div class="community-icon" aria-hidden="true">${escapeHTML(initials)}</div>
        <div class="community-card__info"><div class="community-card__name">${escapeHTML(community.name)}</div>
          ${community.institutionName ? `<div class="community-card__members">${escapeHTML(community.institutionName)}</div>` : ''}
          <span class="community-visibility-pill community-visibility-pill--${community.visibility === 'private' ? 'private' : 'public'}">${escapeHTML(visibilityLabel)}</span>
          <div class="community-card__members">${escapeHTML(community.description || community.category || 'Comunidade académica')}</div></div>
        <div class="community-card__actions">
          ${community.joined ? `<button class="community-chat-open-btn" type="button" data-open-community-chat="${escapeHTML(community.id)}"><span aria-hidden="true">✦</span> Abrir chat</button>` : ''}
          <button class="btn btn--sm ${community.joined ? 'btn--joined' : pending ? 'community-join-pending' : 'btn--primary'}" type="button" data-action="join-community" data-community-id="${escapeHTML(community.id)}" data-membership-status="${pending ? 'pending' : community.membershipStatus || ''}">${escapeHTML(joinLabel)}</button>
        </div></article>`;
    }
  };
})();
