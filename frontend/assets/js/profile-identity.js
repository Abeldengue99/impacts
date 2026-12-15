(function () {
  'use strict';
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const norm = (node) => (node?.textContent || '').replace(/\s+/g, ' ').trim();
  const state = { identityLabel: '', profileId: 'me', founder: false, saving: false };
  const slides = [];

  function apiBase() {
    if (window.ImpactaApi?.base) return String(window.ImpactaApi.base).replace(/\/$/, '');
    const config = window.ImpactaConfig || window.impactaConfig || {};
    const appMount = window.location.pathname.split('/frontend/')[0].replace(/\/$/, '');
    const sameOriginApiBase = `${window.location.origin}${appMount}/api`;
    return String(config.API_BASE_URL || config.API_URL || config.apiBaseUrl || config.apiUrl || window.IMPACTA_API_URL || sameOriginApiBase).replace(/\/$/, '');
  }

  function headers(json = false) {
    const result = { Accept: 'application/json' };
    if (json) result['Content-Type'] = 'application/json';
    try {
      // A API autentica o pedido através do cookie de sessão HttpOnly.
    } catch (_) { /* O armazenamento pode estar desactivado no navegador. */ }
    return result;
  }

  function discoverProfileId() {
    const app = window.ImpactaApp || {};
    if ($('#settings-modal.open')) return 'me';
    // data-user-id também aparece em publicações e comentários; usar o primeiro
    // desses elementos pode confundir o autor da publicação com o perfil aberto.
    const markedProfile = $('[data-profile-user-id]');
    return markedProfile?.dataset.profileUserId
      || app.currentProfile?.id || app.state?.profile?.id || app.currentUser?.id || 'me';
  }

  function getSettingsArea() {
    const heading = $$('h1,h2,h3,h4,div,span').find((node) => /dados de estudo e trabalho/i.test(norm(node)));
    if (!heading) return null;
    let section = heading.parentElement;
    for (let depth = 0; section && depth < 7; depth += 1, section = section.parentElement) {
      if (Array.from(section.querySelectorAll('button,[role="button"]')).some((button) => /\boutro\b/i.test(norm(button)))) return section;
    }
    return heading.parentElement;
  }

  function otherButton(area) {
    return area && Array.from(area.querySelectorAll('button,[role="button"]')).find((button) => /\boutro\b/i.test(norm(button)));
  }

  function otherSelected(button) {
    if (!button) return false;
    const app = window.ImpactaApp || {};
    const selectedText = window.getComputedStyle(button).color;
    return button.getAttribute('aria-pressed') === 'true'
      || button.getAttribute('aria-selected') === 'true'
      || /active|selected|is-active/i.test(button.className || '')
      || /255,\s*255,\s*255/.test(selectedText)
      || app.currentUser?.accountType === 'other'
      || app.currentUser?.account_type === 'other';
  }

  function ensureIdentityEditor(area) {
    if (!area) return null;
    let editor = $('.profile-identity-editor', area);
    if (editor) return editor;
    editor = document.createElement('div');
    editor.className = 'profile-identity-editor';
    editor.hidden = true;
    editor.innerHTML = '<label for="profileIdentityLabel">Como te identificas?</label><input id="profileIdentityLabel" type="text" maxlength="80" autocomplete="organization-title" placeholder="Ex.: Empreendedor, designer, profissional de saúde"><div class="profile-identity-editor-foot"><span>Esta descrição aparecerá no teu perfil.</span><output aria-live="polite">0/80</output></div><p class="profile-identity-status" aria-live="polite"></p>';
    const button = otherButton(area);
    const row = button?.parentElement;
    if (row && row !== area) row.insertAdjacentElement('afterend', editor);
    else area.append(editor);
    const input = $('#profileIdentityLabel', editor);
    input.addEventListener('input', () => { $('output', editor).textContent = `${input.value.length}/80`; });
    return editor;
  }

  function syncEditor() {
    const area = getSettingsArea();
    const button = otherButton(area);
    const editor = ensureIdentityEditor(area);
    if (!editor) return;
    editor.hidden = !otherSelected(button);
    const input = $('#profileIdentityLabel', editor);
    if (input && !input.dataset.loaded) {
      input.value = state.identityLabel;
      $('output', editor).textContent = `${input.value.length}/80`;
      input.dataset.loaded = 'true';
    }
  }

  function findProfileBlock() {
    const app = window.ImpactaApp || {};
    const markedBlock = $('[data-profile-user-id]');
    if (markedBlock) return markedBlock;
    const ownProfile = !state.profileId || state.profileId === 'me' || state.profileId === app.currentUser?.id;
    const expected = app.currentProfile?.display_name || app.currentProfile?.displayName
      || app.state?.profile?.display_name || (ownProfile ? app.currentUser?.display_name || app.currentUser?.displayName : '');
    const names = $$('h1,h2,h3,h4,strong');
    const name = names.find((node) => expected && norm(node) === expected);
    if (!name) return null;
    let block = name.parentElement;
    for (let depth = 0; block && depth < 7; depth += 1, block = block.parentElement) {
      if (/Membro da comunidade|Fundador do Impacta(?:ao)?/i.test(block.textContent || '') || block.hasAttribute('data-profile-user-id')) return block;
    }
    return name.parentElement;
  }

  function applyProfileLabel() {
    const block = findProfileBlock();
    if (!block) return;
    const isAbel = state.founder;
    const label = isAbel ? 'Fundador do Impactaao' : state.identityLabel;
    const exact = $$('span,p,div', block).find((node) => /^(Membro da comunidade|Fundador do Impacta(?:ao)?)$/i.test(norm(node)));
    if (!label) {
      if (exact) exact.remove();
      return;
    }
    if (exact) {
      if (norm(exact) !== label) exact.textContent = label;
      exact.classList.add('profile-identity-label');
      return;
    }
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    let textNode;
    while ((textNode = walker.nextNode())) {
      if (/Membro da comunidade|Fundador do Impacta(?:ao)?/i.test(textNode.nodeValue || '')) {
        textNode.nodeValue = textNode.nodeValue.replace(/Membro da comunidade|Fundador do Impacta(?:ao)?/gi, label);
        return;
      }
    }
  }

  async function loadIdentity() {
    state.profileId = discoverProfileId();
    try {
      const response = await fetch(`${apiBase()}/profile/${encodeURIComponent(state.profileId)}/identity`, { headers: headers(), credentials: 'include' });
      if (!response.ok) return;
      const result = await response.json();
      state.founder = Boolean(result.isFounder);
      const returnedLabel = String(result.identityLabel || '').trim();
      state.identityLabel = state.founder
        ? 'Fundador do Impactaao'
        : (/^Fundador do Impacta(?:ao)?$/i.test(returnedLabel) ? '' : returnedLabel);
      syncEditor();
      const editor = $('.profile-identity-editor');
      const input = editor && $('#profileIdentityLabel', editor);
      if (input && document.activeElement !== input) {
        input.value = state.identityLabel;
        $('output', editor).textContent = `${input.value.length}/80`;
      }
      applyProfileLabel();
    } catch (_) { /* Mantém a identificação actual se a API não estiver disponível. */ }
  }

  function refreshIdentityForCurrentProfile() {
    const id = discoverProfileId();
    if (id !== state.profileId) {
      state.identityLabel = '';
      state.founder = false;
      loadIdentity();
    }
  }

  function announce(message, failed = false) {
    const status = $('.profile-identity-status');
    if (!status) return;
    status.textContent = message;
    status.dataset.state = failed ? 'error' : 'success';
  }

  document.addEventListener('click', (event) => {
    const area = getSettingsArea();
    const selected = otherButton(area);
    if (selected && event.target.closest('button,[role="button"]') === selected) window.setTimeout(syncEditor, 0);
  });

  window.addEventListener('impacta:profile-settings-saved', (event) => {
    const profile = event.detail || {};
    if (!Object.prototype.hasOwnProperty.call(profile, 'identityLabel')) return;
    if (profile.id && String(profile.id) !== String(discoverProfileId()) && profile.id !== 'me') return;
    state.founder = /@abel\.dengue\b/i.test(profile.handle || '');
    const returnedLabel = String(profile.identityLabel || '').trim();
    state.identityLabel = state.founder
      ? 'Fundador do Impactaao'
      : (/^Fundador do Impacta(?:ao)?$/i.test(returnedLabel) ? '' : returnedLabel);
    const input = $('#profileIdentityLabel');
    if (input && document.activeElement !== input) {
      input.value = state.identityLabel;
      const editor = input.closest('.profile-identity-editor');
      if (editor) $('output', editor).textContent = `${input.value.length}/80`;
    }
    applyProfileLabel();
  });

  syncEditor();
  loadIdentity();
  applyProfileLabel();
  new MutationObserver(() => { syncEditor(); refreshIdentityForCurrentProfile(); applyProfileLabel(); }).observe(document.documentElement, { childList: true, subtree: true });
})();
