(function () {
  'use strict';

  const root = document.getElementById('admin-root');

  function showError(error) {
    const denied = Number(error?.status) === 403;
    const expired = Number(error?.status) === 401;
    const title = denied ? 'Acesso reservado à administração' : expired ? 'A sessão expirou' : 'Não foi possível abrir o painel';
    const message = denied
      ? 'A conta autenticada não tem permissão para administrar a plataforma.'
      : expired
        ? 'Inicia sessão novamente para aceder ao painel administrativo.'
        : error?.message || 'Confirma se a API está ligada e tenta novamente.';
    root.innerHTML = `<section class="admin-standalone-state">
      <h1>${escapeHTML(title)}</h1>
      <p>${escapeHTML(message)}</p>
      <a class="admin-standalone-back" href="${expired ? 'login.html' : 'community.html'}">${expired ? 'Iniciar sessão' : 'Voltar ao feed'}</a>
    </section>`;
  }

  async function start() {
    try {
      const session = await window.ImpactaApi.me({ timeoutMs: 10000, cache: 'no-store' });
      if (!session?.user?.id) {
        const error = new Error('A sessão não está ativa. Inicia sessão novamente.');
        error.status = 401;
        throw error;
      }

      const overview = await window.ImpactaApi.adminData('overview', { days: 30 });
      const roles = new Set(Array.isArray(session.user.roles) ? session.user.roles : []);
      roles.add('admin');
      Object.assign(IMPACTA_DATA, {
        currentUser: {
          ...session.user,
          isAdmin: true,
          roles: [...roles],
          avatarUrl: window.ImpactaApi.mediaUrl(session.user.avatarUrl)
        }
      });
      window.IMPACTA_DATA = IMPACTA_DATA;
      window.I18n?.applyDOM(document.documentElement);

      const module = window.ImpactaAdminModule;
      if (!module) throw new Error('O módulo administrativo não foi carregado. Atualiza a página e tenta novamente.');
      root.innerHTML = module.render();
      await module.afterRender(root, overview);
      window.I18n?.applyDOM(root);
    } catch (error) {
      showError(error);
    }
  }

  void start();
})();
