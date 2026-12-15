/* ============================================================
   IMPACTA — Reels Module (TikTok-style)
   ============================================================ */

window.ReelsModule = {

  currentIndex: 0,

  render() {
    return `
      <div class="reels-container" id="reels-container">
        ${IMPACTA_DATA.reels.map((reel, i) => this._renderReel(reel, i)).join('')}
      </div>
    `;
  },

  afterRender(container) {
    const reelsEl = container.querySelector('#reels-container') || document.getElementById('reels-container');
    if (!reelsEl) return;

    // Interacção com os separadores.
    container.querySelectorAll('.reels-tab').forEach(tab => {
      tab.addEventListener('click', () => {
        container.querySelectorAll('.reels-tab').forEach(t => t.classList.remove('active'));
        tab.classList.add('active');
      });
    });

    // Gostar, guardar ou seguir.
    reelsEl.addEventListener('click', (e) => {
      const likeBtn = e.target.closest('.reel-action--like');
      if (likeBtn) {
        likeBtn.classList.toggle('liked');
        const countEl = likeBtn.querySelector('span');
        if (countEl) {
          const idx = parseInt(likeBtn.dataset.reelIdx || '0');
          const reel = IMPACTA_DATA.reels[idx];
          if (reel) {
            const isLiked = likeBtn.classList.contains('liked');
            likeBtn.querySelector('svg').outerHTML = isLiked ? ICONS.heartFill : ICONS.heart;
          }
        }
      }

      const followBtn = e.target.closest('.reel-follow-btn');
      if (followBtn) {
        const isFollowing = followBtn.classList.toggle('following');
        followBtn.textContent = isFollowing ? 'Following' : 'Follow';
      }

      const bookmarkBtn = e.target.closest('.reel-action--bookmark');
      if (bookmarkBtn) {
        bookmarkBtn.classList.toggle('saved');
      }

      const downloadBtn = e.target.closest('.reel-action--download');
      if (downloadBtn) {
        const caption = downloadBtn.dataset.reelCaption || 'Reel Educativo';
        const id = downloadBtn.dataset.reelId || 'reel';
        if (window.ImpactaDownload) {
          window.ImpactaDownload.downloadVideo(`impacta_reel_${id}.mp4`, caption);
        }
      }
    });
  },

  _renderReel(reel, index) {
    // Cria o fundo em gradiente a partir da cor definida para o vídeo.
    const gradients = [
      'linear-gradient(180deg, #1A1040 0%, #0D0820 100%)',
      'linear-gradient(180deg, #0D2A1A 0%, #051008 100%)',
      'linear-gradient(180deg, #1A0D2A 0%, #0A0514 100%)',
    ];

    return `
      <div class="reel-item" style="background: ${gradients[index % gradients.length]}">
        <!-- Fundo em gradiente e silhueta da pessoa. -->
        <div class="reel-video-preview" style="background: ${gradients[index % gradients.length]}">
          <div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;opacity:0.15;">
            <div style="font-size:180px;line-height:1;user-select:none;">👤</div>
          </div>
          <!-- Sobreposição em gradiente. -->
          <div style="position:absolute;inset:0;background:linear-gradient(to bottom,rgba(0,0,0,0.3) 0%,transparent 35%,transparent 50%,rgba(0,0,0,0.7) 100%);"></div>
        </div>

        <!-- Etiqueta da categoria. -->
        <div class="reel-category-tag">${reel.category}</div>

        <!-- Separadores sobre o conteúdo. -->
        <div class="reels-tabs">
            <div class="reels-tab ${index === 0 ? 'active' : ''}">${window.I18n?.t('tabs.forYou') || 'Para ti'}</div>
            <div class="reels-tab ${index !== 0 ? 'active' : ''}">${window.I18n?.t('tabs.following') || 'A seguir'}</div>
        </div>

        <!-- Sobreposição inferior. -->
        <div class="reel-overlay">
          <div class="reel-info">
            <div class="reel-user-row">
              <div class="avatar avatar--sm" style="border: 2px solid rgba(255,255,255,0.6); background:linear-gradient(135deg,var(--color-primary),var(--color-accent));">
                <div class="avatar-placeholder" style="font-size:12px;">${reel.userInitials}</div>
              </div>
              <span class="reel-username">${reel.userName}</span>
              ${reel.verified ? `<span style="color:var(--color-accent-soft);font-size:12px;">✓</span>` : ''}
              <button class="reel-follow-btn ${reel.following ? 'following' : ''}" aria-label="${window.I18n?.t('ui.follow') || 'Seguir'} ${reel.userName}">
                ${reel.following ? (window.I18n?.t('ui.following') || 'A seguir') : (window.I18n?.t('ui.follow') || 'Seguir')}
              </button>
            </div>

            <p class="reel-caption">${reel.caption}</p>

            <div class="reel-hashtags">
              ${reel.hashtags.map(h => `<span class="reel-hashtag">${h}</span>`).join('')}
            </div>

            <div class="reel-sound">
              ${ICONS.music}
              <span>${reel.sound}</span>
            </div>
          </div>

          <!-- Acções laterais. -->
          <div class="reel-actions">
            <div class="reel-action reel-action--like" data-reel-idx="${index}" aria-label="${window.I18n?.t('ui.like') || 'Gostar'}">
              ${ICONS.heart}
              <span>${reel.likes}</span>
            </div>
            <div class="reel-action" aria-label="${window.I18n?.t('ui.comment') || 'Comentar'}">
              ${ICONS.comment}
              <span>${reel.comments}</span>
            </div>
            <div class="reel-action reel-action--bookmark" aria-label="${window.I18n?.t('ui.save') || 'Guardar'}">
              ${ICONS.bookmark}
              <span>${reel.bookmarks}</span>
            </div>
            <div class="reel-action" aria-label="${window.I18n?.t('ui.share') || 'Partilhar'}">
              ${ICONS.share}
              <span>${reel.shares}</span>
            </div>
            <div class="reel-action reel-action--download" data-reel-id="${reel.id}" data-reel-caption="${reel.caption}" aria-label="${window.I18n?.t('ui.downloadVideo') || 'Transferir vídeo'}">
              ${ICONS.download}
              <span>${window.I18n?.t('ui.download') || 'Transferir'}</span>
            </div>
          </div>
        </div>
      </div>
    `;
  },
};

