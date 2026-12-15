(function () {
  'use strict';

  window.UsersModule = {
    currentFilter: 'all',

    render() {
      return `<div class="page-content"><div class="tabs" role="tablist" aria-label="Filtrar pessoas">
        <button class="tab-btn active" type="button" data-filter="all">Todas</button><button class="tab-btn" type="button" data-filter="student">Estudantes</button>
        <button class="tab-btn" type="button" data-filter="professor">Docentes</button><button class="tab-btn" type="button" data-filter="creator">Criadores</button>
      </div><div id="users-list">${this._renderUsers('all')}</div></div>`;
    },

    afterRender(container) {
      container.querySelectorAll('[data-filter]').forEach((button) => button.addEventListener('click', () => {
        this.currentFilter = button.dataset.filter;
        container.querySelectorAll('[data-filter]').forEach((item) => item.classList.toggle('active', item === button));
        container.querySelector('#users-list').innerHTML = this._renderUsers(this.currentFilter);
      }));
    },

    _renderUsers(filter) {
      const users = (IMPACTA_DATA.users || []).filter((user) => user.id !== IMPACTA_DATA.currentUser.id && (filter === 'all' || user.role === filter));
      return users.length ? users.map((user) => `<article class="user-card"><div class="avatar avatar--md">${user.avatarUrl ? `<img src="${escapeHTML(user.avatarUrl)}" alt="" class="sidebar-avatar-img" />` : `<div class="avatar-placeholder">${escapeHTML(user.initials)}</div>`}</div>
        <div class="user-card__info"><button class="user-card__name user-card__profile-link" type="button" data-action="view-profile" data-user-id="${escapeHTML(user.id)}">${escapeHTML(user.name)} ${user.verified ? `<span class="profile-verified-badge" role="img" aria-label="Conta verificada">${ICONS.verified}</span>` : ''}</button>
          <div class="user-card__uni">${escapeHTML(user.university || user.faculty || '')}</div></div>
        <button class="btn btn--sm ${user.followed ? 'btn--joined following' : 'btn--primary'}" type="button" data-action="follow-user" data-user-id="${escapeHTML(user.id)}">${user.followed ? 'A seguir' : 'Seguir'}</button></article>`).join('')
        : renderEmptyState('Não encontrámos pessoas nesta lista', 'Quando mais pessoas aderirem à Impactaao, vais encontrá-las aqui.');
    }
  };
})();
