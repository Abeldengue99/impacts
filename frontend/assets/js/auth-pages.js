(function () {
  'use strict';

  const page = document.body.dataset.authPage;
  const signup = page === 'signup';
  const recovery = page === 'forgot-password';
  const t = (key) => window.I18n.t(`auth.${key}`);
  let twoFactorRequired = false;

  function updateLanguage() {
    document.querySelectorAll('[data-auth-copy]').forEach((el) => {
      const key = el.dataset.authCopy;
      let translationKey = key;
      if (key.startsWith('benefit')) translationKey = key;
      const value = t(translationKey);
      if (value) el.textContent = value;
    });
    document.querySelectorAll('[data-auth-placeholder]').forEach((el) => {
      el.placeholder = t(el.dataset.authPlaceholder);
    });
    document.querySelectorAll('[data-auth-option]').forEach((el) => {
      el.textContent = t(el.dataset.authOption);
    });
    document.querySelectorAll('[data-toggle-password]').forEach((button) => {
      const input = document.getElementById(button.dataset.togglePassword);
      const label = input?.type === 'text' ? t('hidePassword') : t('showPassword');
      button.setAttribute('aria-label', label);
      button.title = label;
    });
    const picker = document.getElementById('language-picker');
    if (picker) {
      picker.value = window.I18n.currentLang;
      picker.setAttribute('aria-label', t('language'));
    }
    document.documentElement.lang = window.I18n.currentLang;
    const titleKey = signup ? 'signupPageTitle' : recovery ? 'forgotPageTitle' : 'loginPageTitle';
    document.title = `${t(titleKey)} | Impactaao`;
    const description = document.querySelector('meta[name="description"]');
    if (description) description.content = t(recovery ? 'forgotMetaDescription' : 'metaDescription');
    const illustration = document.querySelector('.auth-illustration');
    if (illustration) illustration.alt = t('illustrationAlt');
    const year = document.getElementById('current-year');
    if (year) year.textContent = new Date().getFullYear();
  }

  function showStatus(message, kind = 'info') {
    const toast = window.Toast;
    const show = toast?.[kind] || toast?.info;
    if (typeof show === 'function') show.call(toast, message);
  }

  function apiError(error) {
    const status = Number(error?.status || 0);
    if (status === 0) return t('connectionUnavailable');
    if (status === 401) return t('loginInvalid');
    if (status === 409) return t('accountConflict');
    if (status === 429) return t('tooManyRequests');
    if (status === 503) return t('emailServiceUnavailable');
    if (status === 400) return t('invalidAuthForm');
    return t('serviceUnavailable');
  }

  document.getElementById('language-picker')?.addEventListener('change', (event) => {
    window.I18n.setLanguage(event.target.value);
  });

  document.querySelectorAll('[data-toggle-password]').forEach((button) => {
    button.addEventListener('click', () => {
      const input = document.getElementById(button.dataset.togglePassword);
      if (!input) return;
      input.type = input.type === 'password' ? 'text' : 'password';
      updateLanguage();
      input.focus();
    });
  });

  document.getElementById('signup-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    if (!window.ImpactaValidateForm(form)) return;
    const password = form.elements.namedItem('password').value;
    const confirmPassword = form.elements.namedItem('confirmPassword').value;
    if (password !== confirmPassword) {
      showStatus(t('passwordMismatch'), 'error');
      form.elements.namedItem('confirmPassword').focus();
      return;
    }
    const button = form.querySelector('[type="submit"]');
    if (button) button.disabled = true;
    try {
      const result = await window.ImpactaApi.signup({
        displayName: form.elements.namedItem('displayName').value,
        handle: form.elements.namedItem('handle').value,
        email: form.elements.namedItem('email').value,
        accountType: form.elements.namedItem('accountType').value,
        address: form.elements.namedItem('address').value,
        password,
        terms: Boolean(form.elements.namedItem('terms')?.checked)
      });
      const submittedEmail = String(form.elements.namedItem('email')?.value || '').trim();
      form.reset();
      showStatus(result.emailSent === false ? t('signupEmailUnavailable') : (result.message || t('signupSubmitted')), result.emailSent === false ? 'error' : 'success');
      const resendHelp = document.getElementById('resend-verification-help');
      if (resendHelp) resendHelp.hidden = result.emailSent !== false;
      const resendForm = document.getElementById('resend-verification-form');
      if (resendForm && result.emailSent === false) {
        resendForm.hidden = false;
        resendForm.elements.namedItem('email').value = submittedEmail;
      }
    } catch (error) {
      showStatus(apiError(error), 'error');
    } finally {
      if (button) button.disabled = false;
    }
  });

  document.getElementById('resend-verification-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    if (!window.ImpactaValidateForm(form)) return;
    const button = form.querySelector('[type="submit"]');
    if (button) button.disabled = true;
    try {
      const result = await window.ImpactaApi.resendVerification(form.elements.namedItem('email').value);
      form.reset();
      showStatus(t('verificationResent'), 'success');
    } catch (error) {
      showStatus(apiError(error), 'error');
    } finally {
      if (button) button.disabled = false;
    }
  });

  document.getElementById('resend-verification-toggle')?.addEventListener('click', () => {
    const form = document.getElementById('resend-verification-form');
    if (!form) return;
    form.hidden = false;
    const help = document.getElementById('resend-verification-help');
    if (help) help.hidden = false;
    const email = document.querySelector('#signup-form [name="email"]')?.value || '';
    if (email && !form.elements.namedItem('email').value) form.elements.namedItem('email').value = email;
    form.elements.namedItem('email').focus();
  });

  document.getElementById('login-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    if (!window.ImpactaValidateForm(form)) return;
    const button = form.querySelector('[type="submit"]');
    const originalLabel = button?.innerHTML;
    if (button) {
      button.disabled = true;
      button.setAttribute('aria-busy', 'true');
    }
    try {
      const result = await window.ImpactaApi.login(
        form.elements.namedItem('email').value,
        form.elements.namedItem('password').value,
        Boolean(form.elements.namedItem('remember')?.checked)
      );
      if (result?.twoFactorRequired) {
        twoFactorRequired = true;
        form.reset();
        form.hidden = true;
        document.getElementById('login-two-factor-form').hidden = false;
        document.querySelector('.auth-switch')?.setAttribute('hidden', '');
        document.getElementById('login-two-factor-code')?.focus();
        showStatus('Confirma a tua identidade com o código da aplicação autenticadora.', 'info');
        return;
      }
      await finishLogin();
    } catch (error) {
      showStatus(apiError(error), 'error');
    } finally {
      if (button && document.body.dataset.authPage === 'login') {
        button.disabled = false;
        button.removeAttribute('aria-busy');
        if (originalLabel) button.innerHTML = originalLabel;
      }
    }
  });

  async function finishLogin() {
      let destination = 'community.html';
      try {
        destination = sessionStorage.getItem('impacta.returnAfterLogin') || destination;
        sessionStorage.removeItem('impacta.returnAfterLogin');
      } catch (_) {}
      window.location.replace(destination);
  }

  document.getElementById('login-two-factor-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const input = form.elements.namedItem('code');
    const code = input.value.trim();
    if (!code) { showStatus('Introduz o código actual do autenticador ou um código de recuperação.', 'error'); return; }
    const button = form.querySelector('[type="submit"]');
    if (button) button.disabled = true;
    try {
      const result = await window.ImpactaApi.verifyTwoFactorLogin(code);
      if (!result?.user) throw new Error('Não foi possível confirmar a autenticação.');
      form.reset();
      await finishLogin();
    } catch (error) {
      showStatus(error.message || apiError(error), 'error');
      input.select();
    } finally {
      if (button) button.disabled = false;
    }
  });

  document.getElementById('login-two-factor-cancel')?.addEventListener('click', async () => {
    try { await window.ImpactaApi.cancelTwoFactorLogin(); } catch (_) { /* A sessão de autenticação expira automaticamente. */ }
    twoFactorRequired = false;
    const form = document.getElementById('login-two-factor-form');
    if (form) { form.hidden = true; form.reset(); }
    document.getElementById('login-form').hidden = false;
    document.querySelector('.auth-switch')?.removeAttribute('hidden');
    const status = document.getElementById('login-two-factor-status');
    if (status) status.hidden = true;
    document.getElementById('login-password')?.focus();
  });

  document.getElementById('forgot-password-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    if (!window.ImpactaValidateForm(form)) return;
    const button = form.querySelector('[type="submit"]');
    if (button) button.disabled = true;
    try {
      const result = await window.ImpactaApi.requestPasswordReset(form.elements.namedItem('email').value);
      form.reset();
      showStatus(t('forgotSubmitted'), 'success');
    } catch (error) {
      showStatus(apiError(error), 'error');
    } finally {
      if (button) button.disabled = false;
    }
  });

  window.addEventListener('impacta:langchange', updateLanguage);
  updateLanguage();
})();
