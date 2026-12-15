/* Painel administrativo Impactaao: gestão protegida, métricas reais e auditoria. */
(function () {
  'use strict';

  const escapeHTML = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
  const t = (key) => window.I18n?.t(`admin.${key}`) || key;
  const accountTypeLabel = (value) => {
    const key = `role_${value || ''}`;
    const translated = value ? t(key) : '';
    return translated === key ? String(value) : translated;
  };
  const verifiedBadge = (verified) => verified ? `<span class="profile-verified-badge" role="img" aria-label="Conta verificada">${ICONS.verified}</span>` : '';
  const userAvatar = (mediaId, name) => {
    const safeName = String(name || '').trim();
    const initials = safeName.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || '?';
    const url = mediaId ? window.ImpactaApi?.mediaUrl(`/api/media/${encodeURIComponent(mediaId)}`) : null;
    return `<span class="admin-user-avatar">${url ? `<img src="${escapeHTML(url)}" alt="" loading="lazy" />` : escapeHTML(initials)}</span>`;
  };
  const userIdentity = (mediaId, name, badge = '', suffix = '') => `<span class="admin-user-identity">${userAvatar(mediaId, name)}<span class="admin-user-identity__name">${escapeHTML(name || t('removedAccount'))}${badge}${suffix ? ` <span class="admin-record__handle">${escapeHTML(suffix)}</span>` : ''}</span></span>`;
  const hasAdminAccess = () => {
    const user = window.IMPACTA_DATA?.currentUser;
    return user?.isAdmin === true || user?.roles?.includes('admin') === true;
  };
  const locale = () => window.I18n?.currentLang || 'pt-AO';
  const number = (value) => Number(value || 0).toLocaleString(locale());
  const date = (value, withTime = false) => value
    ? new Intl.DateTimeFormat(locale(), withTime ? { dateStyle: 'medium', timeStyle: 'short' } : { dateStyle: 'medium' }).format(new Date(value))
    : '—';
  const stateLabel = (value) => {
    const key = `status_${value}`;
    const translated = t(key);
    return translated === key ? String(value || '').replaceAll('_', ' ') : translated;
  };
  const emptyLoading = () => renderEmptyState(t('loadingAdmin'), t('loadingAdminText'));
  const tabs = ['overview', 'jobs', 'users', 'verifications', 'posts', 'comments', 'reports', 'communities', 'institutions', 'announcements', 'information', 'game-questions', 'suggestions', 'testimonials', 'audit'];
  const listTabs = tabs.filter((tab) => tab !== 'overview');
  const informationLabels = Object.freeze({
    privacy: 'Privacidade', terms: 'Termos de utilização', cookies: 'Cookies e armazenamento',
    help: 'Ajuda e perguntas frequentes', manuals: 'Manuais e documentação',
    technical: 'Informações técnicas', support: 'Suporte técnico', developer: 'Sobre a Impactaao'
  });

  window.ImpactaAdminModule = {
    activeTab: 'overview',
    periodDays: 30,
    currentData: null,
    pageByTab: Object.create(null),
    editingGameQuestionId: '',
    gameQuestionFormOpen: false,

    render() {
      if (!hasAdminAccess()) {
        return `<section class="page-content admin-page"><h1>${escapeHTML(t('title'))}</h1><p>${escapeHTML(t('accessDenied'))}</p><button class="btn btn--outline" data-nav="profile">${escapeHTML(t('backToProfile'))}</button></section>`;
      }
      return `<section class="page-content admin-page">
        <header class="admin-page__header">
          <div><p class="admin-page__eyebrow">IMPACTAAO · CONTROLO DA PLATAFORMA</p><h1>${escapeHTML(t('title'))}</h1><p>${escapeHTML(t('subtitle'))}</p></div>
          <div class="admin-page__actions">
            <button class="admin-button admin-button--quiet" type="button" data-admin-export>${escapeHTML(t('exportCsv'))}</button>
            <button class="admin-button admin-button--primary" type="button" data-admin-refresh>${escapeHTML(t('refresh'))}</button>
          </div>
        </header>
        <nav class="admin-tabs" aria-label="${escapeHTML(t('navigation'))}" role="tablist">
          ${tabs.map((tab) => `<button type="button" role="tab" aria-selected="${this.activeTab === tab}" data-admin-tab="${tab}" class="${this.activeTab === tab ? 'active' : ''}">${escapeHTML(t(`tab_${tab.replaceAll('-', '_')}`))}</button>`).join('')}
        </nav>
        <div class="admin-content" id="admin-content" aria-live="polite">${emptyLoading()}</div>
      </section>`;
    },

    async afterRender(container, initialOverview = null) {
      if (!hasAdminAccess()) return;
      if (!container.dataset.adminHandlersBound) {
        container.dataset.adminHandlersBound = 'true';
        container.addEventListener('click', async (event) => {
          const tabButton = event.target.closest('[data-admin-tab]');
          if (tabButton) {
            this.activeTab = tabButton.dataset.adminTab;
            container.querySelectorAll('[data-admin-tab][role="tab"]').forEach((tab) => {
              const selected = tab.dataset.adminTab === this.activeTab;
              tab.classList.toggle('active', selected);
              tab.setAttribute('aria-selected', String(selected));
            });
            await this.loadTab(container, this.activeTab);
            return;
          }
          if (event.target.closest('[data-admin-refresh]')) {
            await this.loadTab(container, this.activeTab);
            return;
          }
          if (event.target.closest('[data-admin-export]')) {
            this.exportCurrentData();
            return;
          }
          const suggestionSave = event.target.closest('[data-admin-suggestion-save]');
          if (suggestionSave) {
            await this.saveSuggestionReview(container, suggestionSave);
            return;
          }
          const testimonialSave = event.target.closest('[data-admin-testimonial-save]');
          if (testimonialSave) {
            await this.saveTestimonialReview(container, testimonialSave);
            return;
          }
          const pageButton = event.target.closest('[data-admin-page]');
          if (pageButton && !pageButton.disabled) {
            this.pageByTab[this.activeTab] = Number(pageButton.dataset.adminPage) || 1;
            await this.loadTab(container, this.activeTab);
            return;
          }
          if (event.target.closest('[data-admin-add-institution]')) {
            const form = container.querySelector('[data-institution-form]');
            if (form) {
              form.hidden = false;
              container.querySelector('[data-admin-add-institution]')?.setAttribute('aria-expanded', 'true');
              form.querySelector('[name="name"]')?.focus();
            }
            return;
          }
          if (event.target.closest('[data-institution-cancel]')) {
            const form = container.querySelector('[data-institution-form]');
            form?.reset();
            if (form) form.hidden = true;
            container.querySelector('[data-admin-add-institution]')?.setAttribute('aria-expanded', 'false');
            return;
          }
          const announcementEdit = event.target.closest('[data-announcement-edit]');
          if (announcementEdit) {
            this.editAnnouncement(container, announcementEdit.dataset.announcementEdit);
            return;
          }
          if (event.target.closest('[data-announcement-reset]')) {
            this.resetAnnouncementForm(container);
            return;
          }
          if (event.target.closest('[data-announcement-image-remove]')) {
            this.clearAnnouncementImage(container);
            return;
          }
          if (event.target.closest('[data-game-question-new]')) {
            this.openGameQuestionForm(container);
            return;
          }
          if (event.target.closest('[data-game-question-cancel]')) {
            this.gameQuestionFormOpen = false;
            this.editingGameQuestionId = '';
            this.renderGameQuestionsInto(container);
            return;
          }
          const questionEdit = event.target.closest('[data-game-question-edit]');
          if (questionEdit) {
            this.openGameQuestionForm(container, questionEdit.dataset.gameQuestionEdit);
            return;
          }
          const questionToggle = event.target.closest('[data-game-question-toggle]');
          if (questionToggle) {
            await this.toggleGameQuestion(container, questionToggle);
            return;
          }
          if (event.target.closest('[data-information-faq-add]')) {
            const list = container.querySelector('[data-information-faq-list]');
            if (list) {
              list.insertAdjacentHTML('beforeend', this.renderInformationFaqRow());
              list.closest('[data-information-form]').dataset.dirty = 'true';
              list.lastElementChild?.querySelector('[name="question"]')?.focus();
            }
            return;
          }
          if (event.target.closest('[data-information-faq-remove]')) {
            const row = event.target.closest('[data-information-faq-row]');
            if (row) {
              row.closest('[data-information-form]').dataset.dirty = 'true';
              row.remove();
            }
            return;
          }
          const announcementStatus = event.target.closest('[data-announcement-status]');
          if (announcementStatus) {
            await this.changeAnnouncementStatus(container, announcementStatus);
            return;
          }
          const action = event.target.closest('[data-admin-action]');
          if (action) await this.runAction(container, action);
        });
        container.addEventListener('submit', async (event) => {
          if (event.target.matches('[data-announcement-form]')) {
            event.preventDefault();
            await this.saveAnnouncementForm(container, event.target);
          } else if (event.target.matches('[data-institution-form]')) {
            event.preventDefault();
            await this.saveInstitutionForm(container, event.target);
          } else if (event.target.matches('[data-information-form]')) {
            event.preventDefault();
            await this.saveInformationPage(container, event.target);
          } else if (event.target.matches('[data-game-question-form]')) {
            event.preventDefault();
            await this.saveGameQuestion(container, event.target);
          }
        });
        container.addEventListener('input', (event) => {
          if (event.target.matches('[data-admin-search]')) this.applyFilters(container);
          if (event.target.closest('[data-information-form]')) {
            event.target.form.dataset.dirty = 'true';
          }
          if (event.target.matches('[data-announcement-image-url]')) {
            const form = container.querySelector('[data-announcement-form]');
            if (form?.elements.imageFile?.files?.length) form.elements.imageFile.value = '';
            this.previewAnnouncementImageUrl(container, event.target.value);
          }
        });
        container.addEventListener('change', async (event) => {
          if (event.target.matches('[data-admin-filter]')) this.applyFilters(container);
          if (event.target.matches('[data-information-select]')) {
            const form = event.target.closest('[data-information-form]');
            if (form?.dataset.dirty === 'true') {
              const discard = await window.ImpactaDialogs?.confirm(
                'Descartar alterações?',
                'As alterações ainda não foram guardadas. Queres descartá-las?',
                { confirmLabel: 'Descartar', danger: true }
              );
              if (!discard) {
                event.target.value = this.informationSlug;
                return;
              }
            }
            this.informationSlug = event.target.value;
            this.fillInformationEditor(container);
          }
          if (event.target.matches('[data-announcement-image-file]')) {
            this.previewAnnouncementImage(container, event.target.files?.[0]);
          }
          if (event.target.matches('[data-admin-period]')) {
            this.periodDays = Number(event.target.value) || 30;
            await this.loadTab(container, 'overview');
          }
        });
      }
      if (this.activeTab === 'overview' && initialOverview) {
        this.currentData = initialOverview;
        const target = container.querySelector('#admin-content');
        if (target) target.innerHTML = this.renderData('overview', initialOverview);
      } else {
        await this.loadTab(container, this.activeTab);
      }
    },

    async loadTab(container, tab) {
      const target = container.querySelector('#admin-content');
      if (!target) return;
      target.innerHTML = emptyLoading();
      try {
        if (tab === 'jobs') {
          const jobs = window.JobsModule;
          if (!jobs?.renderAdminPage || !jobs?.afterAdminRender) {
            throw new Error('O módulo de gestão de vagas não foi carregado. Actualiza a página e tenta novamente.');
          }
          if (!target.isConnected) return;
          target.innerHTML = jobs.renderAdminPage();
          await jobs.afterAdminRender(target);
          return;
        }
        const pageParams = { page: this.pageByTab[tab] || 1, pageSize: 50 };
        const data = tab === 'game-questions'
          ? await window.ImpactaApi.adminGameQuestions()
          : tab === 'suggestions'
            ? await window.ImpactaApi.getAdminSuggestions(pageParams)
          : tab === 'testimonials'
            ? await window.ImpactaApi.getAdminTestimonials(pageParams)
          : await window.ImpactaApi.adminData(tab, tab === 'overview' ? { days: this.periodDays } : pageParams);
        if (!target.isConnected) return;
        this.currentData = data;
        target.innerHTML = this.renderData(tab, data);
      } catch (error) {
        target.innerHTML = renderEmptyState(t('loadFailed'), error.message || t('loadFailedText'));
      }
    },

    renderData(tab, data) {
      if (tab === 'overview') return this.renderOverview(data);
      if (tab === 'announcements') return `${this.renderAnnouncements(data)}${this.renderPagination(data.pagination)}`;
      if (tab === 'information') return this.renderInformationEditor(data);
      if (tab === 'game-questions') return this.renderGameQuestions(data);
      if (tab === 'suggestions') return this.renderSuggestions(data);
      if (tab === 'testimonials') return this.renderTestimonials(data);
      const rows = data[tab] || [];
      return `<div class="admin-list-toolbar">
          <label class="admin-search"><span>${escapeHTML(t('searchLabel'))}</span><input type="search" data-admin-search placeholder="${escapeHTML(t('searchPlaceholder'))}" autocomplete="off"></label>
          <label class="admin-filter"><span>${escapeHTML(t('filterLabel'))}</span><select data-admin-filter>${this.filterOptions(tab)}</select></label>
          <div class="admin-list-toolbar__aside"><span class="admin-result-count" data-admin-result-count>${number(data.pagination?.total ?? rows.length)} ${escapeHTML(t('records'))}</span>${tab === 'institutions' ? '<button type="button" class="admin-button admin-button--primary" data-admin-add-institution aria-expanded="false">+ Adicionar instituição</button>' : ''}</div>
        </div>
        ${tab === 'institutions' ? this.renderInstitutionForm() : ''}
        <div class="admin-record-list" data-admin-record-list>${rows.length ? rows.map((row) => this.renderRecord(tab, row)).join('') : renderEmptyState(t('adminEmpty'), t('adminEmptyText'))}</div>
        ${this.renderPagination(data.pagination)}`;
    },

    renderPagination(pagination) {
      if (!pagination || Number(pagination.totalPages) <= 1) return '';
      const page = Math.max(1, Number(pagination.page) || 1);
      const totalPages = Math.max(1, Number(pagination.totalPages) || 1);
      return `<nav class="admin-pagination" aria-label="Paginação de registos"><span>Página ${number(page)} de ${number(totalPages)} · ${number(pagination.total)} registos</span><div><button type="button" class="admin-button admin-button--quiet" data-admin-page="${page - 1}" ${page <= 1 ? 'disabled' : ''}>Anterior</button><button type="button" class="admin-button admin-button--quiet" data-admin-page="${page + 1}" ${pagination.hasNext ? '' : 'disabled'}>Seguinte</button></div></nav>`;
    },

    renderSuggestions(data) {
      const suggestions = Array.isArray(data.suggestions) ? data.suggestions : [];
      const labels = { feature: 'Nova funcionalidade', improvement: 'Melhoria', bug: 'Problema ou erro', education: 'Educação e jogos', other: 'Outro assunto' };
      const statuses = { new: 'Recebida', in_review: 'Em análise', accepted: 'Aceite', rejected: 'Não aceite', implemented: 'Implementada' };
      if (!suggestions.length) return renderEmptyState('Sem sugestões por analisar', 'As ideias enviadas pelos utilizadores vão aparecer aqui.');
      return `<div class="admin-list-toolbar"><span class="admin-result-count">${number(data.pagination?.total ?? suggestions.length)} sugestões</span><label class="admin-search"><span>${escapeHTML(t('searchLabel'))}</span><input type="search" data-admin-search placeholder="Título, pessoa ou descrição" autocomplete="off"></label></div>
        <div class="admin-record-list" data-admin-record-list>${suggestions.map((item) => {
          const search = [item.title, item.description, item.authorName, item.authorHandle, labels[item.category], item.status].join(' ');
          return `<article class="admin-panel admin-record admin-suggestion-record" data-admin-record data-status="${escapeHTML(item.status)}" data-search="${escapeHTML(search)}">
            <div class="admin-record__main"><div class="admin-record__top"><h3>${escapeHTML(item.title)}</h3><span class="admin-status admin-status--${escapeHTML(item.status)}">${escapeHTML(statuses[item.status] || item.status)}</span></div>
              <p>${escapeHTML(labels[item.category] || item.category)} · ${userIdentity(item.authorAvatarMediaId, item.authorName, verifiedBadge(item.authorVerified), `@${item.authorHandle || ''}`)}</p>
              <p class="admin-suggestion-record__description">${escapeHTML(item.description)}</p><small>${escapeHTML(date(item.createdAt, true))}</small>
              <label class="admin-information-field" style="margin-top:12px;">Resposta para o utilizador<textarea data-admin-suggestion-note maxlength="2000" rows="3" placeholder="Escreve uma resposta visível ao autor">${escapeHTML(item.adminNote || '')}</textarea></label>
              <div class="admin-record__actions"><label>Estado<select data-admin-suggestion-status>${Object.entries(statuses).filter(([key]) => key !== 'new').map(([key, label]) => `<option value="${key}" ${item.status === key ? 'selected' : ''}>${label}</option>`).join('')}</select></label><button type="button" class="admin-action" data-admin-suggestion-save="${escapeHTML(item.id)}">Guardar análise</button></div>
            </div></article>`;
        }).join('')}</div>${this.renderPagination(data.pagination)}`;
    },

    async saveSuggestionReview(container, button) {
      const record = button.closest('.admin-suggestion-record');
      if (!record) return;
      button.disabled = true;
      try {
        const status = record.querySelector('[data-admin-suggestion-status]')?.value;
        const adminNote = record.querySelector('[data-admin-suggestion-note]')?.value || '';
        await window.ImpactaApi.reviewAdminSuggestion(button.dataset.adminSuggestionSave, status, adminNote);
        window.Toast?.success('Análise da sugestão guardada e registada na auditoria.');
        await this.loadTab(container, 'suggestions');
      } catch (error) {
        window.Toast?.error(error.message || 'Não foi possível guardar a análise.');
        button.disabled = false;
      }
    },

    renderTestimonials(data) {
      const testimonials = Array.isArray(data.testimonials) ? data.testimonials : [];
      if (!testimonials.length) return renderEmptyState(t('noTestimonials'), t('noTestimonialsText'));
      const statuses = {
        pending: t('testimonialStatus_pending'),
        approved: t('testimonialStatus_approved'),
        rejected: t('testimonialStatus_rejected')
      };
      return `<div class="admin-list-toolbar">
          <span class="admin-result-count">${number(data.pagination?.total ?? testimonials.length)} ${escapeHTML(t('tab_testimonials').toLocaleLowerCase(locale()))}</span>
          <label class="admin-search"><span>${escapeHTML(t('searchLabel'))}</span><input type="search" data-admin-search placeholder="${escapeHTML(t('testimonialSearchPlaceholder'))}" autocomplete="off"></label>
        </div>
        <div class="admin-record-list" data-admin-record-list>${testimonials.map((item) => {
          const search = [item.authorName, item.authorHandle, item.body, item.headline, item.status].join(' ');
          return `<article class="admin-panel admin-record admin-testimonial-record" data-admin-record data-status="${escapeHTML(item.status)}" data-search="${escapeHTML(search)}">
            <div class="admin-record__main">
              <div class="admin-record__top"><h3>${userIdentity(item.authorAvatarMediaId, item.authorName, verifiedBadge(item.authorVerified), `@${item.authorHandle || ''}`)}</h3><span class="admin-status admin-status--${escapeHTML(item.status)}">${escapeHTML(statuses[item.status] || item.status)}</span></div>
              ${item.headline ? `<p class="admin-testimonial-record__headline">${escapeHTML(item.headline)}</p>` : ''}
              <blockquote class="admin-testimonial-record__body">${escapeHTML(item.body)}</blockquote>
              <small>${escapeHTML(t('testimonialFrom'))} ${escapeHTML(date(item.createdAt, true))}</small>
              <label class="admin-information-field" style="margin-top:12px;">${escapeHTML(t('testimonialAdminNote'))}<textarea data-admin-testimonial-note maxlength="1000" rows="3" placeholder="${escapeHTML(t('testimonialAdminNotePlaceholder'))}">${escapeHTML(item.adminNote || '')}</textarea></label>
              <div class="admin-record__actions"><label>${escapeHTML(t('filterLabel'))}<select data-admin-testimonial-status required><option value="">${escapeHTML(t('testimonialChooseAction'))}</option><option value="approved">${escapeHTML(t('testimonialStatus_approved'))}</option><option value="rejected">${escapeHTML(t('testimonialStatus_rejected'))}</option></select></label><button type="button" class="admin-action" data-admin-testimonial-save="${escapeHTML(item.id)}">${escapeHTML(t('testimonialSaveReview'))}</button></div>
            </div></article>`;
        }).join('')}</div>${this.renderPagination(data.pagination)}`;
    },

    async saveTestimonialReview(container, button) {
      const record = button.closest('.admin-testimonial-record');
      if (!record) return;
      const status = record.querySelector('[data-admin-testimonial-status]')?.value;
      if (!['approved', 'rejected'].includes(status)) {
        window.Toast?.error(t('testimonialChooseAction'));
        return;
      }
      button.disabled = true;
      try {
        const adminNote = record.querySelector('[data-admin-testimonial-note]')?.value || '';
        await window.ImpactaApi.reviewAdminTestimonial(button.dataset.adminTestimonialSave, status, adminNote);
        window.Toast?.success(t('testimonialReviewSaved'));
        await this.loadTab(container, 'testimonials');
      } catch (error) {
        window.Toast?.error(error.message || t('testimonialReviewFailed'));
        if (button.isConnected) button.disabled = false;
      }
    },

    renderInformationFaqRow(item = {}) {
      return `<div class="admin-information-faq-row" data-information-faq-row>
        <label>Pergunta<input name="question" maxlength="300" required value="${escapeHTML(item.question || '')}" placeholder="Escreve a pergunta" /></label>
        <label>Resposta<textarea name="answer" rows="2" maxlength="3000" required placeholder="Escreve uma resposta clara">${escapeHTML(item.answer || '')}</textarea></label>
        <button class="admin-button admin-button--quiet" type="button" data-information-faq-remove aria-label="Remover pergunta">Remover</button>
      </div>`;
    },

    renderInformationEditor(data) {
      const pages = Array.isArray(data.pages) ? data.pages : [];
      if (!pages.length) return renderEmptyState('Nenhuma secção disponível', 'A migração das páginas institucionais ainda não foi aplicada.');
      const selected = pages.find((page) => page.slug === this.informationSlug)
        || pages.find((page) => page.slug === 'privacy')
        || pages[0];
      this.informationSlug = selected.slug;
      return `<section class="admin-information">
        <form class="admin-panel admin-information-form" data-information-form data-dirty="false">
          <div class="admin-panel__heading"><div><h3>Conteúdos institucionais</h3><p>Edita os termos, políticas, informação sobre a Impactaao, manuais e perguntas frequentes. As alterações ficam registadas na auditoria.</p></div></div>
          <label class="admin-information-field">Secção<select name="slug" data-information-select>${pages.map((page) => `<option value="${escapeHTML(page.slug)}" ${page.slug === selected.slug ? 'selected' : ''}>${escapeHTML(informationLabels[page.slug] || page.title)}</option>`).join('')}</select></label>
          <label class="admin-information-field">Título<input name="title" maxlength="160" required value="${escapeHTML(selected.title)}" /></label>
          <label class="admin-information-field">Resumo<input name="summary" maxlength="500" value="${escapeHTML(selected.summary || '')}" /></label>
          <label class="admin-information-field admin-information-field--wide">Conteúdo<textarea name="body" rows="14" maxlength="40000" placeholder="Escreve texto simples. Separa parágrafos com uma linha vazia; começa títulos de secção com ##.">${escapeHTML(selected.body || '')}</textarea><small>O conteúdo é apresentado como texto: HTML e scripts não são executados.</small></label>
          <section class="admin-information-faq" data-information-faq-fields ${selected.slug === 'help' ? '' : 'hidden'}>
            <div class="admin-panel__heading"><div><h4>Perguntas frequentes</h4><p>Adiciona perguntas e respostas curtas que ajudam quem visita a página.</p></div><button class="admin-button admin-button--quiet" type="button" data-information-faq-add>+ Adicionar pergunta</button></div>
            <div class="admin-information-faq-list" data-information-faq-list>${(selected.faqItems || []).map((item) => this.renderInformationFaqRow(item)).join('')}</div>
          </section>
          <label class="admin-information-publish"><input name="isPublished" type="checkbox" ${selected.isPublished ? 'checked' : ''} /> Publicar esta secção</label>
          <p class="admin-information-version">Versão ${number(selected.version)} · actualizada ${escapeHTML(date(selected.updatedAt, true))}</p>
          <div class="admin-information-actions"><button class="admin-button admin-button--primary" type="submit">Guardar alterações</button></div>
        </form>
      </section>`;
    },

    renderGameQuestions(data) {
      const questions = Array.isArray(data.questions) ? data.questions : [];
      const activeCount = questions.filter((item) => item.isActive).length;
      const editing = questions.find((item) => item.id === this.editingGameQuestionId) || null;
      const formOpen = this.gameQuestionFormOpen;
      return `<section class="admin-game-questions">
        <div class="admin-panel admin-game-question-manager">
          <div class="admin-panel__heading">
            <div><h3>Banco de perguntas</h3><p>Cria e actualiza as perguntas do quiz sem editar o código. Cada pergunta tem quatro opções, uma resposta certa e uma explicação.</p></div>
            <button class="admin-button admin-button--primary" type="button" data-game-question-new>+ Nova pergunta</button>
          </div>
          <div class="admin-game-question-summary"><strong>${number(questions.length)} perguntas</strong><span>${number(activeCount)} activas</span><small>Mantém pelo menos cinco activas para o quiz diário. As alterações aplicam-se a novas tentativas; desafios já iniciados mantêm as perguntas originais.</small></div>
          <form class="admin-game-question-form" data-game-question-form ${formOpen ? '' : 'hidden'}>
            <div class="admin-game-question-fields">
              <label class="admin-information-field">Área ou tema<input name="topic" maxlength="80" required value="${escapeHTML(editing?.topic || '')}" placeholder="Ex.: Engenharia Informática" /></label>
              <label class="admin-information-field admin-information-field--wide">Enunciado<textarea name="prompt" rows="3" maxlength="500" required placeholder="Escreve a pergunta">${escapeHTML(editing?.prompt || '')}</textarea></label>
              ${[0, 1, 2, 3].map((index) => `<label class="admin-information-field">Opção ${String.fromCharCode(65 + index)}<input name="option${index}" maxlength="180" required value="${escapeHTML(editing?.options?.[index] || '')}" placeholder="Resposta possível" /></label>`).join('')}
              <label class="admin-information-field">Resposta certa<select name="correctIndex" required>${[0, 1, 2, 3].map((index) => `<option value="${index}" ${Number(editing?.correctIndex ?? 0) === index ? 'selected' : ''}>Opção ${String.fromCharCode(65 + index)}</option>`).join('')}</select></label>
              <label class="admin-information-field admin-information-field--wide">Explicação<textarea name="explanation" rows="3" maxlength="1200" required placeholder="Explica brevemente por que esta resposta está certa">${escapeHTML(editing?.explanation || '')}</textarea></label>
            </div>
            <label class="admin-information-publish"><input name="isActive" type="checkbox" ${editing?.isActive === false ? '' : 'checked'} /> Usar em novos quizzes</label>
            <div class="admin-game-question-actions"><button class="admin-button admin-button--quiet" type="button" data-game-question-cancel>Cancelar</button><button class="admin-button admin-button--primary" type="submit">${editing ? 'Guardar pergunta' : 'Adicionar pergunta'}</button></div>
          </form>
        </div>
        <div class="admin-list-toolbar">
          <label class="admin-search"><span>${escapeHTML(t('searchLabel'))}</span><input type="search" data-admin-search placeholder="Tema, pergunta ou opção" autocomplete="off"></label>
          <label class="admin-filter"><span>Estado</span><select data-admin-filter><option value="">Todas</option><option value="active">Activas</option><option value="inactive">Inactivas</option></select></label>
          <span class="admin-result-count" data-admin-result-count>${number(questions.length)} ${escapeHTML(t('records'))}</span>
        </div>
        <div class="admin-record-list" data-admin-record-list>
          ${questions.length ? questions.map((item) => {
            const status = item.isActive ? 'active' : 'inactive';
            const searchable = [item.topic, item.prompt, ...(item.options || []), item.explanation].join(' ');
            return `<article class="admin-panel admin-record admin-game-question" data-admin-record data-status="${status}" data-search="${escapeHTML(searchable)}">
              <div class="admin-record__main">
                <div class="admin-record__top"><h3>${escapeHTML(item.topic)}</h3><span class="admin-status admin-status--${status}">${item.isActive ? 'Activa' : 'Inactiva'}</span></div>
                <p class="admin-game-question__prompt">${escapeHTML(item.prompt)}</p>
                <ol class="admin-game-question__options">${(item.options || []).map((option, index) => `<li class="${index === Number(item.correctIndex) ? 'is-correct' : ''}"><span>${String.fromCharCode(65 + index)}</span>${escapeHTML(option)}${index === Number(item.correctIndex) ? '<b>Resposta certa</b>' : ''}</li>`).join('')}</ol>
                <small class="admin-game-question__explanation">${escapeHTML(item.explanation)}</small>
              </div>
              <div class="admin-record__actions"><button class="admin-action" type="button" data-game-question-edit="${escapeHTML(item.id)}">Editar</button><button class="admin-action${item.isActive ? ' admin-action--danger' : ''}" type="button" data-game-question-toggle="${escapeHTML(item.id)}" data-next-active="${item.isActive ? 'false' : 'true'}">${item.isActive ? 'Desactivar' : 'Activar'}</button></div>
            </article>`;
          }).join('') : renderEmptyState('Nenhuma pergunta encontrada', 'Adiciona a primeira pergunta ao banco do quiz.')}
        </div>
      </section>`;
    },

    renderGameQuestionsInto(container) {
      const target = container.querySelector('#admin-content');
      if (target && this.currentData) target.innerHTML = this.renderGameQuestions(this.currentData);
    },

    openGameQuestionForm(container, id = '') {
      this.editingGameQuestionId = id;
      this.gameQuestionFormOpen = true;
      this.renderGameQuestionsInto(container);
      const form = container.querySelector('[data-game-question-form]');
      if (form) {
        form.hidden = false;
        form.querySelector('[name="topic"]')?.focus();
        form.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    },

    async saveGameQuestion(container, form) {
      const question = {
        topic: form.elements.topic.value,
        prompt: form.elements.prompt.value,
        options: [0, 1, 2, 3].map((index) => form.elements[`option${index}`].value),
        correctIndex: Number(form.elements.correctIndex.value),
        explanation: form.elements.explanation.value,
        isActive: form.elements.isActive.checked
      };
      const submit = form.querySelector('[type="submit"]');
      if (submit) submit.disabled = true;
      try {
        await window.ImpactaApi.saveAdminGameQuestion(question, this.editingGameQuestionId);
        this.gameQuestionFormOpen = false;
        this.editingGameQuestionId = '';
        await this.loadTab(container, 'game-questions');
        this.notify(container, 'A pergunta foi guardada.', 'success');
      } catch (error) {
        this.notify(container, error.message || 'Não foi possível guardar a pergunta.', 'error');
        if (submit?.isConnected) submit.disabled = false;
      }
    },

    async toggleGameQuestion(container, button) {
      const question = (this.currentData?.questions || []).find((item) => item.id === button.dataset.gameQuestionToggle);
      if (!question) return;
      button.disabled = true;
      try {
        await window.ImpactaApi.saveAdminGameQuestion({
          topic: question.topic, prompt: question.prompt, options: question.options,
          correctIndex: question.correctIndex, explanation: question.explanation,
          isActive: button.dataset.nextActive === 'true'
        }, question.id);
        await this.loadTab(container, 'game-questions');
        this.notify(container, button.dataset.nextActive === 'true' ? 'A pergunta foi activada.' : 'A pergunta foi desactivada.', 'success');
      } catch (error) {
        this.notify(container, error.message || 'Não foi possível actualizar a pergunta.', 'error');
        if (button.isConnected) button.disabled = false;
      }
    },

    fillInformationEditor(container) {
      const page = (this.currentData?.pages || []).find((item) => item.slug === this.informationSlug);
      const form = container.querySelector('[data-information-form]');
      if (!page || !form) return;
      form.elements.title.value = page.title || '';
      form.elements.summary.value = page.summary || '';
      form.elements.body.value = page.body || '';
      form.elements.isPublished.checked = page.isPublished === true;
      form.dataset.dirty = 'false';
      const faqFields = form.querySelector('[data-information-faq-fields]');
      const faqList = form.querySelector('[data-information-faq-list]');
      faqFields.hidden = page.slug !== 'help';
      faqList.innerHTML = (page.faqItems || []).map((item) => this.renderInformationFaqRow(item)).join('');
      form.querySelector('.admin-information-version').textContent = `Versão ${number(page.version)} · actualizada ${date(page.updatedAt, true)}`;
    },

    async saveInformationPage(container, form) {
      const slug = form.elements.slug.value;
      const faqItems = Array.from(form.querySelectorAll('[data-information-faq-row]')).map((row) => ({
        question: row.querySelector('[name="question"]')?.value || '',
        answer: row.querySelector('[name="answer"]')?.value || ''
      }));
      const payload = {
        title: form.elements.title.value,
        summary: form.elements.summary.value,
        body: form.elements.body.value,
        faqItems,
        isPublished: form.elements.isPublished.checked
      };
      const submit = form.querySelector('[type="submit"]');
      submit.disabled = true;
      try {
        await window.ImpactaApi.saveAdminInformationPage(slug, payload);
        form.dataset.dirty = 'false';
        window.Toast?.success('A secção institucional foi actualizada.');
        await this.loadTab(container, 'information');
      } catch (error) {
        window.Toast?.error(error.message || 'Não foi possível guardar esta secção.');
        submit.disabled = false;
      }
    },

    renderInstitutionForm() {
      return `<form class="admin-panel admin-institution-form" data-institution-form hidden>
        <div class="admin-panel__heading"><div><h3>Adicionar instituição</h3><p>A instituição fica activa e por confirmar até a administração validar os dados.</p></div></div>
        <div class="admin-institution-fields">
          <label class="admin-institution-field admin-institution-field--wide">Nome da instituição<input name="name" maxlength="255" required placeholder="Ex.: Universidade Agostinho Neto" /></label>
          <label class="admin-institution-field">Sigla<input name="acronym" maxlength="30" required placeholder="Ex.: UAN" /></label>
          <label class="admin-institution-field">País (código ISO)<input name="countryCode" maxlength="2" minlength="2" required value="AO" autocomplete="country" /></label>
          <label class="admin-institution-field">Cidade<input name="city" maxlength="120" placeholder="Ex.: Luanda" /></label>
          <label class="admin-institution-field">Província ou região<input name="region" maxlength="120" placeholder="Ex.: Luanda" /></label>
          <label class="admin-institution-field">Tipo<select name="category" required><option value="university">Universidade</option><option value="polytechnic">Politécnico</option><option value="institute">Instituto superior</option><option value="high_school">Ensino médio</option><option value="other">Outro</option></select></label>
          <label class="admin-institution-field admin-institution-field--wide">Site oficial (opcional)<input name="websiteUrl" type="url" maxlength="2048" placeholder="https://exemplo.ao" /></label>
        </div>
        <p class="admin-institution-feedback" data-institution-feedback role="status" hidden></p>
        <div class="admin-institution-form__actions"><button class="admin-button admin-button--quiet" type="button" data-institution-cancel>Cancelar</button><button class="admin-button admin-button--primary" type="submit">Guardar instituição</button></div>
      </form>`;
    },

    renderAnnouncements(data) {
      const announcements = data.announcements || [];
      const statusName = (status) => ({ draft: 'Rascunho', published: 'Publicado', archived: 'Arquivado' })[status] || status;
      return `<section class="admin-announcements">
        <form class="admin-panel admin-announcement-form" data-announcement-form>
          <div class="admin-panel__heading"><div><h3 data-announcement-form-title>Criar aviso</h3><p>Os avisos publicados aparecem na página de visita e no feed quando estão dentro do período definido.</p></div></div>
          <input type="hidden" name="id" value="" />
          <div class="admin-announcement-fields">
            <label class="admin-announcement-field admin-announcement-field--wide">Título<input name="title" maxlength="160" required placeholder="Ex.: Jovens Digitais em Acção" /></label>
            <label class="admin-announcement-field admin-announcement-field--wide">Mensagem<textarea name="body" rows="3" maxlength="3000" required placeholder="Escreve o aviso que todos devem conhecer."></textarea></label>
            <label class="admin-announcement-field admin-announcement-field--wide">Detalhes para “Ver mais”<textarea name="details" rows="3" maxlength="12000" placeholder="Informação adicional (opcional)."></textarea></label>
            <label class="admin-announcement-field admin-announcement-field--wide">Imagem do aviso<input name="imageFile" type="file" accept="image/jpeg,image/png,image/webp,image/gif" data-announcement-image-file /><small>Escolhe uma imagem JPG, PNG, WebP ou GIF até 5 MB.</small></label>
            <label class="admin-announcement-field admin-announcement-field--wide">Ou ligação da imagem (opcional)<input name="imageUrl" type="text" inputmode="url" maxlength="2048" placeholder="https://… ou /caminho/imagem.jpg" data-announcement-image-url /></label>
            <div class="admin-announcement-image-preview" data-announcement-image-preview hidden><img data-announcement-image-preview-img alt="Pré-visualização da imagem do aviso" /><div><span data-announcement-image-name></span><button class="admin-action" type="button" data-announcement-image-remove>Remover imagem</button></div></div>
            <label class="admin-announcement-field">Texto do botão (opcional)<input name="ctaLabel" maxlength="80" placeholder="Conhecer a iniciativa" /></label>
            <label class="admin-announcement-field">Ligação do botão<input name="ctaUrl" type="url" maxlength="2048" placeholder="https://… ou /pagina" /></label>
            <label class="admin-announcement-field">Começa em<input name="startsAt" type="datetime-local" /></label>
            <label class="admin-announcement-field">Termina em (opcional)<input name="endsAt" type="datetime-local" /></label>
            <label class="admin-announcement-field">Estado<select name="status"><option value="draft">Rascunho</option><option value="published">Publicado</option><option value="archived">Arquivado</option></select></label>
            <label class="admin-announcement-field">Ordem de apresentação<input name="sortOrder" type="number" min="-10000" max="10000" value="0" /></label>
          </div>
          <p class="admin-announcement-help" data-announcement-help>O botão “Mostrar avisos” só fica disponível enquanto existir pelo menos um aviso publicado e activo.</p>
          <div class="admin-announcement-form__actions"><button class="admin-button admin-button--quiet" type="button" data-announcement-reset>Limpar</button><button class="admin-button admin-button--primary" type="submit">Guardar aviso</button></div>
        </form>
        <div class="admin-announcement-list" aria-label="Avisos existentes">
          ${announcements.length ? announcements.map((item) => `<article class="admin-panel admin-announcement-card" data-announcement-card="${escapeHTML(item.id)}">
            <div class="admin-announcement-card__content"><div class="admin-announcement-card__heading"><h3>${escapeHTML(item.title)}</h3><span class="admin-status admin-status--${escapeHTML(item.status)}">${escapeHTML(statusName(item.status))}</span></div>
              <p>${escapeHTML(item.body)}</p><small>Início: ${escapeHTML(date(item.startsAt, true))} · Fim: ${escapeHTML(date(item.endsAt, true))}</small>
            </div><div class="admin-record__actions"><button class="admin-action" type="button" data-announcement-edit="${escapeHTML(item.id)}">Editar</button>
              <button class="admin-action${item.status === 'published' ? ' admin-action--danger' : ''}" type="button" data-announcement-status="${escapeHTML(item.id)}" data-next-status="${item.status === 'published' ? 'archived' : 'published'}">${item.status === 'published' ? 'Arquivar' : 'Publicar'}</button></div>
          </article>`).join('') : renderEmptyState('Ainda não há avisos', 'Cria um rascunho para preparar o primeiro aviso da Impactaao.')}
        </div>
      </section>`;
    },

    resetAnnouncementForm(container) {
      const form = container.querySelector('[data-announcement-form]');
      if (!form) return;
      this.clearAnnouncementImage(container);
      form.reset();
      form.elements.id.value = '';
      form.elements.sortOrder.value = '0';
      form.querySelector('[data-announcement-form-title]').textContent = 'Criar aviso';
      form.querySelector('[type="submit"]').textContent = 'Guardar aviso';
    },

    clearAnnouncementImage(container) {
      this.pendingAnnouncementImageUpload = null;
      const form = container.querySelector('[data-announcement-form]');
      const preview = container.querySelector('[data-announcement-image-preview]');
      if (form?.elements.imageFile) form.elements.imageFile.value = '';
      if (form?.elements.imageUrl) form.elements.imageUrl.value = '';
      if (this.announcementImagePreviewUrl) {
        URL.revokeObjectURL(this.announcementImagePreviewUrl);
        this.announcementImagePreviewUrl = '';
      }
      const image = preview?.querySelector('[data-announcement-image-preview-img]');
      if (image) image.removeAttribute('src');
      const name = preview?.querySelector('[data-announcement-image-name]');
      if (name) name.textContent = '';
      if (preview) preview.hidden = true;
    },

    previewAnnouncementImage(container, file) {
      if (!file) return;
      const supportedMime = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type);
      const supportedExtension = /\.(jpe?g|png|webp|gif)$/i.test(file.name || '');
      if (!supportedMime && !supportedExtension) {
        window.Toast?.error('Escolhe uma imagem JPG, PNG, WebP ou GIF.');
        container.querySelector('[data-announcement-image-file]').value = '';
        this.previewAnnouncementImageUrl(container, container.querySelector('[data-announcement-form]')?.elements.imageUrl.value || '');
        return;
      }
      if (file.size > 5 * 1024 * 1024) {
        window.Toast?.error('A imagem do aviso deve ter no máximo 5 MB.');
        container.querySelector('[data-announcement-image-file]').value = '';
        this.previewAnnouncementImageUrl(container, container.querySelector('[data-announcement-form]')?.elements.imageUrl.value || '');
        return;
      }
      const form = container.querySelector('[data-announcement-form]');
      const preview = container.querySelector('[data-announcement-image-preview]');
      const image = preview?.querySelector('[data-announcement-image-preview-img]');
      const name = preview?.querySelector('[data-announcement-image-name]');
      if (!form || !preview || !image) return;
      if (this.announcementImagePreviewUrl) URL.revokeObjectURL(this.announcementImagePreviewUrl);
      this.announcementImagePreviewUrl = URL.createObjectURL(file);
      image.src = this.announcementImagePreviewUrl;
      if (name) name.textContent = `${file.name} · ${(file.size / 1024).toFixed(0)} KB`;
      preview.hidden = false;
      form.elements.imageUrl.value = '';
    },

    previewAnnouncementImageUrl(container, value) {
      const preview = container.querySelector('[data-announcement-image-preview]');
      const image = preview?.querySelector('[data-announcement-image-preview-img]');
      const name = preview?.querySelector('[data-announcement-image-name]');
      if (!preview || !image) return;
      if (this.announcementImagePreviewUrl) URL.revokeObjectURL(this.announcementImagePreviewUrl);
      this.announcementImagePreviewUrl = '';
      const raw = String(value || '').trim();
      if (!raw) {
        preview.hidden = true;
        image.removeAttribute('src');
        if (name) name.textContent = '';
        return;
      }
      const isSafePath = raw.startsWith('/') && !raw.startsWith('//') && !raw.includes('\\');
      const isHttpsUrl = /^https:\/\//i.test(raw);
      if (!isSafePath && !isHttpsUrl) {
        preview.hidden = true;
        image.removeAttribute('src');
        if (name) name.textContent = '';
        return;
      }
      const mediaPath = raw.match(/^\/api\/announcements\/media\/([0-9a-f-]{36})$/i);
      const previewPath = mediaPath ? `/api/media/${mediaPath[1]}` : raw;
      image.src = window.ImpactaApi?.mediaUrl(previewPath) || previewPath;
      if (name) name.textContent = 'Imagem actualmente associada ao aviso';
      preview.hidden = false;
    },

    async uploadAnnouncementImage(file, form) {
      const help = form.querySelector('[data-announcement-help]');
      const originalHelp = help?.textContent || '';
      if (help) help.textContent = 'A enviar e validar a imagem…';
      try {
        let uploaded = this.pendingAnnouncementImageUpload?.file === file
          ? { id: this.pendingAnnouncementImageUpload.id }
          : await window.ImpactaApi.uploadMedia(file, 'photo', 'public');
        if (!uploaded?.id) throw new Error('O envio não devolveu uma referência válida para a imagem.');
        this.pendingAnnouncementImageUpload = { file, id: uploaded.id };
        const deadline = Date.now() + 90_000;
        let current = uploaded;
        while (current.status !== 'ready' && Date.now() < deadline) {
          if (current.status === 'rejected' || current.status === 'failed') {
            this.pendingAnnouncementImageUpload = null;
            throw new Error('A imagem foi recusada durante a validação. Escolhe outro ficheiro.');
          }
          await new Promise((resolve) => window.setTimeout(resolve, 700));
          current = await window.ImpactaApi.mediaStatus(uploaded.id);
        }
        if (current.status !== 'ready') {
          throw new Error('A validação da imagem está a demorar. Tenta guardar o aviso novamente dentro de instantes.');
        }
        return `/api/announcements/media/${uploaded.id}`;
      } finally {
        if (help) help.textContent = originalHelp;
      }
    },

    editAnnouncement(container, id) {
      const item = (this.currentData?.announcements || []).find((announcement) => announcement.id === id);
      const form = container.querySelector('[data-announcement-form]');
      if (!item || !form) return;
      this.pendingAnnouncementImageUpload = null;
      const localDateValue = (value) => {
        if (!value) return '';
        const dateValue = new Date(value);
        return new Date(dateValue.getTime() - dateValue.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
      };
      form.elements.id.value = item.id;
      form.elements.title.value = item.title || '';
      form.elements.body.value = item.body || '';
      form.elements.details.value = item.details || '';
      form.elements.imageFile.value = '';
      form.elements.imageUrl.value = item.imageUrl || '';
      this.previewAnnouncementImageUrl(container, item.imageUrl || '');
      form.elements.ctaLabel.value = item.ctaLabel || '';
      form.elements.ctaUrl.value = item.ctaUrl || '';
      form.elements.startsAt.value = localDateValue(item.startsAt);
      form.elements.endsAt.value = localDateValue(item.endsAt);
      form.elements.status.value = item.status || 'draft';
      form.elements.sortOrder.value = String(item.sortOrder || 0);
      form.querySelector('[data-announcement-form-title]').textContent = 'Editar aviso';
      form.querySelector('[type="submit"]').textContent = 'Guardar alterações';
      form.scrollIntoView({ behavior: 'smooth', block: 'start' });
      form.elements.title.focus({ preventScroll: true });
    },

    announcementPayload(source, status = null) {
      return {
        title: source.title || '', body: source.body || '', details: source.details || '',
        imageUrl: source.imageUrl || '', ctaLabel: source.ctaLabel || '', ctaUrl: source.ctaUrl || '',
        startsAt: source.startsAt || '', endsAt: source.endsAt || '',
        sortOrder: Number(source.sortOrder) || 0, status: status || source.status || 'draft'
      };
    },

    async changeAnnouncementStatus(container, button) {
      const item = (this.currentData?.announcements || []).find((announcement) => announcement.id === button.dataset.announcementStatus);
      if (!item) return;
      button.disabled = true;
      try {
        await window.ImpactaApi.saveAdminAnnouncement(this.announcementPayload(item, button.dataset.nextStatus), item.id);
        window.Toast?.success(button.dataset.nextStatus === 'published' ? 'Aviso publicado.' : 'Aviso arquivado.');
        await this.loadTab(container, 'announcements');
      } catch (error) {
        window.Toast?.error(error.message || 'Não foi possível actualizar o aviso.');
        button.disabled = false;
      }
    },

    async saveAnnouncementForm(container, form) {
      const formData = new FormData(form);
      const id = String(formData.get('id') || '').trim();
      const payload = Object.fromEntries(formData.entries());
      const imageFile = payload.imageFile;
      delete payload.imageFile;
      payload.sortOrder = Number(payload.sortOrder) || 0;
      for (const field of ['startsAt', 'endsAt']) {
        payload[field] = payload[field] ? new Date(payload[field]).toISOString() : '';
      }
      const submit = form.querySelector('[type="submit"]');
      submit.disabled = true;
      try {
        if (imageFile instanceof File && imageFile.size > 0) {
          payload.imageUrl = await this.uploadAnnouncementImage(imageFile, form);
        }
        await window.ImpactaApi.saveAdminAnnouncement(payload, id);
        if (imageFile instanceof File && imageFile.size > 0) this.pendingAnnouncementImageUpload = null;
        window.Toast?.success(id ? 'Aviso actualizado.' : 'Aviso criado.');
        await this.loadTab(container, 'announcements');
      } catch (error) {
        window.Toast?.error(error.message || 'Não foi possível guardar o aviso.');
        submit.disabled = false;
      }
    },

    renderOverview(data) {
      const summary = data.summary || {};
      const cards = [
        ['overview_users', summary.users, `${number(summary.active_users)} ${t('activeAccounts')} · +${number(summary.new_users)} ${t('periodLabel')}`],
        ['overview_posts', summary.posts, `${number(summary.published_posts)} ${t('publishedPosts')} · +${number(summary.new_posts)} ${t('periodLabel')}`],
        ['overview_reports', summary.open_reports, `${number(summary.pending_reports)} ${t('awaitingReview')}`],
        ['overview_communities', summary.communities, `${number(summary.active_communities)} ${t('activeCommunities')}`],
        ['overview_institutions', summary.institutions, `${number(summary.verified_institutions)} ${t('verifiedInstitutions')}`],
        ['materialDownloads', summary.material_downloads, `${number(summary.period_downloads)} ${t('periodLabel')}`],
        ['materialReads', summary.material_reads, `${number(summary.offline_saves)} ${t('offlineSaves')}`],
        ['communityEngagement', summary.comments, `${number(summary.likes)} ${t('likes')} · ${number(summary.shares)} ${t('shares')}`]
      ];
      return `<div class="admin-overview-heading"><div><h2>${escapeHTML(t('overviewTitle'))}</h2><p>${escapeHTML(t('overviewDescription'))}</p></div>
        <label class="admin-period"><span>${escapeHTML(t('periodLabel'))}</span><select data-admin-period aria-label="${escapeHTML(t('periodLabel'))}">
          ${[7, 30, 90].map((days) => `<option value="${days}" ${Number(data.period_days) === days ? 'selected' : ''}>${days} ${escapeHTML(t('days'))}</option>`).join('')}
        </select></label></div>
        <div class="admin-overview-grid">${cards.map(([label, value, detail]) => `<article class="admin-stat-card"><span>${escapeHTML(t(label))}</span><strong>${number(value)}</strong><small>${escapeHTML(detail)}</small></article>`).join('')}</div>
        <div class="admin-overview-lower">
          <section class="admin-panel admin-activity-panel"><div class="admin-panel__heading"><div><h3>${escapeHTML(t('activityTitle'))}</h3><p>${escapeHTML(t('activityDescription').replace('{days}', String(data.period_days || this.periodDays)))}</p></div><div class="admin-chart-legend"><span><i class="admin-legend-dot admin-legend-dot--users"></i>${escapeHTML(t('newUsers'))}</span><span><i class="admin-legend-dot admin-legend-dot--posts"></i>${escapeHTML(t('newPosts'))}</span><span><i class="admin-legend-dot admin-legend-dot--reports"></i>${escapeHTML(t('newReports'))}</span></div></div>${this.renderChart(data.series || [])}</section>
          <section class="admin-panel admin-queue-panel"><div class="admin-panel__heading"><div><h3>${escapeHTML(t('attentionTitle'))}</h3><p>${escapeHTML(t('attentionDescription'))}</p></div></div>
            <button class="admin-queue-row" data-admin-tab="reports"><span>${escapeHTML(t('pendingReports'))}</span><strong>${number(summary.pending_reports)}</strong></button>
            <button class="admin-queue-row" data-admin-tab="suggestions"><span>${escapeHTML(t('newSuggestions'))}</span><strong>${number(summary.open_suggestions)}</strong></button>
            <button class="admin-queue-row" data-admin-tab="testimonials"><span>${escapeHTML(t('newTestimonials'))}</span><strong>${number(summary.new_testimonials)}</strong></button>
            <button class="admin-queue-row" data-admin-tab="users"><span>${escapeHTML(t('pendingAccounts'))}</span><strong>${number(summary.pending_users)}</strong></button>
            <button class="admin-queue-row" data-admin-tab="institutions"><span>${escapeHTML(t('unverifiedInstitutions'))}</span><strong>${number(Math.max(0, Number(summary.institutions || 0) - Number(summary.verified_institutions || 0)))}</strong></button>
            <p class="admin-queue-footnote">${escapeHTML(t('automationNote'))}</p>
          </section>
        </div>
        <section class="admin-panel admin-audit-preview"><div class="admin-panel__heading"><div><h3>${escapeHTML(t('recentActivity'))}</h3><p>${escapeHTML(t('recentActivityDescription'))}</p></div><button class="admin-link-button" type="button" data-admin-tab="audit">${escapeHTML(t('viewAll'))}</button></div>
          ${this.renderRecentAudit(data.recent_audit || [])}</section>`;
    },

    renderChart(series) {
      if (!series.length) return renderEmptyState(t('adminEmpty'), t('adminEmptyText'));
      const width = 760;
      const height = 220;
      const padX = 18;
      const padY = 18;
      const plotHeight = height - padY * 2;
      const plotWidth = width - padX * 2;
      const max = Math.max(1, ...series.flatMap((row) => [Number(row.users || 0), Number(row.posts || 0), Number(row.reports || 0)]));
      const pathFor = (field) => series.map((row, index) => {
        const x = padX + (series.length < 2 ? plotWidth / 2 : (index / (series.length - 1)) * plotWidth);
        const y = height - padY - (Number(row[field] || 0) / max) * plotHeight;
        return `${index ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`;
      }).join(' ');
      const markers = [0, Math.floor((series.length - 1) / 2), series.length - 1]
        .filter((value, index, all) => all.indexOf(value) === index)
        .map((index) => `<span>${escapeHTML(new Intl.DateTimeFormat(locale(), { day: 'numeric', month: 'short' }).format(new Date(`${series[index].day}T12:00:00`)))}</span>`).join('');
      return `<div class="admin-chart-wrap"><svg class="admin-chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeHTML(t('activityTitle'))}">
        ${[0, 1, 2, 3].map((line) => `<line x1="${padX}" x2="${width - padX}" y1="${padY + line * plotHeight / 3}" y2="${padY + line * plotHeight / 3}" class="admin-chart__grid" />`).join('')}
        <path d="${pathFor('users')}" class="admin-chart__line admin-chart__line--users" />
        <path d="${pathFor('posts')}" class="admin-chart__line admin-chart__line--posts" />
        <path d="${pathFor('reports')}" class="admin-chart__line admin-chart__line--reports" />
      </svg><div class="admin-chart__dates">${markers}</div></div>`;
    },

    renderRecentAudit(rows) {
      if (!rows.length) return `<p class="admin-audit-empty">${escapeHTML(t('noAuditYet'))}</p>`;
      return `<div class="admin-audit-list">${rows.map((row) => `<article class="admin-audit-row"><div><strong class="admin-audit-row__actor">${userIdentity(row.actor_avatar_media_id, row.actor_name, verifiedBadge(row.actor_verified))}</strong><span>${escapeHTML(String(row.action || '').replaceAll('_', ' '))} · ${escapeHTML(t(`target_${row.target_type}`))}</span></div><time>${escapeHTML(date(row.created_at, true))}</time></article>`).join('')}</div>`;
    },

    filterOptions(tab) {
      const options = {
        users: ['active', 'pending_verification', 'suspended', 'disabled'],
        verifications: ['pending', 'approved', 'rejected'],
        posts: ['published', 'hidden', 'draft', 'deleted'], comments: ['published', 'hidden', 'deleted'],
        reports: ['pending', 'in_review', 'resolved', 'dismissed'],
        communities: ['active', 'pending', 'suspended', 'deleted'],
        institutions: ['active', 'inactive', 'verified', 'unverified'], audit: []
      }[tab] || [];
      return `<option value="">${escapeHTML(t('filterAll'))}</option>${options.map((value) => `<option value="${escapeHTML(value)}">${escapeHTML(value === 'inactive' ? t('status_inactive') : value === 'verified' ? t('verified') : value === 'unverified' ? t('notVerified') : stateLabel(value))}</option>`).join('')}`;
    },

    renderRecord(tab, row) {
      const status = tab === 'institutions' ? (row.is_active ? 'active' : 'inactive') : row.status;
      const searchable = Object.values(row).filter((value) => typeof value === 'string' || typeof value === 'number').join(' ');
      let title = '';
      let titleMarkup = '';
      let details = '';
      let detailsMarkup = '';
      let actions = '';
      if (tab === 'users') {
        title = `${row.display_name || t('removedAccount')} @${row.handle || ''}`;
        titleMarkup = userIdentity(row.avatar_media_id, row.display_name, verifiedBadge(row.is_verified), `@${row.handle || ''}`);
        details = `${accountTypeLabel(row.account_type)} · ${row.institution_name || t('noInstitution')} · ${row.email_verified ? t('emailConfirmed') : t('emailUnconfirmed')} · ${row.is_verified ? t('verifiedProfile') : t('unverifiedProfile')}`;
        if (!row.is_admin && row.status !== 'pending_verification' && row.status !== 'deleted') {
          if (row.status === 'active') actions = this.action('suspend', 'user', row.id, 'suspended') + this.action('disable', 'user', row.id, 'disabled', true);
          else actions = this.action('reactivate', 'user', row.id, 'active');
        }
        if (row.status !== 'deleted' && row.status !== 'pending_verification') {
          actions += this.action(row.is_verified ? 'revokeSeal' : 'grantSeal', 'seal', row.id, row.is_verified ? 'revoke' : 'grant', row.is_verified);
        }
      } else if (tab === 'verifications') {
        title = `${row.display_name || t('removedAccount')} · @${row.handle || ''}`;
        titleMarkup = userIdentity(row.avatar_media_id, row.display_name, verifiedBadge(row.is_verified), `@${row.handle || ''}`);
        details = `${accountTypeLabel(row.account_type)} · ${row.is_verified ? 'Já tem selo' : 'Sem selo'} · ${row.professional_url ? `Perfil: ${row.professional_url}` : 'Sem link profissional indicado'}`;
        const docs = (row.documents || []).map((document) => {
          const label = ({ identity: 'Bilhete', cv: 'CV', certificate: 'Certificado' })[document.type] || 'Documento';
          const href = window.ImpactaApi.mediaUrl(`/api/media/${encodeURIComponent(document.mediaAssetId)}`);
          return `<a class="verification-document-link" href="${escapeHTML(href)}" target="_blank" rel="noopener">${escapeHTML(label)} · ${escapeHTML(document.name || 'Abrir')}</a>`;
        }).join('');
        const professionalLink = row.professional_url
          ? `<a class="verification-document-link" href="${escapeHTML(row.professional_url)}" target="_blank" rel="noopener noreferrer">Abrir perfil profissional</a>`
          : '';
        detailsMarkup = `<span>${escapeHTML(details)}</span>${professionalLink || docs ? `<div class="verification-document-list">${professionalLink}${docs}</div>` : ''}`;
        if (row.status === 'pending') {
          actions = this.action('approveSealApplication', 'user-verification', row.id, 'approved')
            + this.action('rejectSealApplication', 'user-verification', row.id, 'rejected', true);
        }
      } else if (tab === 'posts') {
        title = `${row.author_name || ''} · ${stateLabel(row.status)}`;
        titleMarkup = `${userIdentity(row.author_avatar_media_id, row.author_name, verifiedBadge(row.author_verified))}<span> · ${escapeHTML(stateLabel(row.status))}</span>`;
        details = `${row.subject_area || row.content || t('noDescription')} · ${row.post_type || ''} · ${row.visibility || ''} · ${number(row.likes)} ${t('likes')} · ${number(row.comments)} ${t('commentsCount')}`;
        if (row.status === 'published') actions = this.action('hidePost', 'post', row.id, 'hidden') + this.action('deletePost', 'post', row.id, 'deleted', true);
        else if (row.status === 'deleted') actions = this.action('restorePost', 'post', row.id, 'published');
        else actions = this.action('publishPost', 'post', row.id, 'published') + this.action('deletePost', 'post', row.id, 'deleted', true);
      } else if (tab === 'comments') {
        title = `${row.author_name || ''} · ${stateLabel(row.status)}`;
        titleMarkup = `${userIdentity(row.author_avatar_media_id, row.author_name, verifiedBadge(row.author_verified))}<span> · ${escapeHTML(stateLabel(row.status))}</span>`;
        details = `${row.content || ''} · ${t('onPost')}: ${row.post_excerpt || ''}`;
        if (row.status === 'published') actions = this.action('hideComment', 'comment', row.id, 'hidden') + this.action('deleteComment', 'comment', row.id, 'deleted', true);
        else if (row.status === 'deleted') actions = this.action('restoreComment', 'comment', row.id, 'published');
        else actions = this.action('showComment', 'comment', row.id, 'published') + this.action('deleteComment', 'comment', row.id, 'deleted', true);
      } else if (tab === 'reports') {
        title = `${String(row.reason || '').replaceAll('_', ' ')} · ${stateLabel(row.status)}`;
        details = `${row.description || t('noReportDescription')} · ${t('reportedTarget')}: ${row.target_summary || ''}`;
        const reportedTarget = row.reported_user_id
          ? userIdentity(row.target_user_avatar_media_id, row.target_user_name || t('removedAccount'))
          : escapeHTML(row.target_summary || '');
        detailsMarkup = `<span>${escapeHTML(row.description || t('noReportDescription'))} · ${escapeHTML(t('reportedTarget'))}: ${reportedTarget}</span>`;
        if (row.status === 'pending') actions += this.action('takeReport', 'report', row.id, 'in_review');
        if (['pending', 'in_review'].includes(row.status)) actions += this.action('resolveReport', 'report', row.id, 'resolved') + this.action('dismissReport', 'report', row.id, 'dismissed', true);
      } else if (tab === 'communities') {
        title = `${row.name || ''} · ${stateLabel(row.status)}`;
        details = `${row.category || ''} · ${row.visibility || ''} · ${number(row.members)} ${t('members')} · ${row.owner_name || t('noOwner')} · ${row.institution_name || t('noInstitution')}${row.is_official ? ` · ${t('official')}` : ''}`;
        detailsMarkup = `<span>${escapeHTML(`${row.category || ''} · ${row.visibility || ''} · ${number(row.members)} ${t('members')} · `)}${row.owner_name ? userIdentity(row.owner_avatar_media_id, row.owner_name, verifiedBadge(row.owner_verified)) : escapeHTML(t('noOwner'))}${escapeHTML(` · ${row.institution_name || t('noInstitution')}${row.is_official ? ` · ${t('official')}` : ''}`)}</span>`;
        if (row.status === 'active') actions = this.action('suspendCommunity', 'community', row.id, 'suspended', true);
        else if (row.status !== 'deleted') actions = this.action('activateCommunity', 'community', row.id, 'active');
      } else if (tab === 'institutions') {
        title = `${row.name || ''} (${row.acronym || ''})`;
        details = [row.city, row.region, row.country_code, row.category, `${number(row.users)} ${t('linkedAccounts')}`, row.is_verified ? t('verified') : t('notVerified')].filter(Boolean).join(' · ');
        actions = this.action(row.is_verified ? 'unverifyInstitution' : 'verifyInstitution', 'institution', row.id, row.is_verified ? 'unverify' : 'verify')
          + this.action(row.is_active ? 'deactivateInstitution' : 'activateInstitution', 'institution', row.id, row.is_active ? 'deactivate' : 'activate', row.is_active);
      } else {
        title = `${String(row.action || '').replaceAll('_', ' ')} · ${t(`target_${row.target_type}`)}`;
        details = `${row.actor_name || t('removedAccount')} · ${row.reason || t('noReason')} · ${row.target_id || ''}`;
        detailsMarkup = `<span>${userIdentity(row.actor_avatar_media_id, row.actor_name, verifiedBadge(row.actor_verified))} · ${escapeHTML(row.reason || t('noReason'))} · ${escapeHTML(row.target_id || '')}</span>`;
      }
      return `<article class="admin-panel admin-record" data-admin-record data-record-id="${escapeHTML(row.id || '')}" data-status="${escapeHTML(status || '')}"${['institutions', 'users'].includes(tab) ? ` data-verified="${String(Boolean(row.is_verified))}"` : ''} data-search="${escapeHTML(searchable)}">
        <div class="admin-record__main"><div class="admin-record__top"><h3>${titleMarkup || escapeHTML(title)}</h3>${tab === 'audit' ? '' : `<span class="admin-status admin-status--${escapeHTML(status || 'neutral')}">${escapeHTML(stateLabel(status))}</span>`}</div>
          <p>${detailsMarkup || escapeHTML(details)}</p><small>${escapeHTML(date(tab === 'verifications' ? row.submitted_at : row.created_at, tab === 'audit'))}</small></div>
        ${actions ? `<div class="admin-record__actions">${actions}</div>` : ''}
      </article>`;
    },

    action(label, kind, id, status, danger = false) {
      return `<button type="button" class="admin-action${danger ? ' admin-action--danger' : ''}" data-admin-action data-kind="${escapeHTML(kind)}" data-id="${escapeHTML(id)}" data-status="${escapeHTML(status)}">${escapeHTML(t(label))}</button>`;
    },

    applyFilters(container) {
      const query = (container.querySelector('[data-admin-search]')?.value || '').trim().toLocaleLowerCase(locale());
      const status = container.querySelector('[data-admin-filter]')?.value || '';
      const rows = [...container.querySelectorAll('[data-admin-record]')];
      let visible = 0;
      rows.forEach((row) => {
        const matchesQuery = !query || row.dataset.search.toLocaleLowerCase(locale()).includes(query);
        const matchesStatus = !status || row.dataset.status === status || (status === 'verified' && row.dataset.verified === 'true') || (status === 'unverified' && row.dataset.verified === 'false');
        row.hidden = !(matchesQuery && matchesStatus);
        if (!row.hidden) visible += 1;
      });
      const counter = container.querySelector('[data-admin-result-count]');
      if (counter) counter.textContent = `${number(visible)} ${t('records')}`;
    },

    async runAction(container, button) {
      if (button.disabled) return;
      const { kind, id, status } = button.dataset;
      const title = t('confirmActionTitle');
      const message = `${t('confirmActionPrefix')} ${button.textContent.trim()}? ${t('reasonWillBeLogged')}`;
      let dialog;
      if (typeof window.ImpactaDialogs?.open !== 'function') {
        this.notify(container, 'Não foi possível abrir a confirmação segura desta acção.', 'error');
        return;
      }
      dialog = await window.ImpactaDialogs.open({
        title, message,
        fields: [{ name: 'reason', label: t('reasonLabel'), placeholder: t('reasonPlaceholder'), type: 'textarea', rows: 3, maxLength: 1000 }],
        confirmLabel: button.textContent.trim(),
        danger: button.classList.contains('admin-action--danger')
      });
      if (!dialog) return;
      if ((kind === 'seal' || (kind === 'user-verification' && status === 'rejected')) && !String(dialog.reason || '').trim()) {
        this.notify(container, 'Regista o motivo desta decisão.', 'error');
        return;
      }
      button.disabled = true;
      const originalLabel = button.textContent;
      button.textContent = 'A actualizar…';
      try {
        if (kind === 'user') await window.ImpactaApi.adminModerateUser(id, status, dialog.reason);
        else if (kind === 'seal') await window.ImpactaApi.adminSetUserSeal(id, status === 'grant', dialog.reason);
        else if (kind === 'user-verification') await window.ImpactaApi.adminReviewUserVerification(id, status, dialog.reason);
        else if (kind === 'post') await window.ImpactaApi.adminModeratePost(id, status, dialog.reason);
        else if (kind === 'comment') await window.ImpactaApi.adminModerateComment(id, status, dialog.reason);
        else if (kind === 'community') await window.ImpactaApi.adminModerateCommunity(id, status, dialog.reason);
        else if (kind === 'report') await window.ImpactaApi.adminModerateReport(id, status, dialog.reason);
        else if (kind === 'institution') {
          const changes = status === 'verify' ? { is_verified: true } : status === 'unverify' ? { is_verified: false } : { is_active: status === 'activate' };
          await window.ImpactaApi.adminUpdateInstitution(id, changes, dialog.reason);
        }
        await this.loadTab(container, this.activeTab);
        this.notify(container, kind === 'institution' && status === 'verify' ? 'Instituição confirmada com sucesso.' : t('actionDone'), 'success');
      } catch (error) {
        this.notify(container, error.message || t('actionFailed'), 'error');
        button.disabled = false;
        button.textContent = originalLabel;
      }
    },

    async saveInstitutionForm(container, form) {
      const submit = form.querySelector('[type="submit"]');
      const feedback = form.querySelector('[data-institution-feedback]');
      const formData = new FormData(form);
      const institution = Object.fromEntries(formData.entries());
      institution.countryCode = String(institution.countryCode || '').trim().toUpperCase();
      institution.acronym = String(institution.acronym || '').trim().toUpperCase();
      if (feedback) {
        feedback.hidden = true;
        feedback.textContent = '';
      }
      if (submit) {
        submit.disabled = true;
        submit.textContent = 'A guardar…';
      }
      try {
        await window.ImpactaApi.adminCreateInstitution(institution);
        form.reset();
        form.elements.countryCode.value = 'AO';
        form.hidden = true;
        container.querySelector('[data-admin-add-institution]')?.setAttribute('aria-expanded', 'false');
        await this.loadTab(container, 'institutions');
        this.notify(container, 'Instituição adicionada. Está activa e aguarda confirmação.', 'success');
      } catch (error) {
        if (feedback) {
          feedback.textContent = error.message || 'Não foi possível adicionar a instituição.';
          feedback.dataset.state = 'error';
          feedback.hidden = false;
        } else {
          this.notify(container, error.message || 'Não foi possível adicionar a instituição.', 'error');
        }
      } finally {
        if (submit?.isConnected) {
          submit.disabled = false;
          submit.textContent = 'Guardar instituição';
        }
      }
    },

    notify(container, message, type = 'info') {
      const toastMethod = type === 'error' ? 'error' : type === 'success' ? 'success' : 'info';
      if (typeof window.Toast?.[toastMethod] === 'function') {
        window.Toast[toastMethod](message);
        return;
      }
      if (window.ImpactaNotifications?.show) {
        window.ImpactaNotifications.show(message, toastMethod);
        return;
      }
      const target = container.querySelector('#admin-content') || container;
      let notice = target.querySelector('[data-admin-feedback]');
      if (!notice) {
        notice = document.createElement('p');
        notice.className = 'admin-feedback';
        notice.dataset.adminFeedback = '';
        target.prepend(notice);
      }
      notice.textContent = message;
      notice.dataset.state = type;
      notice.setAttribute('role', type === 'error' ? 'alert' : 'status');
    },

    exportCurrentData() {
      const source = this.activeTab === 'overview'
        ? (this.currentData?.summary ? [this.currentData.summary] : [])
        : this.activeTab === 'game-questions'
          ? (this.currentData?.questions || [])
        : this.activeTab === 'information'
          ? (this.currentData?.pages || [])
        : this.activeTab === 'jobs'
          ? (window.JobsModule?.getAdminExportData?.() || [])
          : (this.currentData?.[this.activeTab] || []);
      if (!source.length) {
        window.Toast?.error(t('nothingToExport'));
        return;
      }
      const columns = [...new Set(source.flatMap((row) => Object.keys(row)))];
      const csvValue = (value) => {
        let text = typeof value === 'object' && value !== null ? JSON.stringify(value) : String(value ?? '');
        if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
        return `"${text.replaceAll('"', '""')}"`;
      };
      const csv = `\uFEFF${columns.map(csvValue).join(';')}\r\n${source.map((row) => columns.map((key) => csvValue(row[key])).join(';')).join('\r\n')}`;
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `impactaao-${this.activeTab}-${new Date().toISOString().slice(0, 10)}.csv`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      window.Toast?.success(t('exportReady'));
    }
  };
})();
