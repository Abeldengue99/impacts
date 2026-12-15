(function () {
  'use strict';

  const state = {
    tab: 'all', jobs: [], mine: { saved: [], applications: [] },
    adminJobs: [], adminApplications: [], adminReports: [],
    adminPages: { jobs: 1, applications: 1, reports: 1 }, adminPagination: {}, adminJobFilter: '',
    filters: { q: '', type: '', mode: '', province: '' },
    loading: false, error: '', selectedJob: null, modal: '',
    requestId: 0, searchTimer: 0
  };

  const escape = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[character]);
  const api = () => window.ImpactaApi;
  const locale = () => ['pt-AO', 'en', 'fr'].includes(window.I18n?.currentLang) ? window.I18n.currentLang : 'pt-AO';
  const admin = () => window.IMPACTA_DATA?.currentUser?.isAdmin === true
    || window.IMPACTA_DATA?.currentUser?.roles?.includes('admin') === true;
  const jobTypes = {
    full_time: 'Emprego a tempo inteiro', part_time: 'Emprego a tempo parcial',
    internship_professional: 'Estágio profissional', internship_curricular: 'Estágio curricular',
    apprenticeship: 'Aprendizagem', volunteer: 'Voluntariado'
  };
  const workModes = { onsite: 'Presencial', hybrid: 'Híbrido', remote: 'Remoto' };
  const applicationStatuses = {
    applied: 'Candidatura enviada', under_review: 'Em análise', interview: 'Entrevista',
    offer: 'Proposta', rejected: 'Não seleccionada', withdrawn: 'Retirada'
  };

  function safeExternalUrl(value) {
    try {
      const url = new URL(String(value || ''));
      return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
    } catch (_) { return ''; }
  }

  function safeExternalEmail(value) {
    const email = String(value || '').trim().toLowerCase();
    return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : '';
  }

  function isImpactaaoRecruiter(name) {
    return String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase() === 'impactaao';
  }

  function usesImpactaaoApplication(job) {
    return job?.applicationMethod === 'internal' && isImpactaaoRecruiter(job.employerName);
  }

  function formatDate(value) {
    if (!value) return '';
    const date = new Date(`${String(value).slice(0, 10)}T12:00:00`);
    return Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat(locale(), { dateStyle: 'medium' }).format(date);
  }

  function notify(type, message) {
    if (window.Toast?.[type]) window.Toast[type](message);
    else window.ImpactaNotifications?.show(message, type);
  }

  function render() {
    return `<main class="page-content jobs-page">
      <header class="jobs-heading">
        <div><span class="jobs-kicker">OPORTUNIDADES</span><h1>Vagas e estágios</h1>
          <p>Encontra oportunidades de emprego e estágio em Angola. Guarda as que te interessam e acompanha as tuas candidaturas.</p></div>
        <span class="jobs-heading-mark" aria-hidden="true">↗</span>
      </header>
      <nav class="jobs-tabs" aria-label="Secções de vagas">
        <button type="button" data-jobs-tab="all" aria-current="page">Explorar vagas</button>
        <button type="button" data-jobs-tab="saved" aria-current="false">Guardadas</button>
        <button type="button" data-jobs-tab="applications" aria-current="false">As minhas candidaturas</button>
        ${admin() ? '<button type="button" data-jobs-tab="admin" aria-current="false">Gestão</button>' : ''}
      </nav>
      <div class="jobs-workspace" data-jobs-workspace>
        <div class="jobs-filters" data-jobs-filters>
          <label class="jobs-search"><span aria-hidden="true">⌕</span><input type="search" name="q" data-job-filter="q" placeholder="Cargo, entidade ou área" autocomplete="off" /></label>
          <label><span>Tipo de oportunidade</span><select data-job-filter="type"><option value="">Todos os tipos</option>${Object.entries(jobTypes).map(([key, label]) => `<option value="${key}">${escape(label)}</option>`).join('')}</select></label>
          <label><span>Modo de trabalho</span><select data-job-filter="mode"><option value="">Todos os modos</option>${Object.entries(workModes).map(([key, label]) => `<option value="${key}">${escape(label)}</option>`).join('')}</select></label>
          <label><span>Província</span><input type="search" data-job-filter="province" placeholder="Ex.: Luanda" autocomplete="address-level1" /></label>
          <button type="button" class="btn btn--primary" data-jobs-search>Pesquisar</button>
        </div>
        <div class="jobs-results" data-jobs-results aria-live="polite" aria-busy="true"></div>
      </div>
      <div class="jobs-modal-host" data-jobs-modal-host></div>
    </main>`;
  }

  function renderJobCard(job, { applied = false } = {}) {
    const locationValue = [job.city, job.province].filter(Boolean).join(' · ');
    const location = locationValue ? `<span data-translate-ignore>${escape(locationValue)}</span>` : '<span>Localização a confirmar</span>';
    const type = jobTypes[job.jobType] || 'Oportunidade';
    const internal = usesImpactaaoApplication(job);
    const method = internal ? 'Candidatura na Impactaao' : 'Candidatura no site ou email da entidade';
    const currentStatus = job.applicationStatus ? applicationStatuses[job.applicationStatus] : '';
    const label = job.applicationStatus
      ? currentStatus || 'Candidatura acompanhada'
      : applied ? 'Candidatura acompanhada' : method;
    const canApplyHere = !applied && !job.applicationStatus && internal && state.tab === 'all';
    return `<article class="jobs-card" data-job-card="${escape(job.id)}">
      <div class="jobs-card__top"><span class="jobs-type">${escape(type)}</span>
        <button type="button" class="jobs-save${job.isSaved ? ' is-saved' : ''}" data-job-save="${escape(job.id)}" aria-pressed="${job.isSaved ? 'true' : 'false'}" aria-label="${job.isSaved ? 'Remover vaga guardada' : 'Guardar vaga'}">${job.isSaved ? '★' : '☆'}</button>
      </div>
      <button type="button" class="jobs-card__main" data-job-open="${escape(job.id)}">
        <span class="jobs-employer-mark" aria-hidden="true">${escape(String(job.employerName || 'E').trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase())}</span>
        <span class="jobs-card__copy"><strong data-translate-ignore>${escape(job.title)}</strong><span class="jobs-employer" data-translate-ignore>${escape(job.employerName)}${job.employerVerified ? '<span class="jobs-verified" title="Entidade verificada pela Impactaao" aria-label="Entidade verificada">✓</span>' : ''}</span>
          <span class="jobs-meta">${location} <span aria-hidden="true">·</span> ${escape(workModes[job.workMode] || '')}</span>
          <span class="jobs-meta"><span data-translate-ignore>${escape(job.compensation)}${job.internshipDuration ? ` · ${escape(job.internshipDuration)}` : ''}</span></span></span>
        <span class="jobs-arrow" aria-hidden="true">↗</span>
      </button>
      <div class="jobs-card__bottom"><span>${escape(label)}</span><span>Prazo: ${escape(formatDate(job.applicationDeadline))}</span></div>
      ${canApplyHere ? `<div class="jobs-card__actions"><button type="button" class="jobs-card__apply" data-job-apply-open="${escape(job.id)}">Candidatar-me</button></div>` : ''}
    </article>`;
  }

  function emptyState(title, copy) {
    return `<div class="jobs-empty" role="status"><span aria-hidden="true">✦</span><strong>${escape(title)}</strong><p>${escape(copy)}</p></div>`;
  }

  function renderLoadingState(tab = state.tab) {
    const skeleton = (application = false) => `<article class="jobs-card jobs-skeleton-card" aria-hidden="true">
      <div class="jobs-card__top"><span class="jobs-skeleton-line jobs-skeleton-line--tag"></span><span class="jobs-skeleton-circle"></span></div>
      <div class="jobs-card__main"><span class="jobs-skeleton-mark"></span><span class="jobs-card__copy"><span class="jobs-skeleton-line jobs-skeleton-line--title"></span><span class="jobs-skeleton-line jobs-skeleton-line--medium"></span><span class="jobs-skeleton-line jobs-skeleton-line--short"></span><span class="jobs-skeleton-line jobs-skeleton-line--short"></span></span></div>
      <div class="jobs-card__bottom"><span class="jobs-skeleton-line jobs-skeleton-line--medium"></span><span class="jobs-skeleton-line jobs-skeleton-line--short"></span></div>
      ${application ? '<div class="jobs-skeleton-line jobs-skeleton-line--button"></div>' : ''}
    </article>`;
    const applications = tab === 'applications';
    const items = Array.from({ length: 2 }, () => applications
      ? `<div class="jobs-application-row jobs-skeleton-application">${skeleton(true)}<div class="jobs-application-state"><span class="jobs-skeleton-line jobs-skeleton-line--short"></span><span class="jobs-skeleton-line jobs-skeleton-line--medium"></span><span class="jobs-skeleton-line jobs-skeleton-line--short"></span></div></div>`
      : skeleton()).join('');
    const label = applications ? 'A carregar candidaturas...' : tab === 'saved' ? 'A carregar vagas guardadas...' : 'A carregar oportunidades...';
    return `<div class="jobs-loading-state" role="status" aria-label="${label}">
      <div class="jobs-loading-label"><span class="jobs-spinner" aria-hidden="true"></span><span>${label}</span></div>
      <div class="${applications ? 'jobs-list' : 'jobs-grid'}" aria-hidden="true">${items}</div>
    </div>`;
  }

  function renderApplications(applications) {
    applications = applications.filter((item) => item.applicationMethod === 'internal' && isImpactaaoRecruiter(item.employerName));
    if (!applications.length) return emptyState('Ainda não tens candidaturas Impactaao', 'Só as vagas da Impactaao recebem candidaturas nesta plataforma. Para outras entidades, usa o site ou email indicado no anúncio.');
    return `<div class="jobs-list">${applications.map((item) => {
      const job = { ...item, isSaved: item.isSaved === true, applicationStatus: item.applicationStatus };
      return `<div class="jobs-application-row">${renderJobCard(job, { applied: true })}
        <div class="jobs-application-state"><span>Estado</span><strong>${escape(applicationStatuses[item.applicationStatus] || 'Candidatura enviada')}</strong><time datetime="${escape(item.appliedAt || '')}">Enviada a ${escape(formatDate(item.appliedAt))}</time>
          ${['applied', 'under_review'].includes(item.applicationStatus) ? `<button type="button" data-job-withdraw="${escape(item.applicationId)}">Retirar candidatura</button>` : ''}
          ${item.applicationMethod === 'external' ? '<small>O processo de selecção é acompanhado pela entidade.</small>' : ''}</div></div>`;
    }).join('')}</div>`;
  }

  function adminPager(list, pagination) {
    if (!pagination || Number(pagination.totalPages) <= 1) return '';
    const page = Math.max(1, Number(pagination.page) || 1);
    const totalPages = Math.max(1, Number(pagination.totalPages) || 1);
    return `<nav class="jobs-admin-pager" aria-label="Paginação"><span>Página ${page} de ${totalPages} · ${Number(pagination.total) || 0} registos</span><div><button type="button" data-jobs-admin-page="${list}" data-page="${page - 1}" ${page <= 1 ? 'disabled' : ''}>Anterior</button><button type="button" data-jobs-admin-page="${list}" data-page="${page + 1}" ${pagination.hasNext ? '' : 'disabled'}>Seguinte</button></div></nav>`;
  }

  function renderAdmin(container) {
    const jobCards = state.adminJobs.length ? state.adminJobs.map((job) => `<article class="jobs-admin-row">
      <div><span class="jobs-type">${escape(jobTypes[job.jobType] || job.jobType)}</span><h3 data-translate-ignore>${escape(job.title)}</h3><p><span data-translate-ignore>${escape(job.employerName)}</span> · ${escape(job.status)} · ${Number(job.applicationCount) || 0} candidaturas${Number(job.pendingReportCount) ? ` · ${Number(job.pendingReportCount)} denúncias` : ''}</p></div>
      <div class="jobs-admin-actions"><button type="button" class="btn btn--outline btn--sm" data-admin-applications="${escape(job.id)}">Ver candidaturas</button>${job.status === 'published' ? `<button type="button" class="btn btn--ghost btn--sm" data-job-admin-status="${escape(job.id)}" data-status="paused">Pausar</button>` : job.status === 'paused' ? `<button type="button" class="btn btn--ghost btn--sm" data-job-admin-status="${escape(job.id)}" data-status="published">Reabrir</button><button type="button" class="btn btn--ghost btn--sm" data-job-admin-status="${escape(job.id)}" data-status="closed">Encerrar</button>` : ''}</div>
    </article>`).join('') : emptyState('Ainda não há vagas publicadas', 'Publica a primeira oportunidade aprovada pela equipa Impactaao.');

    const applications = state.adminApplications.length ? `<section class="jobs-admin-panel"><h2>Candidaturas ${state.adminJobFilter ? 'da vaga seleccionada' : 'recentes'}</h2>${state.adminApplications.map((item) => `<article class="jobs-candidate-row">
      <div class="jobs-candidate-copy"><strong data-translate-ignore>${escape(item.candidateName || 'Candidatura externa')}</strong><span><span data-translate-ignore>${escape(item.jobTitle)}</span> · <span data-translate-ignore>${escape(item.employerName)}</span></span>
        ${item.candidateEmail ? `<a href="mailto:${escape(item.candidateEmail)}">${escape(item.candidateEmail)}</a>` : '<small>Aplicação feita no site da entidade</small>'}
        ${item.candidateMajor || item.candidateInstitution ? `<small>${escape([item.candidateMajor, item.candidateInstitution].filter(Boolean).join(' · '))}</small>` : ''}
        ${item.coverLetter ? `<p>${escape(item.coverLetter)}</p>` : ''}
        ${item.resumeMediaId ? `<a class="jobs-resume-link" href="${escape(api()?.base || '/api')}/jobs/applications/${escape(item.id)}/resume">Transferir CV PDF</a>` : ''}</div>
      <label class="jobs-status-control"><span>Estado</span>${item.applicationMethod === 'external' ? `<strong>${escape(applicationStatuses[item.status] || item.status)}</strong>` : `<select data-admin-application-status="${escape(item.id)}"><option value="applied" ${item.status === 'applied' ? 'selected' : ''}>Enviada</option><option value="under_review" ${item.status === 'under_review' ? 'selected' : ''}>Em análise</option><option value="interview" ${item.status === 'interview' ? 'selected' : ''}>Entrevista</option><option value="offer" ${item.status === 'offer' ? 'selected' : ''}>Proposta</option><option value="rejected" ${item.status === 'rejected' ? 'selected' : ''}>Não seleccionada</option></select>`}</label>
      <time datetime="${escape(item.createdAt)}">${escape(formatDate(item.createdAt))}</time>
    </article>`).join('')}</section>` : '';
    const reports = state.adminReports.length ? `<section class="jobs-admin-panel"><h2>Denúncias por analisar</h2>${state.adminReports.map((item) => `<article class="jobs-report-row"><div><strong>${escape(item.jobTitle)}</strong><span>${escape(item.employerName)} · ${escape(item.reason)}</span>${item.description ? `<p>${escape(item.description)}</p>` : ''}</div><button type="button" data-job-report-review="${escape(item.id)}" data-status="resolved">Resolvida</button><button type="button" data-job-report-review="${escape(item.id)}" data-status="dismissed">Arquivar</button></article>`).join('')}</section>` : '';

    container.innerHTML = `<div class="jobs-admin"><header><div><span class="jobs-kicker">ADMINISTRAÇÃO</span><h2>Gestão de vagas</h2><p>Apenas administradores podem publicar vagas e consultar candidaturas. Confirma a identidade da entidade antes da publicação.</p></div><button type="button" class="btn btn--primary" data-jobs-create>+ Publicar vaga</button></header>
      <div class="jobs-admin-list">${jobCards}</div>${applications}${reports}</div>`;
    const adminLists = container.querySelectorAll('.jobs-admin-panel');
    const adminJobsList = container.querySelector('.jobs-admin-list');
    adminJobsList?.insertAdjacentHTML('afterend', adminPager('jobs', state.adminPagination.jobs));
    [...adminLists].find((panel) => panel.querySelector('h2')?.textContent.startsWith('Candidaturas'))
      ?.insertAdjacentHTML('beforeend', adminPager('applications', state.adminPagination.applications));
    [...adminLists].find((panel) => panel.querySelector('h2')?.textContent.startsWith('Den'))
      ?.insertAdjacentHTML('beforeend', adminPager('reports', state.adminPagination.reports));
  }

  async function load(container) {
    const requestId = ++state.requestId;
    const results = container.querySelector('[data-jobs-results]');
    if (!results) return;
    state.loading = true;
    state.error = '';
    results.setAttribute('aria-busy', 'true');
    results.innerHTML = renderLoadingState();
    try {
      if (state.tab === 'admin' && admin()) {
        const pageQuery = (list, extra = {}) => {
          const params = new URLSearchParams({ page: String(state.adminPages[list] || 1), pageSize: '50' });
          Object.entries(extra).forEach(([key, value]) => { if (value) params.set(key, value); });
          return params.toString();
        };
        const [jobsResponse, applicationsResponse, reportsResponse] = await Promise.all([
          api().request(`/jobs/admin?${pageQuery('jobs')}`, { cache: 'no-store' }),
          api().request(`/jobs/admin/applications?${pageQuery('applications', { jobId: state.adminJobFilter })}`, { cache: 'no-store' }),
          api().request(`/jobs/admin/reports?${pageQuery('reports')}`, { cache: 'no-store' })
        ]);
        if (requestId !== state.requestId) return;
        state.adminJobs = jobsResponse?.jobs || [];
        state.adminApplications = applicationsResponse?.applications || [];
        state.adminReports = reportsResponse?.reports || [];
        state.adminPagination = {
          jobs: jobsResponse?.pagination || {}, applications: applicationsResponse?.pagination || {},
          reports: reportsResponse?.pagination || {}
        };
        results.innerHTML = '<div data-jobs-admin-root></div>';
        renderAdmin(results.querySelector('[data-jobs-admin-root]'));
        return;
      }
      if (state.tab === 'saved' || state.tab === 'applications') {
        const mine = await api().request('/jobs/my', { cache: 'no-store' });
        if (requestId !== state.requestId) return;
        state.mine = mine;
        const items = state.tab === 'saved' ? (state.mine.saved || []) : (state.mine.applications || []);
        if (state.tab === 'applications') results.innerHTML = renderApplications(items);
        else results.innerHTML = items.length ? `<div class="jobs-grid">${items.map((job) => renderJobCard(job)).join('')}</div>`
          : emptyState('Ainda não guardaste vagas', 'Usa a estrela de uma oportunidade para voltar a encontrá-la mais tarde.');
        return;
      }
      const params = new URLSearchParams({ limit: '30' });
      Object.entries(state.filters).forEach(([key, value]) => { if (value) params.set(key, value); });
      const response = await api().request(`/jobs?${params.toString()}`, { cache: 'no-store' });
      if (requestId !== state.requestId) return;
      state.jobs = response?.jobs || [];
      results.innerHTML = state.jobs.length
        ? `<div class="jobs-grid">${state.jobs.map((job) => renderJobCard(job)).join('')}</div>`
        : emptyState('Não encontrámos vagas com estes filtros', 'Experimenta mudar o tipo de oportunidade, o modo de trabalho ou a província.');
    } catch (error) {
      if (requestId !== state.requestId) return;
      state.error = error?.message || 'Não foi possível carregar as vagas.';
      results.innerHTML = `<div class="jobs-error" role="alert"><strong>Não foi possível carregar as oportunidades.</strong><p>${escape(state.error)}</p><button type="button" class="btn btn--outline" data-jobs-retry>Tentar novamente</button></div>`;
    } finally {
      if (requestId === state.requestId) {
        state.loading = false;
        results.setAttribute('aria-busy', 'false');
      }
    }
  }

  function showModal(container, content, type) {
    state.modal = type;
    const host = container.querySelector('[data-jobs-modal-host]');
    if (!host) return;
    host.innerHTML = `<div class="jobs-modal-backdrop" data-job-modal-backdrop><section class="jobs-modal jobs-modal--${escape(type)}" data-modal-type="${escape(type)}" role="dialog" aria-modal="true" aria-labelledby="jobs-modal-title">${content}</section></div>`;
    host.querySelector('[data-job-modal-close]')?.focus();
  }

  function closeModal(container) {
    state.modal = '';
    const host = container.querySelector('[data-jobs-modal-host]');
    if (host) host.replaceChildren();
  }

  async function openDetails(container, jobId) {
    let job = [...state.jobs, ...(state.mine.saved || []), ...(state.mine.applications || []), ...state.adminJobs].find((item) => item.id === jobId);
    if (!job) {
      try { job = (await api().request(`/jobs/${encodeURIComponent(jobId)}`)).job; }
      catch (error) { return notify('error', error.message); }
    }
    state.selectedJob = job;
    const external = !usesImpactaaoApplication(job);
    const alreadyApplied = Boolean(job.applicationStatus);
    const url = safeExternalUrl(job.applyUrl);
    const email = safeExternalEmail(job.applyEmail);
    showModal(container, `<header class="jobs-modal__header"><div><span class="jobs-kicker">${escape(jobTypes[job.jobType] || 'OPORTUNIDADE')}</span><h2 id="jobs-modal-title" data-translate-ignore>${escape(job.title)}</h2><p><span data-translate-ignore>${escape(job.employerName)}</span>${job.employerVerified ? ' · Entidade verificada pela Impactaao' : ''}</p></div><button type="button" class="jobs-modal-close" data-job-modal-close aria-label="Fechar">×</button></header>
      <div class="jobs-detail-meta"><span>${escape([job.city, job.province].filter(Boolean).join(' · ') || 'Localização a confirmar')}</span><span>${escape(workModes[job.workMode] || '')}</span><span>Prazo: ${escape(formatDate(job.applicationDeadline))}</span></div>
      <div class="jobs-detail-compensation"><strong>Remuneração e condições</strong><span data-translate-ignore>${escape(job.compensation)}</span>${job.internshipDuration ? `<span>Duração: <span data-translate-ignore>${escape(job.internshipDuration)}</span></span>` : ''}</div>
      <section class="jobs-detail-copy"><h3>Sobre a oportunidade</h3><p data-translate-ignore>${escape(job.description).replace(/\n/g, '<br>')}</p>${job.requirements ? `<h3>Requisitos</h3><p data-translate-ignore>${escape(job.requirements).replace(/\n/g, '<br>')}</p>` : ''}</section>
      <div class="jobs-detail-footer"><button type="button" class="btn btn--ghost" data-job-report-open="${escape(job.id)}">Denunciar vaga</button>
      ${external
        ? `${url ? `<a class="btn btn--primary" href="${escape(url)}" target="_blank" rel="noopener noreferrer">Candidatar-se no site ↗</a>` : ''}${email ? `<a class="btn btn--outline" href="mailto:${escape(email)}?subject=${encodeURIComponent(`Candidatura: ${job.title}`)}">Enviar candidatura por email</a>` : ''}${!url && !email ? '<span class="jobs-applied-label">A entidade ainda não indicou um site ou email para candidatura.</span>' : ''}`
        : alreadyApplied ? `<span class="jobs-applied-label">${escape(applicationStatuses[job.applicationStatus] || 'Candidatura enviada')}</span>`
          : `<button type="button" class="btn btn--primary" data-job-apply-open="${escape(job.id)}">Candidatar-me</button>`}</div>
      ${external ? '<p class="jobs-external-note">As vagas de outras entidades recebem candidaturas directamente no site ou email indicado. A Impactaao não recebe o teu CV nem os teus dados de candidatura.</p>' : ''}`, 'details');
  }

  function applyModal(container, job) {
    showModal(container, `<header class="jobs-modal__header"><div><span class="jobs-kicker">CANDIDATURA PRIVADA</span><h2 id="jobs-modal-title">Candidatar-me a <span data-translate-ignore>${escape(job.title)}</span></h2><p data-translate-ignore>${escape(job.employerName)}</p></div><button type="button" class="jobs-modal-close" data-job-modal-close aria-label="Fechar">×</button></header>
      <p class="jobs-privacy-note">O teu nome, email confirmado e área de estudo serão partilhados apenas com a equipa que gere esta vaga. O CV é opcional e será guardado de forma privada.</p>
      <form class="jobs-application-form" data-job-apply-form="${escape(job.id)}" novalidate>
        <label><span>Mensagem de apresentação <small>(opcional)</small></span><textarea name="coverLetter" maxlength="4000" rows="5" placeholder="Conta brevemente porque te interessa esta oportunidade e o que podes contribuir."></textarea></label>
        <label class="jobs-file-field"><span>CV em PDF <small>(opcional, até 5 MB)</small></span><input type="file" name="resume" accept="application/pdf,.pdf" /></label>
        <label class="jobs-consent"><input type="checkbox" name="shareProfile" required /><span>Autorizo a partilha do meu perfil e do email confirmado com a equipa responsável por esta vaga.</span></label>
        <p class="jobs-form-status" data-job-form-status role="status" aria-live="polite"></p>
        <div class="jobs-modal-actions"><button type="button" class="btn btn--ghost" data-job-modal-close>Cancelar</button><button type="submit" class="btn btn--primary">Enviar candidatura</button></div>
      </form>`, 'apply');
  }

  function reportModal(container, jobId) {
    showModal(container, `<header class="jobs-modal__header"><div><span class="jobs-kicker">SEGURANÇA</span><h2 id="jobs-modal-title">Denunciar vaga</h2><p>A denúncia será analisada pela equipa Impactaao.</p></div><button type="button" class="jobs-modal-close" data-job-modal-close aria-label="Fechar">×</button></header>
      <form class="jobs-report-form" data-job-report-form="${escape(jobId)}" novalidate><label><span>Motivo</span><select name="reason" required><option value="">Escolhe um motivo</option><option value="fraud">Suspeita de fraude ou cobrança</option><option value="inaccurate">Informação falsa ou incompleta</option><option value="discriminatory">Discriminação</option><option value="broken_link">Link quebrado</option><option value="other">Outro</option></select></label><label><span>Detalhes <small>(opcional)</small></span><textarea name="description" maxlength="2000" rows="4"></textarea></label><p class="jobs-form-status" data-job-form-status role="status" aria-live="polite"></p><div class="jobs-modal-actions"><button type="button" class="btn btn--ghost" data-job-modal-close>Cancelar</button><button type="submit" class="btn btn--primary">Enviar denúncia</button></div></form>`, 'report');
  }

  function updateJobRecruitmentFields(form) {
    if (!form) return;
    const method = form.elements.namedItem('applicationMethod');
    const internalOption = method?.querySelector('option[value="internal"]');
    const platformRecruiter = isImpactaaoRecruiter(form.elements.namedItem('employerName')?.value);
    if (internalOption) internalOption.disabled = !platformRecruiter;
    if (!platformRecruiter && method?.value === 'internal') method.value = 'external';
    const external = method?.value !== 'internal';
    const urlField = form.querySelector('[data-job-external-url]');
    const emailField = form.querySelector('[data-job-external-email]');
    if (urlField) urlField.hidden = !external;
    if (emailField) emailField.hidden = !external;
    [urlField?.querySelector('input'), emailField?.querySelector('input')].forEach((input) => {
      if (!input) return;
      if (!external) input.value = '';
      input.disabled = !external;
    });
  }

  function adminForm(container) {
    const types = Object.entries(jobTypes).map(([value, label]) => `<option value="${value}">${escape(label)}</option>`).join('');
    showModal(container, `<header class="jobs-modal__header"><div><span class="jobs-kicker">PUBLICAÇÃO VERIFICADA</span><h2 id="jobs-modal-title">Publicar vaga</h2><p>Preenche os dados e confirma a revisão da entidade.</p></div><button type="button" class="jobs-modal-close" data-job-modal-close aria-label="Fechar">×</button></header>
      <form class="jobs-admin-form" data-job-create-form novalidate>
        <div class="jobs-form-grid"><label><span>Entidade empregadora</span><input name="employerName" required maxlength="180" /></label><label><span>Site oficial HTTPS</span><input name="employerWebsite" type="url" placeholder="https://" maxlength="2048" /></label>
          <label><span>Localização da entidade</span><input name="employerLocation" maxlength="180" /></label><label><span>Título da vaga</span><input name="title" required minlength="3" maxlength="180" /></label>
          <label><span>Área profissional</span><input name="category" required maxlength="120" placeholder="Ex.: Engenharia Informática" /></label><label><span>Tipo</span><select name="jobType" required>${types}</select></label>
          <label><span>Modo de trabalho</span><select name="workMode" required><option value="onsite">Presencial</option><option value="hybrid">Híbrido</option><option value="remote">Remoto</option></select></label><label><span>Província</span><input name="province" maxlength="120" /></label>
          <label><span>Cidade</span><input name="city" maxlength="120" /></label><label><span>Prazo de candidatura</span><input name="applicationDeadline" type="date" required /></label>
          <label><span>Remuneração/condições</span><input name="compensation" required maxlength="180" placeholder="Ex.: 250 000 Kz/mês ou não remunerado" /></label><label><span>Duração do estágio, se aplicável</span><input name="internshipDuration" maxlength="120" placeholder="Ex.: 6 meses" /></label>
          <label><span>Receber candidaturas</span><select name="applicationMethod"><option value="external" selected>No site ou email da entidade</option><option value="internal" disabled>Na Impactaao (só para recrutamento Impactaao)</option></select></label><label data-job-external-url><span>Link HTTPS de candidatura <small>(opcional)</small></span><input name="applyUrl" type="url" placeholder="https://" maxlength="2048" /></label><label data-job-external-email><span>Email para candidatura <small>(opcional; também detectado na descrição)</small></span><input name="applyEmail" type="email" placeholder="recrutamento@entidade.ao" maxlength="254" /></label>
        </div><label><span>Descrição (mínimo 30 caracteres)</span><textarea name="description" required minlength="30" maxlength="12000" rows="6"></textarea></label><label><span>Requisitos</span><textarea name="requirements" maxlength="8000" rows="4"></textarea></label>
        <label class="jobs-consent"><input type="checkbox" name="employerVerified" required /><span>Confirmei a identidade da entidade, a autorização para publicar e a exactidão destas condições.</span></label>
        <p class="jobs-form-status" data-job-form-status role="status" aria-live="polite"></p><div class="jobs-modal-actions"><button type="button" class="btn btn--ghost" data-job-modal-close>Cancelar</button><button type="submit" class="btn btn--primary">Publicar vaga</button></div>
      </form>`, 'create');
    updateJobRecruitmentFields(container.querySelector('[data-job-create-form]'));
  }

  async function waitForResume(mediaId) {
    for (let attempt = 0; attempt < 45; attempt += 1) {
      const response = await api().request(`/media/${encodeURIComponent(mediaId)}/status`, { cache: 'no-store', timeoutMs: 10000 });
      const status = response?.media?.status;
      if (status === 'ready') return;
      if (status === 'rejected') throw new Error('O processador não aceitou este CV. Confirma que é um PDF válido.');
      await new Promise((resolve) => window.setTimeout(resolve, 1000));
    }
    throw new Error('A validação do CV demorou demasiado. Tenta enviar novamente mais tarde.');
  }

  async function submitApply(event, container) {
    event.preventDefault();
    const form = event.target;
    const status = form.querySelector('[data-job-form-status]');
    const submit = form.querySelector('[type="submit"]');
    const jobId = form.dataset.jobApplyForm;
    const file = form.elements.resume.files?.[0];
    if (!window.ImpactaValidateForm(form)) return;
    if (file && (file.size > 5 * 1024 * 1024 || (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf'))) {
      status.textContent = 'Escolhe um CV PDF com até 5 MB.';
      notify('warning', status.textContent);
      return;
    }
    submit.disabled = true;
    try {
      let resumeMediaId = null;
      if (file) {
        status.textContent = 'A enviar e validar o CV de forma privada…';
        const media = await api().uploadMedia(file, 'ebook', 'private');
        resumeMediaId = media?.id || null;
        if (!resumeMediaId) throw new Error('Não foi possível receber o CV enviado.');
        await waitForResume(resumeMediaId);
      }
      status.textContent = 'A enviar a candidatura…';
      await api().request(`/jobs/${encodeURIComponent(jobId)}/applications`, {
        method: 'POST', body: {
          coverLetter: form.elements.coverLetter.value,
          resumeMediaId,
          shareProfile: form.elements.shareProfile.checked
        }
      });
      closeModal(container);
      notify('success', 'Candidatura enviada. Podes acompanhar o estado na tua área de vagas.');
      await load(container);
    } catch (error) {
      status.textContent = error?.message || 'Não foi possível enviar a candidatura.';
      notify('error', status.textContent);
      submit.disabled = false;
    }
  }

  async function submitCreate(event, container) {
    event.preventDefault();
    const form = event.target;
    const status = form.querySelector('[data-job-form-status]');
    const submit = form.querySelector('[type="submit"]');
    const invalid = [...form.elements].find((field) => field.willValidate && !field.checkValidity());
    if (invalid) {
      const fieldName = invalid.closest('label')?.querySelector('span')?.textContent?.trim() || invalid.name || 'um campo obrigatório';
      status.textContent = `Verifica “${fieldName}” antes de publicar.`;
      invalid.focus();
      notify('warning', status.textContent);
      return;
    }
    const values = Object.fromEntries(new FormData(form).entries());
    values.employerVerified = form.elements.employerVerified.checked;
    if (values.applicationMethod === 'external' && !String(values.applyEmail || '').trim()) {
      values.applyEmail = String(values.description || '').match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0] || '';
    }
    const platformRecruiter = isImpactaaoRecruiter(values.employerName);
    if (values.applicationMethod === 'internal' && !platformRecruiter) {
      status.textContent = 'A candidatura pela Impactaao só pode ser usada para vagas da própria Impactaao.';
      notify('warning', status.textContent);
      return;
    }
    if (values.applicationMethod === 'external' && !String(values.applyUrl || '').trim() && !String(values.applyEmail || '').trim()) {
      status.textContent = 'Indica o link do site ou o email para onde devem ser enviadas as candidaturas.';
      notify('warning', status.textContent);
      form.elements.namedItem('applyUrl')?.focus();
      return;
    }
    submit.disabled = true;
    submit.textContent = 'A publicar…';
    status.textContent = 'A validar e publicar a vaga…';
    try {
      await api().request('/jobs', { method: 'POST', body: values });
      closeModal(container);
      notify('success', 'A vaga foi publicada.');
      await load(container);
    } catch (error) {
      status.textContent = error?.message || 'Não foi possível publicar esta vaga.';
      notify('error', status.textContent);
      submit.disabled = false;
      submit.textContent = 'Publicar vaga';
    }
  }

  function switchTab(container, tab) {
    state.tab = tab;
    state.adminApplications = [];
    container.querySelectorAll('[data-jobs-tab]').forEach((button) => {
      const active = button.dataset.jobsTab === tab;
      button.setAttribute('aria-current', active ? 'page' : 'false');
    });
    container.querySelector('[data-jobs-filters]').hidden = tab !== 'all';
    void load(container);
  }

  async function handleClick(event, container) {
    if (event.target instanceof Element && event.target.matches('[data-job-modal-backdrop]')) {
      closeModal(container);
      return;
    }
    const target = event.target.closest('button, a');
    if (!target) return;
    if (target.matches('[data-jobs-tab]')) return switchTab(container, target.dataset.jobsTab);
    if (target.matches('[data-jobs-search]')) {
      container.querySelectorAll('[data-job-filter]').forEach((input) => { state.filters[input.dataset.jobFilter] = input.value.trim(); });
      return void load(container);
    }
    if (target.matches('[data-jobs-retry]')) return void load(container);
    if (target.matches('[data-job-modal-close]')) return closeModal(container);
    if (target.matches('[data-job-open]')) return void openDetails(container, target.dataset.jobOpen);
    if (target.matches('[data-job-save]')) {
      const jobId = target.dataset.jobSave;
      target.disabled = true;
      try {
        if (target.getAttribute('aria-pressed') === 'true') await api().request(`/jobs/${encodeURIComponent(jobId)}/save`, { method: 'DELETE' });
        else await api().request(`/jobs/${encodeURIComponent(jobId)}/save`, { method: 'POST' });
        await load(container);
      } catch (error) { notify('error', error.message); target.disabled = false; }
      return;
    }
    if (target.matches('[data-job-apply-open]')) {
      const jobId = target.dataset.jobApplyOpen;
      const job = [...state.jobs, ...(state.mine.saved || []), ...(state.mine.applications || []), ...state.adminJobs]
        .find((item) => item.id === jobId) || state.selectedJob;
      if (!job || job.id !== jobId) return notify('error', 'Não foi possível abrir esta candidatura. Actualiza a lista e tenta novamente.');
      if (!usesImpactaaoApplication(job)) return notify('warning', 'Esta candidatura deve ser feita directamente com a entidade recrutadora.');
      if (job.applicationStatus) return notify('info', 'Já tens uma candidatura registada para esta vaga.');
      state.selectedJob = job;
      return applyModal(container, job);
    }
    if (target.matches('[data-job-report-open]')) return reportModal(container, target.dataset.jobReportOpen);
    if (target.matches('[data-job-withdraw]')) {
      const confirmed = await window.ImpactaDialogs?.confirm(
        'Retirar candidatura?',
        'Queres retirar esta candidatura? Esta acção não pode ser desfeita.',
        { confirmLabel: 'Retirar candidatura', danger: true }
      );
      if (!confirmed) return;
      try {
        await api().request(`/jobs/applications/${encodeURIComponent(target.dataset.jobWithdraw)}/withdraw`, { method: 'POST' });
        notify('success', 'A candidatura foi retirada.');
        await load(container);
      } catch (error) { notify('error', error.message); }
      return;
    }
    if (target.matches('[data-jobs-admin-page]')) {
      const list = target.dataset.jobsAdminPage;
      if (['jobs', 'applications', 'reports'].includes(list)) {
        state.adminPages[list] = Math.max(1, Number(target.dataset.page) || 1);
        await load(container);
      }
      return;
    }
    if (target.matches('[data-jobs-create]')) return adminForm(container);
    if (target.matches('[data-admin-applications]')) {
      const jobId = target.dataset.adminApplications;
      state.adminJobFilter = jobId;
      state.adminPages.applications = 1;
      await load(container);
      return;
    }
    if (target.matches('[data-job-admin-status]')) {
      const status = target.dataset.status;
      try {
        await api().request(`/jobs/${encodeURIComponent(target.dataset.jobAdminStatus)}`, { method: 'PATCH', body: { status } });
        notify('success', status === 'paused' ? 'A vaga foi pausada.' : 'A vaga foi encerrada.');
        await load(container);
      } catch (error) { notify('error', error.message); }
      return;
    }
    if (target.matches('[data-job-report-review]')) {
      try {
        await api().request(`/jobs/reports/${encodeURIComponent(target.dataset.jobReportReview)}`, { method: 'PATCH', body: { status: target.dataset.status } });
        notify('success', 'A denúncia foi actualizada.');
        await load(container);
      } catch (error) { notify('error', error.message); }
    }
  }

  async function handleSubmit(event, container) {
    if (event.target.matches('[data-job-apply-form]')) return void submitApply(event, container);
    if (event.target.matches('[data-job-report-form]')) {
      event.preventDefault();
      const form = event.target;
      const status = form.querySelector('[data-job-form-status]');
      const submit = form.querySelector('[type="submit"]');
      if (!window.ImpactaValidateForm(form)) return;
      submit.disabled = true;
      try {
        await api().request(`/jobs/${encodeURIComponent(form.dataset.jobReportForm)}/report`, {
          method: 'POST', body: Object.fromEntries(new FormData(form).entries())
        });
        closeModal(container);
        notify('success', 'Obrigado. A denúncia foi enviada para análise.');
      } catch (error) { status.textContent = error?.message || 'Não foi possível enviar a denúncia.'; notify('error', status.textContent); submit.disabled = false; }
      return;
    }
    if (event.target.matches('[data-job-create-form]')) return void submitCreate(event, container);
  }

  async function handleChange(event, container) {
    if (event.target.matches('[data-job-admin-application-status]')) {
      try {
        await api().request(`/jobs/applications/${encodeURIComponent(event.target.dataset.adminApplicationStatus)}`, {
          method: 'PATCH', body: { status: event.target.value }
        });
        notify('success', 'O estado da candidatura foi actualizado.');
        await load(container);
      } catch (error) { notify('error', error.message); }
      return;
    }
    if (event.target.matches('[name="applicationMethod"], [name="employerName"]')) {
      updateJobRecruitmentFields(event.target.form);
    }
  }

  function bindHandlers(container) {
    if (container.dataset.jobsHandlersBound === 'true') return;
    container.dataset.jobsHandlersBound = 'true';
    container.addEventListener('click', (event) => { void handleClick(event, container); });
    container.addEventListener('submit', (event) => { void handleSubmit(event, container); });
    container.addEventListener('change', (event) => { void handleChange(event, container); });
    container.addEventListener('input', (event) => {
      if (event.target.matches('[name="employerName"]')) updateJobRecruitmentFields(event.target.form);
      if (!event.target.matches('[data-job-filter="q"], [data-job-filter="province"]')) return;
      window.clearTimeout(state.searchTimer);
      state.searchTimer = window.setTimeout(() => {
        container.querySelectorAll('[data-job-filter]').forEach((input) => { state.filters[input.dataset.jobFilter] = input.value.trim(); });
        if (state.tab === 'all') void load(container);
      }, 400);
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && state.modal) closeModal(container);
    });
  }

  window.JobsModule = {
    render,
    renderAdminPage() {
      return `<section class="jobs-page jobs-page--admin">
        <div class="jobs-workspace"><div class="jobs-results" data-jobs-results aria-live="polite" aria-busy="true"></div></div>
        <div class="jobs-modal-host" data-jobs-modal-host></div>
      </section>`;
    },
    async afterAdminRender(container) {
      if (!admin()) throw new Error('Apenas administradores podem gerir vagas.');
      state.tab = 'admin';
      state.adminApplications = [];
      state.adminJobFilter = '';
      state.adminPages = { jobs: 1, applications: 1, reports: 1 };
      state.adminPagination = {};
      state.modal = '';
      bindHandlers(container);
      await load(container);
    },
    getAdminExportData() {
      return [
        ...state.adminJobs.map((row) => ({ recordType: 'job', ...row })),
        ...state.adminApplications.map((row) => ({ recordType: 'application', ...row })),
        ...state.adminReports.map((row) => ({ recordType: 'report', ...row }))
      ];
    },
    afterRender(container) {
      bindHandlers(container);
      void load(container);
    },
    onActivate(container) { void load(container); }
  };
})();
