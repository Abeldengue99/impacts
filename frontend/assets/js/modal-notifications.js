(function () {
  'use strict';

  const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[character]);

  function ensureToastStyles() {
    if (document.getElementById('impacta-toast-modal-styles-v2')) return;
    const styles = document.createElement('style');
    styles.id = 'impacta-toast-modal-styles-v2';
    styles.textContent = `
      .impacta-toast-dialog { width: min(460px, calc(100vw - 32px)); max-width: 460px; max-height: min(80vh, 520px); margin: auto; padding: 0; overflow-y: auto; overscroll-behavior: contain; border: 1px solid rgba(91,75,219,.16); border-radius: 22px; color: #26234f; background: #fff; box-shadow: 0 24px 80px rgba(22,18,61,.24); font-family: var(--font-family, Inter, system-ui, sans-serif); }
      .impacta-toast-dialog::backdrop { background: rgba(28,25,61,.48); -webkit-backdrop-filter: blur(5px); backdrop-filter: blur(5px); }
      .impacta-toast-card { display: grid; grid-template-columns: 48px minmax(0,1fr) 36px; align-items: center; gap: 14px; padding: 22px; border-left: 4px solid var(--toast-accent,#5b4bdb); }
      .impacta-toast-icon { display: grid; width: 46px; height: 46px; place-items: center; border-radius: 15px; color: var(--toast-accent,#5b4bdb); background: var(--toast-tint,#f0edff); font-size: 25px; font-weight: 800; line-height: 1; }
      .impacta-toast-message { margin: 0; color: #26234f; font-size: 16px; font-weight: 650; line-height: 1.5; overflow-wrap: anywhere; }
      .impacta-toast-close { display: grid; width: 36px; height: 36px; place-items: center; border: 0; border-radius: 50%; color: #77758e; background: #f3f1fb; font: 500 24px/1 system-ui,sans-serif; cursor: pointer; }
      .impacta-toast-close:hover { color: #5145cf; background: #ebe8ff; }
      .impacta-toast-close:focus-visible { outline: 3px solid #7565f1; outline-offset: 2px; }
      @media(max-width:480px) { .impacta-toast-dialog { width: calc(100vw - 28px); border-radius: 20px; } .impacta-toast-card { grid-template-columns: 42px minmax(0,1fr) 34px; gap: 11px; padding: 18px 16px; } .impacta-toast-icon { width: 42px; height: 42px; border-radius: 13px; font-size: 23px; } .impacta-toast-message { font-size: 15px; } .impacta-toast-close { width: 34px; height: 34px; } }
    `;
    styles.textContent += `
      .modal-overlay.impacta-toast-overlay { position: fixed; inset: 0; z-index: 18000; display: flex; align-items: center; justify-content: center; box-sizing: border-box; padding: 16px; background: rgba(28,25,61,.48); -webkit-backdrop-filter: blur(5px); backdrop-filter: blur(5px); opacity: 0; visibility: hidden; pointer-events: none; transition: opacity .18s ease, visibility .18s ease; }
      .modal-overlay.impacta-toast-overlay.open { opacity: 1; visibility: visible; pointer-events: auto; }
      .modal-overlay.impacta-toast-overlay > .bottom-sheet.impacta-toast-sheet { position: relative; inset: auto; box-sizing: border-box; width: min(520px, calc(100vw - 32px)) !important; min-width: 0 !important; max-width: 520px !important; height: auto !important; min-height: 0 !important; max-height: min(80dvh, 520px) !important; flex: 0 1 auto !important; align-self: center; margin: auto !important; overflow-y: auto; padding: 24px; border: 1px solid rgba(91,75,219,.16); border-radius: 24px; color: #26234f; background: #fff; box-shadow: 0 24px 80px rgba(22,18,61,.24); font-family: var(--font-family, Inter, system-ui, sans-serif); opacity: 0; transform: translateY(8px) scale(.985); transition: opacity .18s ease, transform .18s ease; }
      .modal-overlay.impacta-toast-overlay.open .impacta-toast-sheet { opacity: 1; transform: translateY(0) scale(1); }
      .impacta-toast-sheet .impacta-toast-card { align-items: flex-start; padding: 0; border: 0; }
      .impacta-toast-copy { min-width: 0; }
      .impacta-toast-title { margin: 0 0 6px; color: #26234f; font: 800 18px/1.35 Manrope, Inter, system-ui, sans-serif; }
      .impacta-toast-sheet .impacta-toast-message { margin: 0; color: #65627a; font-size: 15px; font-weight: 550; line-height: 1.55; }
      @media(max-width:767px) { .modal-overlay.impacta-toast-overlay { align-items: flex-end; padding: 0; } .modal-overlay.impacta-toast-overlay > .bottom-sheet.impacta-toast-sheet { width: 100% !important; max-width: none !important; max-height: min(65dvh, 480px) !important; align-self: flex-end; margin: 0 !important; padding: 22px 20px calc(22px + env(safe-area-inset-bottom)); border-radius: 24px 24px 0 0; transform: translateY(16px); } .modal-overlay.impacta-toast-overlay.open .impacta-toast-sheet { transform: translateY(0); } }
      @media(max-width:480px) { .impacta-toast-title { font-size: 16px; } }
    `;
    document.head.appendChild(styles);
  }

  const Toast = {
    dialog: null,
    timer: null,
    returnFocus: null,
    escapeHandler: null,
    bodyHadModalOpen: false,

    show(message, type = 'info', duration = 4500) {
      this.close(false);
      ensureToastStyles();
      const appearance = {
        success: { icon: '✓', accent: '#10a879', tint: '#e7f8f0' },
        error: { icon: '×', accent: '#e54862', tint: '#fff0f2' },
        warning: { icon: '!', accent: '#d28b16', tint: '#fff6df' },
        info: { icon: 'i', accent: '#5b4bdb', tint: '#f0edff' }
      }[type] || { icon: 'i', accent: '#5b4bdb', tint: '#f0edff' };
      const source = String(message ?? '');
      const copy = window.I18n?.translateText ? window.I18n.translateText(source) : source;
      const dialog = document.createElement('div');
      dialog.className = 'modal-overlay impacta-toast-overlay';
      dialog.style.setProperty('--toast-accent', appearance.accent);
      dialog.style.setProperty('--toast-tint', appearance.tint);
      dialog.innerHTML = `<div class="impacta-toast-card"><span class="impacta-toast-icon" aria-hidden="true">${appearance.icon}</span><p class="impacta-toast-message"></p><button class="impacta-toast-close" type="button" aria-label="Fechar aviso">×</button></div>`;
      const title = ({ success: 'Conclu\u00eddo', error: 'N\u00e3o foi poss\u00edvel concluir', warning: 'Aten\u00e7\u00e3o', info: 'Aviso' })[type] || 'Aviso';
      dialog.innerHTML = `<section class="bottom-sheet impacta-toast-sheet" role="${type === 'error' || type === 'warning' ? 'alertdialog' : 'dialog'}" aria-modal="true" aria-labelledby="impacta-toast-title"><div class="bottom-sheet__handle"></div><div class="impacta-toast-card"><span class="impacta-toast-icon" aria-hidden="true">${appearance.icon}</span><div class="impacta-toast-copy"><h2 class="impacta-toast-title" id="impacta-toast-title"></h2><p class="impacta-toast-message"></p></div><button class="impacta-toast-close" type="button" aria-label="Fechar aviso">&times;</button></div></section>`;
      dialog.querySelector('.impacta-toast-title').textContent = window.I18n?.translateText?.(title) || title;
      dialog.querySelector('.impacta-toast-message').textContent = copy;
      document.body.appendChild(dialog);
      this.bodyHadModalOpen = document.body.classList.contains('modal-open');
      document.body.classList.add('modal-open');
      this.dialog = dialog;
      this.returnFocus = document.activeElement;
      dialog.querySelector('.impacta-toast-close').addEventListener('click', () => this.close());
      dialog.addEventListener('click', (event) => { if (event.target === dialog) this.close(); });
      this.escapeHandler = (event) => { if (event.key === 'Escape') this.close(); };
      document.addEventListener('keydown', this.escapeHandler);
      requestAnimationFrame(() => {
        dialog.classList.add('open');
        dialog.querySelector('.impacta-toast-close')?.focus({ preventScroll: true });
      });
      const delay = Number.isFinite(Number(duration)) ? Math.max(1200, Number(duration)) : 4500;
      this.timer = window.setTimeout(() => this.close(), delay);
    },

    close(restoreFocus = true) {
      if (this.timer) window.clearTimeout(this.timer);
      this.timer = null;
      const dialog = this.dialog;
      this.dialog = null;
      dialog?.remove();
      if (this.escapeHandler) document.removeEventListener('keydown', this.escapeHandler);
      this.escapeHandler = null;
      const anotherModalOpen = document.querySelector('.modal-overlay.open:not(.impacta-toast-overlay), dialog[open]');
      if (!this.bodyHadModalOpen && !anotherModalOpen) document.body.classList.remove('modal-open');
      this.bodyHadModalOpen = false;
      const target = this.returnFocus;
      this.returnFocus = null;
      if (restoreFocus && target?.isConnected) requestAnimationFrame(() => target.focus?.({ preventScroll: true }));
    },

    success(message, duration) { this.show(message, 'success', duration); },
    error(message, duration) { this.show(message, 'error', duration); },
    warning(message, duration) { this.show(message, 'warning', duration); },
    info(message, duration) { this.show(message, 'info', duration); }
  };

  const Dialogs = {
    overlay: null,
    resolveCurrent: null,
    escapeHandler: null,

    open({ title, message = '', fields = [], confirmLabel = 'Continuar', cancelLabel = 'Cancelar', danger = false, stickyActions = true } = {}) {
      this.close(null);
      const controls = fields.map((field) => {
        const name = escapeHtml(field.name);
        const label = escapeHtml(field.label || '');
        const placeholder = escapeHtml(field.placeholder || '');
        const value = escapeHtml(field.value ?? '');
        const required = field.required ? ' required' : '';
        const maxLength = Number.isInteger(field.maxLength) ? ` maxlength="${field.maxLength}"` : '';
        if (field.type === 'select') {
          const options = (field.options || []).map((option) =>
            `<option value="${escapeHtml(option.value)}">${escapeHtml(option.label)}</option>`
          ).join('');
          return `<label class="impacta-dialog-field"><span>${label}</span><select name="${name}"${required}>${options}</select></label>`;
        }
        if (field.type === 'textarea') {
          return `<label class="impacta-dialog-field"><span>${label}</span><textarea name="${name}" rows="${Number(field.rows) || 4}" placeholder="${placeholder}"${maxLength}${required}>${value}</textarea></label>`;
        }
        return `<label class="impacta-dialog-field"><span>${label}</span><input name="${name}" type="${escapeHtml(field.type || 'text')}" placeholder="${placeholder}" value="${value}"${maxLength}${required}></label>`;
      }).join('');
      const overlay = document.createElement('div');
      overlay.className = 'modal-overlay impacta-dialog-overlay';
      overlay.innerHTML = `<form class="bottom-sheet impacta-dialog-sheet${stickyActions ? '' : ' impacta-dialog-sheet--inline-actions'}" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}">
        <div class="bottom-sheet__handle"></div>
        <header class="impacta-dialog-header"><div><h2>${escapeHtml(title)}</h2>${message ? `<p>${escapeHtml(message)}</p>` : ''}</div><button type="button" class="filter-panel__close" data-dialog-close aria-label="Fechar">×</button></header>
        ${controls ? `<div class="impacta-dialog-fields">${controls}</div>` : ''}
        <footer class="impacta-dialog-actions"><button type="button" class="btn btn--outline" data-dialog-close>${escapeHtml(cancelLabel)}</button><button type="submit" class="btn ${danger ? 'btn--danger' : 'btn--primary'}">${escapeHtml(confirmLabel)}</button></footer>
      </form>`;
      document.body.appendChild(overlay);
      document.body.classList.add('modal-open');
      this.overlay = overlay;
      requestAnimationFrame(() => overlay.classList.add('open'));
      return new Promise((resolve) => {
        this.resolveCurrent = resolve;
        const finish = (result) => this.close(result);
        const form = overlay.querySelector('form');
        form.addEventListener('submit', (event) => {
          event.preventDefault();
          const values = {};
          fields.forEach((field) => { values[field.name] = form.elements[field.name]?.value ?? ''; });
          finish(values);
        });
        overlay.addEventListener('click', (event) => {
          if (event.target === overlay || event.target.closest('[data-dialog-close]')) finish(null);
        });
        this.escapeHandler = (event) => { if (event.key === 'Escape') finish(null); };
        document.addEventListener('keydown', this.escapeHandler);
        window.setTimeout(() => form.querySelector('input,textarea,select,button[type="submit"]')?.focus(), 80);
      });
    },

    async confirm(title, message, options = {}) {
      const result = await this.open({ title, message, confirmLabel: options.confirmLabel || 'Confirmar', cancelLabel: options.cancelLabel || 'Cancelar', danger: Boolean(options.danger) });
      return result !== null;
    },

    async prompt(title, message, field = {}) {
      const result = await this.open({
        title, message,
        fields: [{ name: 'value', label: field.label || '', placeholder: field.placeholder || '', value: field.value ?? '', type: field.type || 'text', maxLength: field.maxLength, rows: field.rows || 3, required: Boolean(field.required) }],
        confirmLabel: field.confirmLabel || 'Guardar'
      });
      return result ? result.value : null;
    },

    close(result) {
      if (!this.overlay) return;
      const overlay = this.overlay;
      this.overlay = null;
      overlay.remove();
      document.body.classList.remove('modal-open');
      if (this.escapeHandler) document.removeEventListener('keydown', this.escapeHandler);
      this.escapeHandler = null;
      const resolve = this.resolveCurrent;
      this.resolveCurrent = null;
      resolve?.(result);
    }
  };

  if (!window.Toast) window.Toast = Toast;
  if (!window.ImpactaDialogs) window.ImpactaDialogs = Dialogs;
  window.ImpactaNotifications = window.Toast;
  window.ImpactaValidateForm = (form) => {
    if (!form?.checkValidity || form.checkValidity()) return true;
    const field = [...(form.elements || [])].find((item) => item.willValidate && !item.validity?.valid);
    if (!field) {
      window.Toast?.warning('Verifica os campos obrigatórios antes de continuar.');
      return false;
    }
    const label = field.labels?.[0]?.textContent?.replace(/\s+/g, ' ').trim()
      || field.getAttribute('aria-label') || field.name || 'este campo';
    const validity = field.validity || {};
    let message = `Verifica o campo “${label}”.`;
    if (validity.valueMissing) message = `Preenche o campo “${label}”.`;
    else if (validity.typeMismatch && field.type === 'email') message = 'Introduz um endereço de email válido.';
    else if (validity.typeMismatch && field.type === 'url') message = 'Introduz uma ligação válida.';
    else if (validity.tooShort) message = `O campo “${label}” precisa de mais caracteres.`;
    else if (validity.tooLong) message = `O campo “${label}” ultrapassa o limite permitido.`;
    else if (validity.rangeUnderflow || validity.rangeOverflow || validity.stepMismatch || validity.badInput) message = `Escolhe um valor válido para “${label}”.`;
    field.focus?.();
    window.Toast?.warning(message);
    return false;
  };
})();
