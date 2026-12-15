(function () {
  'use strict';

  const action = document.body.dataset.authAction;
  const token = new URLSearchParams(window.location.hash.slice(1)).get('token')
    || new URLSearchParams(window.location.search).get('token') || '';
  const t = (key) => window.I18n?.t(`auth.${key}`) || key;

  function updateLanguage() {
    document.querySelectorAll('[data-auth-copy]').forEach((element) => {
      const value = t(element.dataset.authCopy);
      if (value) element.textContent = value;
    });
    const picker = document.getElementById('language-picker');
    if (picker) picker.value = window.I18n.currentLang;
    document.documentElement.lang = window.I18n.currentLang;
    document.title = `${t(action === 'verify' ? 'verificationTitle' : 'resetTitle')} | Impactaao`;
    if (action === 'verify') {
      const pending = document.getElementById('verification-message');
      if (pending) pending.textContent = t(token ? 'verificationSetupIntro' : 'verificationLinkRequired');
    }
    const year = document.getElementById('current-year');
    if (year) year.textContent = String(new Date().getFullYear());
  }

  function setStatus(_element, message, kind = 'info') {
    const toast = window.Toast;
    const show = toast?.[kind] || toast?.info;
    if (typeof show === 'function') show.call(toast, message);
  }

  function clearOneTimeTokenFromAddress() {
    if (!window.history?.replaceState) return;
    const cleanUrl = new URL(window.location.href);
    cleanUrl.hash = '';
    cleanUrl.searchParams.delete('token');
    window.history.replaceState({}, '', `${cleanUrl.pathname}${cleanUrl.search}`);
  }

  document.getElementById('language-picker')?.addEventListener('change', (event) => {
    window.I18n.setLanguage(event.target.value);
  });

  if (action === 'verify') {
    const status = document.getElementById('verification-status');
    const pending = document.getElementById('verification-message');
    const form = document.getElementById('verification-code-form');
    const resendLink = document.getElementById('verification-resend-link');
    const showVerificationError = (error) => {
      const message = error.status === 0 || error.status >= 500 ? t('verificationUnavailable')
        : error.status === 429 ? t('tooManyRequests') : t('verificationFailure');
      setStatus(status, message, 'error');
      if (error.status === 400 && resendLink) resendLink.hidden = false;
    };
    const confirmEmail = async (value, sourceForm) => {
      const password = sourceForm?.elements.namedItem('password')?.value || '';
      if (password !== sourceForm?.elements.namedItem('confirmPassword')?.value) {
        setStatus(status, t('passwordMismatch'), 'error');
        return;
      }
      const button = sourceForm?.querySelector('[type="submit"]');
      if (button) button.disabled = true;
      if (status) status.hidden = true;
      try {
        await window.ImpactaApi.verifyEmail(value, password);
        sourceForm?.reset();
        if (pending) pending.hidden = true;
        if (form) form.hidden = true;
        setStatus(status, t('verificationSuccess'), 'success');
        clearOneTimeTokenFromAddress();
      } catch (error) {
        showVerificationError(error);
      } finally {
        if (button && !form?.hidden) button.disabled = false;
      }
    };
    if (token) {
      if (pending) pending.textContent = t('verificationSetupIntro');
      if (form) form.hidden = false;
    } else {
      if (pending) pending.textContent = t('verificationLinkRequired');
      setStatus(status, t('verificationLinkRequired'), 'info');
      if (resendLink) resendLink.hidden = false;
    }
    form?.addEventListener('submit', (event) => {
      event.preventDefault();
      if (!window.ImpactaValidateForm(form)) return;
      if (token) void confirmEmail(token, form);
    });
  }

  const resetForm = document.getElementById('reset-password-form');
  if (action === 'reset' && !token) {
    if (resetForm) resetForm.hidden = true;
    setStatus(document.getElementById('reset-password-status'), t('resetMissingToken'), 'error');
    const requestLink = document.getElementById('reset-password-new-link');
    if (requestLink) requestLink.hidden = false;
  }

  resetForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    if (!window.ImpactaValidateForm(form)) return;
    const password = form.elements.namedItem('password').value;
    if (password !== form.elements.namedItem('confirmPassword').value) {
      setStatus(document.getElementById('reset-password-status'), t('passwordMismatch'), 'error');
      return;
    }
    const button = form.querySelector('[type="submit"]');
    if (button) button.disabled = true;
    try {
      await window.ImpactaApi.resetPassword(token, password);
      form.reset();
      form.hidden = true;
      setStatus(document.getElementById('reset-password-status'), t('resetSuccess'), 'success');
      clearOneTimeTokenFromAddress();
    } catch (error) {
      const message = error.status === 0 || error.status >= 500 ? t('resetUnavailable')
        : error.status === 429 ? t('tooManyRequests') : t('resetFailure');
      setStatus(document.getElementById('reset-password-status'), message, 'error');
      if (error.status === 400) {
        form.hidden = true;
        const requestLink = document.getElementById('reset-password-new-link');
        if (requestLink) requestLink.hidden = false;
      }
    } finally {
      if (button && !form.hidden) button.disabled = false;
    }
  });

  window.addEventListener('impacta:langchange', updateLanguage);
  updateLanguage();
})();
