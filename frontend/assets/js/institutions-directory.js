(function () {
  'use strict';

  const state = { institutions: null, highlightedId: '', error: '' };
  const escape = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[character]);
  const countLabel = (count) => `${count} ${count === 1 ? 'perfil associado' : 'perfis associados'}`;
  const formatCount = (count) => new Intl.NumberFormat(window.I18n?.currentLang || 'pt-AO').format(count);
  const categoryLabel = (category) => ({
    university: 'Universidade', polytechnic: 'Politécnico', institute: 'Instituto',
    high_school: 'Ensino secundário', other: 'Outra instituição'
  })[category] || 'Instituição';

  function renderInstitution(institution, index) {
    const name = String(institution.name || 'Instituição').trim();
    const acronym = String(institution.acronym || '').trim();
    const count = Math.max(0, Math.trunc(Number(institution.profile_count) || 0));
    const location = [institution.city, institution.region, institution.country_code].filter(Boolean).join(' · ');
    const logo = institution.logo_media_id
      ? window.ImpactaApi?.mediaUrl?.(`/api/media/${institution.logo_media_id}`)
      : '';
    const mark = acronym || name.split(/\s+/).slice(0, 2).map((part) => part[0]).join('');
    const highlighted = String(institution.id) === state.highlightedId;

    return `<article class="institution-directory-card${highlighted ? ' is-highlighted' : ''}" data-institution-card="${escape(institution.id)}">
      <span class="institution-directory-rank" aria-hidden="true">${String(index + 1).padStart(2, '0')}</span>
      <span class="institution-directory-logo" aria-hidden="true"><span>${escape(mark.toUpperCase())}</span>${logo ? `<img data-widget-image src="${escape(logo)}" alt="" loading="lazy" />` : ''}</span>
      <div class="institution-directory-copy">
        <h2 title="${escape(name)}">${escape(name)}</h2>
        <p>${escape([acronym, categoryLabel(institution.category), location].filter(Boolean).join(' · '))}</p>
      </div>
      <div class="institution-directory-students"><strong>${formatCount(count)}</strong><span>${escape(countLabel(count))}</span></div>
    </article>`;
  }

  function renderResults(container, query = '') {
    const results = container.querySelector('[data-institution-results]');
    const summary = container.querySelector('[data-institution-summary]');
    if (!results || !summary) return;
    if (state.error) {
      summary.textContent = state.error;
      results.innerHTML = '<div class="institution-directory-empty" role="status"><strong>Não foi possível carregar as instituições.</strong><span>Confirma a ligação e tenta novamente.</span><button type="button" data-reload-institutions>Voltar a tentar</button></div>';
      results.querySelector('[data-reload-institutions]')?.addEventListener('click', () => { state.error = ''; void load(container); });
      return;
    }

    const term = query.trim().toLocaleLowerCase('pt-AO');
    const institutions = (state.institutions || []).filter((institution) => {
      const searchable = [institution.name, institution.acronym, institution.city, institution.region, institution.country_code]
        .filter(Boolean).join(' ').toLocaleLowerCase('pt-AO');
      return !term || searchable.includes(term);
    });
    summary.textContent = `${formatCount(institutions.length)} ${institutions.length === 1 ? 'instituição' : 'instituições'}`;
    results.innerHTML = institutions.length
      ? institutions.map(renderInstitution).join('')
      : '<div class="institution-directory-empty" role="status"><strong>Nenhuma instituição encontrada.</strong><span>Experimenta pesquisar pelo nome, sigla ou cidade.</span></div>';

    if (state.highlightedId) {
      const highlighted = results.querySelector('.is-highlighted');
      highlighted?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      window.setTimeout(() => highlighted?.classList.remove('is-highlighted'), 2200);
      state.highlightedId = '';
    }
  }

  async function load(container) {
    if (state.institutions) {
      renderResults(container, container.querySelector('[data-institution-search]')?.value || '');
      return;
    }
    const results = container.querySelector('[data-institution-results]');
    if (results) results.innerHTML = '<p class="institution-directory-loading" role="status">A carregar instituições…</p>';
    try {
      const response = await window.ImpactaApi.listInstitutions();
      state.institutions = Array.isArray(response?.institutions) ? response.institutions : [];
      state.error = '';
      if (container.isConnected) renderResults(container, container.querySelector('[data-institution-search]')?.value || '');
    } catch (error) {
      state.error = error?.message || 'Falha ao carregar o catálogo de instituições.';
      if (container.isConnected) renderResults(container);
    }
  }

  window.InstitutionsDirectoryModule = {
    open(institutionId = '') {
      state.highlightedId = String(institutionId || '');
      state.institutions = null;
      state.error = '';
    },
    render() {
      return `<div class="page-content institution-directory-page">
        <header class="institution-directory-heading">
          <h1>Instituições</h1>
          <p>Encontra uma instituição e consulta quantos perfis activos estão associados.</p>
        </header>
        <label class="institution-directory-search"><span aria-hidden="true">⌕</span><input type="search" data-institution-search aria-label="Pesquisar instituições" placeholder="Pesquisar por nome, sigla ou cidade" autocomplete="off" /></label>
        <p class="institution-directory-summary" data-institution-summary role="status">A carregar o catálogo…</p>
        <div class="institution-directory-list" data-institution-results aria-live="polite"></div>
        <p class="institution-directory-note">A contagem inclui perfis activos associados pelo nome ou pela instituição seleccionada.</p>
      </div>`;
    },
    afterRender(container) {
      const search = container.querySelector('[data-institution-search]');
      search?.addEventListener('input', () => renderResults(container, search.value));
      void load(container);
    }
  };
})();
