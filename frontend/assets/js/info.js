/* Páginas informativas até à publicação dos documentos legais aprovados. */
(function () {
  'use strict';
  window.ImpactaInfoModule = {
    render() {
      const t = (key) => window.I18n?.t(`info.${key}`) || key;
      const items = [
        { key: 'privacy', icon: '<path d="M12 3 5 6v5c0 4.7 3 8 7 10 4-2 7-5.3 7-10V6l-7-3Z"/><path d="m9 12 2 2 4-4"/>' },
        { key: 'terms', icon: '<path d="M7 3h7l5 5v13H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z"/><path d="M14 3v6h6M9 13h6M9 17h6"/>' },
        { key: 'cookies', icon: '<path d="M20 13a8 8 0 1 1-9-9 5 5 0 0 0 9 9Z"/><path d="M9 12h.01M12 16h.01M7 8h.01M16 8h.01"/>' },
        { key: 'help', icon: '<circle cx="12" cy="12" r="9"/><path d="M9.6 9a2.5 2.5 0 1 1 4.6 1.3c-.8 1.1-2.2 1.3-2.2 3M12 17h.01"/>' }
      ];
      return `<div class="modal-overlay impacta-info-overlay" id="info-modal" aria-hidden="true">
        <section class="bottom-sheet impacta-info-sheet" role="dialog" aria-modal="true" aria-labelledby="impacta-info-title" aria-describedby="impacta-info-subtitle" tabindex="-1">
          <div class="bottom-sheet__handle" aria-hidden="true"></div>
          <div class="impacta-info-sheet__top">
            <p class="impacta-info-sheet__eyebrow"><span aria-hidden="true"></span> IMPACTAAO</p>
            <button class="impacta-info-sheet__close" type="button" data-info-close aria-label="${t('close')}">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m18 6-12 12M6 6l12 12"/></svg>
              <span class="visually-hidden" data-i18n="info.close">${t('close')}</span>
            </button>
          </div>
          <header class="impacta-info-sheet__header">
            <h2 id="impacta-info-title" data-i18n="info.title">${t('title')}</h2>
            <p id="impacta-info-subtitle" data-i18n="info.subtitle">${t('subtitle')}</p>
          </header>
          <div class="impacta-info-grid">
            ${items.map(({ key, icon }) => `<article class="impacta-info-card">
              <div class="impacta-info-card__heading">
                <span class="impacta-info-card__icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${icon}</svg></span>
                <div><h3 data-i18n="info.${key}Title">${t(`${key}Title`)}</h3><span class="impacta-info-card__status" data-i18n="info.preparingLabel">${t('preparingLabel')}</span></div>
              </div>
              <p data-i18n="info.preparation">${t('preparation')}</p>
            </article>`).join('')}
          </div>
        </section>
      </div>`;
    }
  };
})();
