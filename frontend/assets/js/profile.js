/* ============================================================
   IMPACTA — Profile Module
   ============================================================ */

window.ProfileModule = {

  currentTab: 'posts',
  _avatarUploadSequence: 0,
  _avatarPreviewUrl: null,
  _avatarLastSavedUrl: undefined,
  viewUserId: null,
  viewUserFallback: null,
  verificationApplication: null,
  metricsPeriod: '30',
  metricsData: null,
  metricsError: '',
  metricsRequestSequence: 0,

  openUser(userId, fallbackUser = null) {
    if (!userId || userId === IMPACTA_DATA.currentUser?.id) {
      this.showOwnProfile();
      return;
    }
    this.viewUserId = String(userId);
    this.viewUserFallback = fallbackUser;
    this.currentTab = 'posts';
  },

  showOwnProfile() {
    const changed = Boolean(this.viewUserId);
    this.viewUserId = null;
    this.viewUserFallback = null;
    this.currentTab = 'posts';
    return changed;
  },

  _getProfileUser() {
    if (!this.viewUserId || this.viewUserId === IMPACTA_DATA.currentUser?.id) return IMPACTA_DATA.currentUser;
    return (IMPACTA_DATA.users || []).find((user) => user.id === this.viewUserId) || this.viewUserFallback;
  },

  render() {
    const user = this._getProfileUser();
    if (!user) return `<div class="page-content">${renderEmptyState('Perfil indisponível', 'Este perfil não está disponível.')}</div>`;
    const isOwnProfile = user.id === IMPACTA_DATA.currentUser?.id;
    const t = (key) => window.I18n ? window.I18n.t(key) : key;
    const profileRoleLabel = user.faculty
      || (user.role === 'professor' ? (user.title || 'Docente') : (user.academicYear || ''));
    return `
      <div class="page-content profile-page${isOwnProfile ? ' profile-page--own' : ''}" data-profile-user-id="${this._escapeHTML(user.id)}">
        ${!isOwnProfile ? `<button type="button" class="profile-public-back" data-action="go-back">${ICONS.arrowLeft} Voltar</button>` : ''}
        <!-- Capa do perfil. -->
        <div class="profile-cover">
          <div class="profile-cover__academic">
          <span class="profile-cover__eyebrow">Área de formação</span>
          ${user.faculty
            ? `<strong class="profile-cover__major">${this._escapeHTML(user.faculty)}</strong>`
            : isOwnProfile
              ? `<button class="profile-cover__edit" id="profile-cover-major-edit" type="button">Adicionar área de formação</button>`
              : '<strong class="profile-cover__major">Não indicada</strong>'}
        </div>
        </div>

        <!-- Cabeçalho do perfil. -->
        <div class="profile-header">
          <div class="profile-avatar-wrap" style="position:relative; display:inline-block;" id="profile-avatar-wrap">
            <div class="profile-avatar" id="profile-avatar-ring">
              ${user.avatarUrl
                ? `<img src="${this._escapeHTML(user.avatarUrl)}" alt="${this._escapeHTML(user.name)}" class="profile-avatar-img" />`
                : `<div class="avatar-placeholder" style="width:100%;height:100%;font-size:28px;display:flex;align-items:center;justify-content:center;background:linear-gradient(135deg,var(--color-primary),var(--color-accent));color:white;font-weight:700;">${this._escapeHTML(user.initials)}</div>`
              }
            </div>
            ${isOwnProfile ? '<span class="avatar-status avatar-status--online" title="Online agora" aria-label="Online agora"></span>' : ''}
            <!-- Botão de edição do avatar -->
            ${isOwnProfile ? `<button class="profile-avatar-edit-btn" id="profile-avatar-edit-btn" type="button" title="Alterar foto de perfil" aria-label="Alterar foto de perfil">${ICONS.image}</button><input class="profile-avatar-input" id="profile-avatar-input" type="file" accept="image/jpeg,image/png,image/webp" aria-label="Escolher uma foto de perfil" hidden />` : ''}
          </div>

          <div class="profile-name-row">
            <span class="profile-name">${this._escapeHTML(user.name)}</span>
            ${user.verified ? `<span class="profile-verified-badge" role="img" aria-label="Conta verificada">${ICONS.verified}</span>` : ''}
          </div>
          <div class="profile-handle">${this._escapeHTML(user.handle)}${profileRoleLabel ? ` · <span style="color:var(--color-primary);font-weight:600;">${this._escapeHTML(profileRoleLabel)}</span>` : ''}</div>
          ${user.university ? `<div class="profile-uni">${this._escapeHTML(user.university)}</div>` : ''}
          ${user.role === 'student' && user.academicYear ? `<div class="profile-academic-year">${this._escapeHTML(user.academicYear)}</div>` : ''}
          ${user.location ? `<div class="profile-location">${this._escapeHTML(user.location)}</div>` : ''}
          ${user.role === 'professor' ? `
          <div class="profile-professor-meta">
            <span class="profile-professor-badge">Docente</span>
            ${user.degree ? `<span class="profile-professor-subjects">${this._escapeHTML(user.degree)}</span>` : ''}
            ${user.department ? `<span class="profile-professor-subjects">${this._escapeHTML(user.department)}</span>` : ''}
            ${user.teachingCourses ? `<span class="profile-professor-subjects">${this._escapeHTML(user.teachingCourses)}</span>` : ''}
            ${user.officeHours ? `<span class="profile-professor-subjects">Atendimento: ${this._escapeHTML(user.officeHours)}</span>` : ''}
          </div>` : ''}
          ${user.bio ? `<p class="profile-bio">${this._escapeHTML(user.bio)}</p>` : ''}

          <!-- Redes Sociais Externas Conectadas -->
          ${user.socialLinks && Object.values(user.socialLinks).some(Boolean) ? `<div class="profile-social-chips" style="display:flex; gap:8px; flex-wrap:wrap; margin:10px 0 16px;">
            ${this._renderSocialLink('linkedin', user.socialLinks.linkedin)}
            ${this._renderSocialLink('github', user.socialLinks.github)}
            ${this._renderSocialLink('instagram', user.socialLinks.instagram)}
            ${this._renderSocialLink('whatsapp', user.socialLinks.whatsapp)}
          </div>` : ''}

          ${isOwnProfile ? `<div class="profile-header__actions">
            ${user.isAdmin === true || user.roles?.includes('admin') ? `<a href="admin.html" class="btn btn--primary btn--sm profile-admin-action" data-nav="admin" data-i18n="admin.open">Área de administração</a>` : ''}
            <button class="btn btn--outline btn--sm" data-action="open-settings" aria-label="Editar definições">${ICONS.edit} Definições</button>
            <button class="btn btn--outline btn--sm profile-bio-edit-btn" id="profile-bio-edit-btn" aria-label="Editar bio" title="Editar biografia e informações pessoais">${ICONS.edit} Editar Bio</button>
          </div>` : ''}

          <div class="profile-stats">
            <div class="profile-stat">
              <span class="profile-stat__value">${Number(user.posts || 0)}</span>
              <span class="profile-stat__label">${t('ui.posts')}</span>
            </div>
            <div class="profile-stat">
              <span class="profile-stat__value">${formatCount(Number(user.followers || 0))}</span>
              <span class="profile-stat__label">${t('ui.followers')}</span>
            </div>
            <div class="profile-stat">
              <span class="profile-stat__value">${Number(user.following || 0)}</span>
              <span class="profile-stat__label">${t('ui.following')}</span>
            </div>
          </div>
          ${isOwnProfile ? `<div class="profile-mobile-account-actions">
            <button type="button" class="profile-mobile-logout" data-action="open-logout"><span aria-hidden="true">↪</span> ${t('ui.logout')}</button>
          </div>` : ''}
        </div>

        <!-- Separadores do perfil. -->
        <div class="tabs" style="margin-top:0; background:var(--color-surface-solid); border-bottom:1px solid var(--color-border);">
          <button class="tab-btn active" data-profile-tab="posts">${ICONS.grid} ${t('ui.posts')}</button>
          <button class="tab-btn" data-profile-tab="videos">${ICONS.video} ${t('ui.videos')}</button>
          <button class="tab-btn" data-profile-tab="resources">${ICONS.fileText} ${t('ui.resources')}</button>
          ${isOwnProfile ? `<button class="tab-btn" data-profile-tab="metrics">${ICONS.chart || ICONS.activity || ICONS.grid} Estatísticas</button><button class="tab-btn" data-profile-tab="saved">${ICONS.bookmark} ${t('ui.saved')}</button><button class="tab-btn" data-profile-tab="verification">${ICONS.verified} Selo</button>` : ''}
        </div>

        <!-- Conteúdo do perfil. -->
        <div id="profile-content">
          ${this._renderPostsGrid()}
        </div>
      </div>
    `;
  },

  afterRender(container) {
    const ensureVerificationTruthWarning = () => {
      const privacyNote = container.querySelector('.user-verification-privacy');
      if (!privacyNote || container.querySelector('.user-verification-truth-warning')) return;
      const warning = document.createElement('p');
      warning.className = 'user-verification-truth-warning';
      warning.setAttribute('role', 'note');
      warning.style.cssText = 'margin:12px 0;padding:14px 16px;border:1px solid #f0d59a;border-left:4px solid #d99b27;border-radius:12px;background:#fff9e8;color:#66501e;line-height:1.5';
      const heading = document.createElement('strong');
      heading.textContent = 'Declaração de veracidade: ';
      warning.append(heading, document.createTextNode('confirma que todas as informações e documentos enviados são verdadeiros e te pertencem. O envio de dados falsos ou documentos adulterados pode levar à rejeição da candidatura e ao banimento do perfil.'));
      privacyNote.insertAdjacentElement('afterend', warning);
    };
    ensureVerificationTruthWarning();
    if (this._verificationTruthObserver) this._verificationTruthObserver.disconnect();
    this._verificationTruthObserver = new MutationObserver(ensureVerificationTruthWarning);
    this._verificationTruthObserver.observe(container, { childList: true, subtree: true });

    const editMajorBtn = container.querySelector('#profile-cover-major-edit');
    if (editMajorBtn) {
      editMajorBtn.addEventListener('click', () => {
        window.ImpactaApp?.openSettingsModal();
        setTimeout(() => {
          const majorField = document.getElementById('settings-major-input');
          majorField?.focus();
          majorField?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 250);
      });
    }

    // Botão Editar Bio → abre Definições e foca no campo bio
    const bioEditBtn = container.querySelector('#profile-bio-edit-btn');
    if (bioEditBtn) {
      bioEditBtn.addEventListener('click', () => {
        if (window.ImpactaApp && window.ImpactaApp.openSettingsModal) {
          window.ImpactaApp.openSettingsModal();
          setTimeout(() => {
            const bioField = document.getElementById('settings-bio-input');
            if (bioField) { bioField.focus(); bioField.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
          }, 350);
        }
      });
    }

    // Separadores do perfil.
    container.querySelectorAll('[data-profile-tab]').forEach(btn => {
      btn.addEventListener('click', () => {
        container.querySelectorAll('[data-profile-tab]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        this.metricsRequestSequence += 1;
        this.currentTab = btn.dataset.profileTab;

        const content = container.querySelector('#profile-content');
        content.style.opacity = '0';
        setTimeout(() => {
          content.innerHTML = this._renderTabContent(this.currentTab);
          content.style.opacity = '1';
          content.style.transition = 'opacity 0.2s ease';
          if (this.currentTab === 'verification') void this._loadVerificationApplication(container);
          if (this.currentTab === 'metrics') void this._loadPostMetrics(container, false);
        }, 150);
      });
    });

    container.addEventListener('submit', (event) => {
      if (!event.target.matches('#user-verification-form')) return;
      event.preventDefault();
      void this._submitVerificationApplication(event.target, container);
    });
    container.addEventListener('click', (event) => {
      if (event.target.closest('[data-refresh-verification]')) void this._loadVerificationApplication(container);
      if (event.target.closest('[data-metrics-retry]')) void this._loadPostMetrics(container, false);
      if (event.target.closest('[data-metrics-more]')) void this._loadPostMetrics(container, true);
    });
    container.addEventListener('change', (event) => {
      const period = event.target.closest('[data-metrics-period]');
      if (!period) return;
      this.metricsPeriod = period.value;
      this.metricsData = null;
      this.metricsError = '';
      void this._loadPostMetrics(container, false);
    });

    // Envio da fotografia de perfil.
    const editBtn = container.querySelector('#profile-avatar-edit-btn');
    const avatarInput = container.querySelector('#profile-avatar-input');
    const avatarRing = container.querySelector('#profile-avatar-ring');

    if (editBtn && avatarInput) {
      editBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        avatarInput.click();
      });

      avatarInput.addEventListener('change', async () => {
        const file = avatarInput.files?.[0];
        if (!file) return;

        if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
          if (window.Toast) window.Toast.error('Escolhe uma imagem JPEG, PNG ou WebP.');
          avatarInput.value = '';
          return;
        }
        if (file.size > (window.ImpactaApi?.mediaLimits?.photo || 5 * 1024 * 1024)) {
          if (window.Toast) window.Toast.error('A imagem deve ter no máximo 5 MB.');
          avatarInput.value = '';
          return;
        }

        const sequence = ++this._avatarUploadSequence;
        const user = IMPACTA_DATA.currentUser;
        if (this._avatarLastSavedUrl === undefined) this._avatarLastSavedUrl = user?.avatarUrl || null;
        const fallbackUrl = this._avatarLastSavedUrl;
        if (this._avatarPreviewUrl) URL.revokeObjectURL(this._avatarPreviewUrl);
        const previewUrl = URL.createObjectURL(file);
        this._avatarPreviewUrl = previewUrl;
        this._setAvatarEverywhere(previewUrl);
        let processingInBackground = false;

        editBtn.disabled = true;
        editBtn.classList.add('is-uploading');
        editBtn.setAttribute('aria-busy', 'true');

        try {
          // Comprimir para WebP usando ImpactaCompressor (já existente em interactions.js)
          const result = await window.ImpactaCompressor?.compressAvatar(file, 0.82, 400);
          const dataUrl = result?.dataUrl;
          if (!dataUrl || !/^data:image\/(?:webp|png|jpeg);base64,/i.test(dataUrl)) {
            throw new Error('Não foi possível preparar esta imagem. Tenta outra foto.');
          }

          const uploaded = await window.ImpactaApi.uploadMedia(result.file, 'photo', 'public');
          if (!uploaded?.id) throw new Error('O servidor não confirmou o envio da imagem.');
          if (uploaded.status === 'quarantined') {
            if (window.Toast) window.Toast.info('A tua foto já aparece no perfil. Estamos a guardar a versão validada.');
            processingInBackground = true;
            void this._finishAvatarUpload(uploaded.id, avatarRing, editBtn, { sequence, previewUrl, fallbackUrl });
            return;
          }
          await this._finishAvatarUpload(uploaded.id, avatarRing, editBtn, { sequence, previewUrl, fallbackUrl });
        } catch (err) {
          console.error('[IMPACTA] Erro ao processar avatar:', err);
          if (sequence === this._avatarUploadSequence) this._restoreAvatarEverywhere(fallbackUrl, previewUrl);
          if (window.Toast) window.Toast.error(err.message || 'Erro ao processar a imagem. Tenta novamente.');
        } finally {
          if (!processingInBackground) {
            editBtn.disabled = false;
            editBtn.classList.remove('is-uploading');
            editBtn.removeAttribute('aria-busy');
          }
          avatarInput.value = '';
        }
      });
    }
  },

  _setAvatarEverywhere(avatarUrl) {
    const user = IMPACTA_DATA.currentUser;
    if (!user) return;
    user.avatarUrl = avatarUrl;
    (IMPACTA_DATA.users || []).forEach((item) => {
      if (String(item.id) === String(user.id)) item.avatarUrl = avatarUrl;
    });
    [...(IMPACTA_DATA.posts || []), ...(IMPACTA_DATA.reels || [])].forEach((item) => {
      if (String(item.userId) === String(user.id)) item.userAvatarUrl = avatarUrl;
    });
    const ring = document.getElementById('profile-avatar-ring');
    if (ring) {
      if (avatarUrl) {
        const image = document.createElement('img');
        image.src = avatarUrl;
        image.alt = user.name || 'Foto de perfil';
        image.className = 'profile-avatar-img';
        ring.replaceChildren(image);
      } else {
        const initials = document.createElement('div');
        initials.className = 'avatar-placeholder';
        initials.textContent = user.initials || '';
        ring.replaceChildren(initials);
      }
    }
    window.ImpactaApp?._refreshAvatarUI(avatarUrl);
  },

  _restoreAvatarEverywhere(avatarUrl, previewUrl) {
    if (this._avatarPreviewUrl === previewUrl) {
      URL.revokeObjectURL(previewUrl);
      this._avatarPreviewUrl = null;
    }
    this._setAvatarEverywhere(avatarUrl || null);
    this._avatarLastSavedUrl = avatarUrl || null;
  },

  async _finishAvatarUpload(mediaAssetId, avatarRing, editBtn, preview) {
    try {
      let mediaState = await window.ImpactaApi.mediaStatus(mediaAssetId);
      for (let attempt = 0; attempt < 120 && mediaState.status === 'quarantined'; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        mediaState = await window.ImpactaApi.mediaStatus(mediaAssetId);
      }
      if (mediaState.status === 'rejected') throw new Error('A imagem não passou na validação. Escolhe outra foto.');
      if (mediaState.status !== 'ready') throw new Error('A imagem continua em validação. Verifica novamente dentro de momentos.');

      if (preview.sequence !== this._avatarUploadSequence) return;
      const saved = await window.ImpactaApi.updateAvatar(mediaAssetId);
      if (!saved?.user) throw new Error('Não foi possível guardar a imagem no perfil.');
      if (preview.sequence !== this._avatarUploadSequence) return;
      const user = IMPACTA_DATA.currentUser;
      Object.assign(user, saved.user);
      const avatarUrl = user.avatarUrl;
      this._avatarLastSavedUrl = avatarUrl;
      (IMPACTA_DATA.users || []).forEach((item) => {
        if (String(item.id) === String(user.id)) item.avatarUrl = avatarUrl;
      });
      [...(IMPACTA_DATA.posts || []), ...(IMPACTA_DATA.reels || [])].forEach((item) => {
        if (String(item.userId) === String(user.id)) item.userAvatarUrl = avatarUrl;
      });
      if (avatarRing) {
        const image = document.createElement('img');
        image.src = avatarUrl;
        image.alt = user.name || 'Foto de perfil';
        image.className = 'profile-avatar-img';
        avatarRing.replaceChildren(image);
      }
      window.ImpactaApp?._refreshAvatarUI(avatarUrl);
      if (this._avatarPreviewUrl === preview.previewUrl) {
        URL.revokeObjectURL(preview.previewUrl);
        this._avatarPreviewUrl = null;
      }
      if (window.Toast) window.Toast.success('Foto de perfil atualizada.');
      if (window.Haptic) window.Haptic.success();
    } catch (error) {
      console.error('[IMPACTA] Erro ao guardar avatar:', error);
      if (preview.sequence === this._avatarUploadSequence) this._restoreAvatarEverywhere(preview.fallbackUrl, preview.previewUrl);
      if (window.Toast) window.Toast.error(error.message || 'Erro ao guardar a imagem. Tenta novamente.');
    } finally {
      if (preview.sequence === this._avatarUploadSequence && editBtn) {
        editBtn.disabled = false;
        editBtn.classList.remove('is-uploading');
        editBtn.removeAttribute('aria-busy');
      }
    }
  },

  _renderTabContent(tab) {
    if (tab === 'videos')    return this._renderVideosGrid();
    if (tab === 'resources') return this._renderResourcesList();
    if (tab === 'saved')     return this._renderSavedPosts();
    if (tab === 'verification') return this._renderVerificationPanel();
    if (tab === 'metrics') return this._renderMetricsPanel();
    return this._renderPostsGrid();
  },

  _renderMetricsPanel() {
    const formatMetric = (value) => new Intl.NumberFormat(window.I18n?.currentLang || 'pt-AO').format(Number(value || 0));
    const periodLabel = ({ '7': '7 dias', '30': '30 dias', '90': '90 dias', '365': '1 ano', all: 'Todo o período' })[this.metricsPeriod] || '30 dias';
    const toolbar = `<div class="profile-metrics__toolbar"><div><p class="profile-metrics__eyebrow">DESEMPENHO DO CONTEÚDO</p><h2>Estatísticas das publicações</h2><p>Dados das tuas publicações originais publicadas.</p></div><label>Publicações de <select data-metrics-period aria-label="Período das publicações"><option value="7" ${this.metricsPeriod === '7' ? 'selected' : ''}>7 dias</option><option value="30" ${this.metricsPeriod === '30' ? 'selected' : ''}>30 dias</option><option value="90" ${this.metricsPeriod === '90' ? 'selected' : ''}>90 dias</option><option value="365" ${this.metricsPeriod === '365' ? 'selected' : ''}>1 ano</option><option value="all" ${this.metricsPeriod === 'all' ? 'selected' : ''}>Todo o período</option></select></label></div>`;
    if (this.metricsError) return `<section class="profile-metrics">${toolbar}<div class="profile-metrics__message" role="alert"><p>${this._escapeHTML(this.metricsError)}</p><button type="button" class="btn btn--outline btn--sm" data-metrics-retry>Tentar novamente</button></div></section>`;
    if (!this.metricsData) return `<section class="profile-metrics">${toolbar}<div class="profile-metrics__loading" role="status">A carregar as tuas métricas…</div></section>`;

    const summary = this.metricsData.summary || {};
    const cards = [
      ['Publicações', summary.posts, 'No período seleccionado'],
      ['Gostos', summary.likes, 'Nas publicações do período'],
      ['Comentários', summary.comments, 'Conversas iniciadas'],
      ['Partilhas', summary.shares, 'Partilhas registadas'],
      ['Leituras', summary.material_reads, 'PDFs e e-books'],
      ['Downloads', summary.material_downloads, 'Materiais transferidos'],
      ['Guardados offline', summary.offline_saves, 'Cópias para leitura offline'],
      ['Interacções', summary.interactions, 'Soma dos indicadores acima']
    ].map(([label, value, note]) => `<article class="profile-metric-card"><span>${label}</span><strong>${formatMetric(value)}</strong><small>${note}</small></article>`).join('');
    const posts = Array.isArray(this.metricsData.posts) ? this.metricsData.posts : [];
    const typeLabels = { standard: 'Publicação', question: 'Pergunta', resource: 'Material de estudo', audio_note: 'Áudio-aula', poll: 'Inquérito', reel: 'Vídeo curto' };
    const postCards = posts.map((post) => {
      const publishedAt = post.published_at ? new Intl.DateTimeFormat(window.I18n?.currentLang || 'pt-AO', { dateStyle: 'medium' }).format(new Date(post.published_at)) : '';
      const metrics = [
        ['Gostos', post.likes], ['Comentários', post.comments], ['Partilhas', post.shares],
        ['Leituras', post.material_reads], ['Downloads', post.material_downloads], ['Offline', post.offline_saves]
      ].map(([label, value]) => `<span><strong>${formatMetric(value)}</strong> ${label}</span>`).join('');
      const subject = post.subject_area ? ` · <span data-translate-ignore>${this._escapeHTML(post.subject_area)}</span>` : '';
      return `<article class="profile-metrics-post"><div class="profile-metrics-post__heading"><div><span class="profile-metrics-post__type">${this._escapeHTML(typeLabels[post.post_type] || 'Publicação')}${subject}</span><p data-translate-ignore>${this._escapeHTML(post.excerpt || 'Publicação sem texto')}</p></div><time>${this._escapeHTML(publishedAt)}</time></div><div class="profile-metrics-post__counts">${metrics}<span class="profile-metrics-post__total"><strong>${formatMetric(post.interactions)}</strong> Interacções</span></div></article>`;
    }).join('');
    const empty = Number(summary.posts || 0) === 0
      ? '<div class="profile-metrics__message"><strong>Ainda não há publicações neste período</strong><p>Quando publicares conteúdo, as métricas vão aparecer aqui.</p></div>'
      : '';
    const more = this.metricsData.pagination?.has_more
      ? '<button type="button" class="btn btn--outline profile-metrics__more" data-metrics-more>Carregar mais publicações</button>' : '';
    return `<section class="profile-metrics">${toolbar}<div class="profile-metrics__summary">${cards}</div><p class="profile-metrics__period-note">Período: ${periodLabel}. O filtro selecciona a data de publicação; as interacções apresentadas são acumuladas desde a publicação.</p>${empty}<div class="profile-metrics__posts-heading"><h3>Desempenho por publicação</h3><span>${formatMetric(summary.posts)} no período</span></div><div class="profile-metrics__posts">${postCards}</div>${more}<p class="profile-metrics__footnote">A Impactaao ainda não regista visualizações gerais do feed. Leituras e transferências de PDFs/e-books são contabilizadas separadamente.</p></section>`;
  },

  async _loadPostMetrics(container, append) {
    const content = container?.querySelector('#profile-content');
    if (!content || this.currentTab !== 'metrics') return;
    const requestSequence = ++this.metricsRequestSequence;
    const previousPosts = append && this.metricsData ? this.metricsData.posts || [] : [];
    const offset = previousPosts.length;
    this.metricsError = '';
    if (!append) {
      this.metricsData = null;
      content.innerHTML = this._renderMetricsPanel();
    } else {
      const button = content.querySelector('[data-metrics-more]');
      if (button) { button.disabled = true; button.textContent = 'A carregar…'; }
    }
    try {
      const result = await window.ImpactaApi.profileMetrics(this.metricsPeriod, offset, 25);
      if (!content.isConnected || this.currentTab !== 'metrics' || requestSequence !== this.metricsRequestSequence) return;
      this.metricsData = {
        summary: result.summary || {},
        posts: [...previousPosts, ...(result.posts || [])],
        pagination: result.pagination || { has_more: false }
      };
      content.innerHTML = this._renderMetricsPanel();
    } catch (error) {
      if (!content.isConnected || this.currentTab !== 'metrics' || requestSequence !== this.metricsRequestSequence) return;
      this.metricsError = error.message || 'Não foi possível carregar as métricas.';
      content.innerHTML = this._renderMetricsPanel();
    }
  },

  _renderVerificationPanel() {
    const user = this._getProfileUser();
    if (user?.verified) {
      return `<section class="user-verification-panel"><span class="user-verification-panel__badge">${ICONS.verified}</span><h2>Perfil verificado</h2><p>Este perfil já tem o selo concedido pela administração.</p></section>`;
    }
    const application = this.verificationApplication;
    const wasRevoked = application?.status === 'approved' && !user?.verified;
    const applicationStatus = wasRevoked ? 'revoked' : application?.status;
    const statusLabels = { pending: 'Em análise', approved: 'Aprovada', rejected: 'Não aprovada', withdrawn: 'Retirada', revoked: 'Selo retirado' };
    const applicationCard = application ? `<section class="user-verification-status user-verification-status--${this._escapeHTML(applicationStatus)}">
      <div class="user-verification-status__heading"><div><span class="user-verification-status__eyebrow">Estado da candidatura</span><h2>${this._escapeHTML(statusLabels[applicationStatus] || applicationStatus)}</h2></div><button type="button" class="user-verification-refresh" data-refresh-verification>Actualizar</button></div>
      <p>Enviada ${this._escapeHTML(new Intl.DateTimeFormat(window.I18n?.currentLang || 'pt-AO', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(application.submitted_at)))}</p>
      ${application.review_note ? `<p class="user-verification-note"><strong>Nota da administração:</strong> ${this._escapeHTML(application.review_note)}</p>` : ''}
      ${application.documents?.length ? `<div class="user-verification-documents">${application.documents.map((doc) => `<a href="${this._escapeHTML(window.ImpactaApi.mediaUrl(doc.url))}" target="_blank" rel="noopener">${this._escapeHTML(({ identity: 'Bilhete de identidade', cv: 'CV', certificate: 'Certificado' })[doc.type] || 'Documento')}: ${this._escapeHTML(doc.name || 'Abrir ficheiro')}</a>`).join('')}</div>` : ''}
    </section>` : '';
    const canApply = !application || application.status !== 'pending';
    const form = canApply ? `<form id="user-verification-form" class="user-verification-form">
      <h2>${application?.status === 'rejected' || wasRevoked ? 'Enviar nova candidatura' : 'Candidatar-me ao selo'}</h2>
      <p>A equipa administrativa analisa os documentos e comunica a decisão nesta área e nas notificações.</p>
      <label>Bilhete de identidade <span>PDF, JPG, PNG ou WebP · obrigatório</span><input name="identity" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" required /></label>
      <label>CV <span>PDF · obrigatório</span><input name="cv" type="file" accept="application/pdf" required /></label>
      <label>Certificados <span>PDF ou imagem · opcional, até 8 ficheiros</span><input name="certificates" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" multiple /></label>
      <label>LinkedIn ou outra rede profissional <span>Link público · opcional</span><input name="professionalUrl" type="url" maxlength="500" placeholder="https://www.linkedin.com/in/..." /></label>
      <p class="user-verification-privacy">Os documentos ficam privados e só podem ser consultados por ti e pela equipa administrativa.</p>
      <p class="user-verification-truth-warning" role="note" style="margin:12px 0;padding:14px 16px;border:1px solid #f0d59a;border-left:4px solid #d99b27;border-radius:12px;background:#fff9e8;color:#66501e;line-height:1.5"><strong>Declaração de veracidade:</strong> confirma que todas as informações e documentos enviados são verdadeiros e te pertencem. O envio de dados falsos ou documentos adulterados pode levar à rejeição da candidatura e ao banimento do perfil.</p>
      <div class="user-verification-form__footer"><span data-verification-feedback role="status"></span><button class="btn btn--primary" type="submit">Enviar candidatura</button></div>
    </form>` : '';
    return `<div class="user-verification-content">${applicationCard}${form}</div>`;
  },

  async _loadVerificationApplication(container) {
    const content = container.querySelector('#profile-content');
    if (!content || this.currentTab !== 'verification') return;
    content.innerHTML = '<div class="profile-empty-state"><p>A carregar o estado da candidatura…</p></div>';
    try {
      const result = await window.ImpactaApi.getUserVerification();
      try {
        const session = await window.ImpactaApi.me({ cache: 'no-store' });
        if (session?.user?.id && session.user.id === window.IMPACTA_DATA?.currentUser?.id) {
          Object.assign(window.IMPACTA_DATA.currentUser, {
            ...session.user,
            avatarUrl: window.ImpactaApi.mediaUrl(session.user.avatarUrl)
          });
          const badge = session.user.verified
            ? `<span class="profile-verified-badge" role="img" aria-label="Conta verificada">${ICONS.verified}</span>` : '';
          const nameRow = container.querySelector('.profile-name-row');
          if (nameRow) nameRow.innerHTML = `<span class="profile-name">${this._escapeHTML(session.user.name)}</span>${badge}`;
          const sidebarName = document.querySelector('[data-current-user-name]');
          if (sidebarName) sidebarName.innerHTML = `${this._escapeHTML(session.user.name)}${badge}`;
        }
      } catch (_) {}
      this.verificationApplication = result.application || null;
      if (content.isConnected && this.currentTab === 'verification') content.innerHTML = this._renderVerificationPanel();
    } catch (error) {
      if (content.isConnected) content.innerHTML = `<div class="profile-empty-state"><p>${this._escapeHTML(error.message || 'Não foi possível carregar a candidatura.')}</p><button type="button" class="user-verification-refresh" data-refresh-verification>Tentar novamente</button></div>`;
    }
  },

  async _submitVerificationApplication(form, container) {
    const button = form.querySelector('[type="submit"]');
    const feedback = form.querySelector('[data-verification-feedback]');
    const setFeedback = (message) => { if (feedback) feedback.textContent = message; };
    const identity = form.elements.identity.files?.[0];
    const cv = form.elements.cv.files?.[0];
    const certificates = Array.from(form.elements.certificates.files || []);
    if (!identity || !cv) return setFeedback('Anexa o bilhete de identidade e o CV.');
    if (certificates.length > 8) return setFeedback('Podes anexar até 8 certificados.');
    if (cv.type !== 'application/pdf') return setFeedback('O CV deve estar em PDF.');
    const allowed = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
    if (![identity, ...certificates].every((file) => allowed.includes(file.type))) return setFeedback('Usa ficheiros PDF, JPG, PNG ou WebP.');

    button.disabled = true;
    form.setAttribute('aria-busy', 'true');
    try {
      const uploadAndWait = async (file) => {
        const kind = file.type === 'application/pdf' ? 'ebook' : 'photo';
        const uploaded = await window.ImpactaApi.uploadMedia(file, kind, 'private');
        if (!uploaded?.id) throw new Error(`Não foi possível iniciar o envio de ${file.name}.`);
        for (let attempt = 0; attempt < 90; attempt += 1) {
          const state = await window.ImpactaApi.mediaStatus(uploaded.id);
          if (state.status === 'ready') return uploaded.id;
          if (state.status === 'rejected' || state.status === 'deleted') throw new Error(`${file.name} foi rejeitado pela análise de segurança.`);
          setFeedback(`A analisar ${file.name}…`);
          await new Promise((resolve) => window.setTimeout(resolve, 1000));
        }
        throw new Error(`A análise de ${file.name} está a demorar. Tenta enviar a candidatura novamente daqui a pouco.`);
      };
      setFeedback('A enviar os documentos…');
      const [identityMediaId, cvMediaId, ...certificateMediaIds] = await Promise.all([identity, cv, ...certificates].map(uploadAndWait));
      await window.ImpactaApi.submitUserVerification({
        identityMediaId, cvMediaId, certificateMediaIds,
        professionalUrl: form.elements.professionalUrl.value.trim()
      });
      this.verificationApplication = null;
      window.Toast?.success('Candidatura enviada. Podes acompanhar a análise nesta área.');
      await this._loadVerificationApplication(container);
    } catch (error) {
      setFeedback(error.message || 'Não foi possível enviar a candidatura.');
      window.Toast?.error(error.message || 'Não foi possível enviar a candidatura.');
      button.disabled = false;
      form.removeAttribute('aria-busy');
    }
  },

  _renderSocialLink(platform, value) {
    const raw = String(value || '').trim();
    if (!raw) return '';

    const labels = { linkedin: 'LinkedIn', github: 'GitHub', instagram: 'Instagram', whatsapp: 'WhatsApp' };
    let href = '';
    if (platform === 'whatsapp') {
      let phone = raw;
      if (/^https?:\/\//i.test(raw) || /^(?:wa\.me|api\.whatsapp\.com)\//i.test(raw)) {
        try {
          const parsed = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
          if (!['wa.me', 'www.wa.me', 'api.whatsapp.com'].includes(parsed.hostname.toLowerCase())) return '';
          phone = parsed.searchParams.get('phone') || parsed.pathname.split('/').filter(Boolean).pop() || '';
        } catch (_) { return ''; }
      }
      let digits = phone.replace(/\D/g, '');
      if (digits.length === 9) digits = `244${digits}`;
      else if (digits.length === 10 && digits.startsWith('0')) digits = `244${digits.slice(1)}`;
      if (digits.length < 11 || digits.length > 15) return '';
      href = `https://wa.me/${digits}`;
    } else {
      const hosts = {
        linkedin: ['linkedin.com', 'www.linkedin.com'],
        github: ['github.com', 'www.github.com'],
        instagram: ['instagram.com', 'www.instagram.com']
      };
      const bareHandle = raw.replace(/^@/, '').replace(/^\/+|\/+$/g, '');
      const supportedHost = /^(?:www\.)?(?:linkedin\.com|github\.com|instagram\.com)(?:\/|$)/i.test(raw);
      const candidate = /^https?:\/\//i.test(raw)
        ? raw
        : supportedHost
          ? `https://${raw}`
          : `https://${platform === 'linkedin' ? 'www.linkedin.com/in/' : `${platform}.com/`}${encodeURIComponent(bareHandle)}`;
      try {
        const parsed = new URL(candidate);
        if (parsed.protocol !== 'https:' || parsed.username || parsed.password || !hosts[platform]?.includes(parsed.hostname.toLowerCase())) return '';
        href = parsed.href;
      } catch (_) { return ''; }
    }

    const label = labels[platform];
    const safeHref = this._escapeHTML(href);
    const safeText = this._escapeHTML(raw);
    return `<a class="profile-social-pill" href="${safeHref}" target="_blank" rel="noopener noreferrer external" referrerpolicy="no-referrer" aria-label="Abrir ${label} (abre num novo separador)">${label} · ${safeText}<span class="profile-social-external" aria-hidden="true">↗</span></a>`;
  },

  _escapeHTML(value) {
    return String(value ?? '').replace(/[&<>"']/g, (character) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[character]);
  },

  _profileEmptyState(key) {
    const message = window.I18n ? window.I18n.t(key) : 'Ainda não há conteúdos para mostrar.';
    return '<div class="profile-empty-state"><p>' + this._escapeHTML(message) + '</p></div>';
  },

  _profilePosts() {
    const combined = [...(IMPACTA_DATA.posts || []), ...(IMPACTA_DATA.reels || [])];
    return [...new Map(combined.map((post) => [post.id, post])).values()];
  },

  _renderPostsGrid() {
    const user = this._getProfileUser();
    if (!user) return this._profileEmptyState('ui.profileEmptyPosts');
    const posts = this._profilePosts().filter((post) => post.userId === user.id && post.status !== 'deleted');
    if (!posts.length) return this._profileEmptyState('ui.profileEmptyPosts');
    return posts.map((post) => window.FeedModule._renderPost(post)).join('');
  },

  _renderVideosGrid() {
    const user = this._getProfileUser();
    const posts = this._profilePosts().filter((post) =>
      post.userId === user?.id && post.mediaType === 'video' && post.mediaUrl
    );
    return posts.length ? posts.map((post) => window.FeedModule._renderPost(post)).join('') : this._profileEmptyState('ui.profileEmptyVideos');
  },

  _renderResourcesList() {
    const user = this._getProfileUser();
    const posts = this._profilePosts().filter((post) =>
      post.userId === user?.id && (post.mediaType === 'file' || post.postType === 'resource')
    );
    return posts.length ? posts.map((post) => window.FeedModule._renderPost(post)).join('') : this._profileEmptyState('ui.profileEmptyResources');
  },

  _renderSavedPosts() {
    if (this.viewUserId) return this._profileEmptyState('ui.profileEmptySaved');
    const saved = IMPACTA_DATA.posts.filter((post) => post.saved);
    if (!saved.length) return this._profileEmptyState('ui.profileEmptySaved');
    return saved.map((post) => window.FeedModule._renderPost(post)).join('');
  },
};

