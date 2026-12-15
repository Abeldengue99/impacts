(function () {
  'use strict';

  const user = () => window.IMPACTA_DATA?.currentUser || null;
  const userId = () => String(user()?.id || '');
  const defaultLearning = () => ({ offlineBudgetMb: 250, wifiOnly: true, packageScope: 'library', offlinePackages: [] });
  const defaultsA11y = () => ({ textSize: 'normal', highContrast: false, reduceMotion: false, captions: false, readAloud: false, largeTargets: false, easyReading: false });
  const learningPrefs = () => ({ ...defaultLearning(), ...(user()?.learningPreferences || {}) });
  const a11yPrefs = () => ({ ...defaultsA11y(), ...(user()?.accessibilityPreferences || {}) });
  const pendingKey = () => `impacta-pending-learning-preferences:${userId()}`;
  const escapeText = (value) => String(value || '');
  let packageModal = null;
  let automaticTransferPromise = null;
  let automaticTransferRequested = false;

  function formatBytes(value) {
    const bytes = Math.max(0, Number(value) || 0);
    if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  function localSavedMaterials() {
    return window.ImpactaOffline?.listSavedMaterials?.(userId()) || Promise.resolve([]);
  }

  async function libraryMaterials() {
    const accountId = userId();
    let local = await localSavedMaterials();
    if (navigator.onLine && window.ImpactaApi?.offlineLibrary) {
      try {
        const remote = (await window.ImpactaApi.offlineLibrary())?.materials || [];
        const remoteIds = new Set(remote.map((record) => String(record.mediaId || "")).filter(Boolean));
        for (const record of local) {
          const mediaId = String(record.mediaId || "");
          if (record.accountSynced && mediaId && !remoteIds.has(mediaId)) {
            await window.ImpactaOffline?.deleteMaterial?.(record.id);
          } else if (mediaId && remoteIds.has(mediaId) && !record.accountSynced) {
            await window.ImpactaOffline?.markMaterialAccountSynced?.(record.id);
          }
        }
        local = local.filter((record) => !record.accountSynced || remoteIds.has(String(record.mediaId || "")));
        const byId = new Map(local.map((record) => [String(record.mediaId), { ...record, hasLocalCopy: Boolean(record.content) }]));
        remote.forEach((record) => byId.set(String(record.mediaId), {
          ...byId.get(String(record.mediaId)), ...record,
          id: `${accountId}:${record.mediaId}`,
          hasLocalCopy: Boolean(byId.get(String(record.mediaId))?.content)
        }));
        return [...byId.values()].filter((record) => record.mediaId);
      } catch (_) { /* Keep local copies when the account service is unavailable. */ }
    }
    return local.map((record) => ({ ...record, hasLocalCopy: Boolean(record.content) }))
      .filter((record) => record.mediaId);
  }
  function applyMediaAccessibility(root = document) {
    const prefs = a11yPrefs();
    const videos = [];
    if (root instanceof HTMLVideoElement) videos.push(root);
    root.querySelectorAll?.('video').forEach((video) => videos.push(video));
    videos.forEach((video) => {
      try {
        Array.from(video.textTracks || []).forEach((track) => {
          if (['captions', 'subtitles'].includes(track.kind)) track.mode = prefs.captions ? 'showing' : 'disabled';
        });
      } catch (_) { /* Alguns formatos não expõem faixas de legendas ao navegador. */ }
    });
  }

  function applyAccessibility() {
    const root = document.documentElement;
    const prefs = a11yPrefs();
    root.dataset.impactaTextSize = ['normal', 'large', 'xlarge'].includes(prefs.textSize) ? prefs.textSize : 'normal';
    root.classList.toggle('impacta-high-contrast', Boolean(prefs.highContrast));
    root.classList.toggle('impacta-reduced-motion', Boolean(prefs.reduceMotion));
    root.classList.toggle('impacta-large-targets', Boolean(prefs.largeTargets));
    root.classList.toggle('impacta-easy-reading', Boolean(prefs.easyReading));
    applyMediaAccessibility(document);
  }

  async function saveLearningPreferences(next) {
    const complete = { ...defaultLearning(), ...next };
    if (navigator.onLine && window.ImpactaApi?.updateProfile) {
      try {
        const result = await window.ImpactaApi.updateProfile({ learningPreferences: complete });
        if (!result?.user) throw new Error('O servidor não confirmou as definições dos pacotes.');
        Object.assign(user(), result.user);
        try { localStorage.removeItem(pendingKey()); } catch (_) {}
        window.dispatchEvent(new CustomEvent('impacta:profile-settings-saved', { detail: result.user }));
        return result.user.learningPreferences || complete;
      } catch (error) {
        if (navigator.onLine && error.status) throw error;
      }
    }
    try { localStorage.setItem(pendingKey(), JSON.stringify(complete)); } catch (_) {
      throw new Error('Não há espaço para guardar as definições offline neste aparelho.');
    }
    Object.assign(user(), { learningPreferences: complete });
    return complete;
  }

  async function syncPendingPreferences() {
    if (!navigator.onLine || !userId() || !window.ImpactaApi?.updateProfile) return;
    try {
      const raw = localStorage.getItem(pendingKey());
      if (!raw) return;
      const result = await window.ImpactaApi.updateProfile({ learningPreferences: JSON.parse(raw) });
      if (result?.user) {
        Object.assign(user(), result.user);
        localStorage.removeItem(pendingKey());
        window.dispatchEvent(new CustomEvent('impacta:profile-settings-saved', { detail: result.user }));
      }
    } catch (_) { /* Tenta novamente na próxima ligação ou abertura de definições. */ }
  }

  function packageScopeName(scope) {
    return ({ library: 'Biblioteca', institution: 'Instituição', course: 'Curso', community: 'Comunidade' })[scope] || 'Biblioteca';
  }

  function packageIsOnDevice(pkg, records) {
    const localIds = new Set(records.filter((record) => record.content instanceof Blob).map((record) => String(record.mediaId)));
    return (pkg.mediaIds || []).every((id) => localIds.has(String(id)));
  }

  async function renderPackages() {
    const root = document.querySelector('[data-offline-packages]');
    if (!root) return;
    const packages = learningPrefs().offlinePackages || [];
    root.replaceChildren();
    if (!packages.length) {
      const note = document.createElement('p');
      note.className = 'settings-toggle-desc';
      note.textContent = 'Ainda não criaste pacotes. Escolhe documentos que já estejam na tua biblioteca offline.';
      root.append(note);
      return;
    }
    const records = await localSavedMaterials();
    packages.forEach((pkg) => {
      const card = document.createElement('article'); card.className = 'impacta-offline-package';
      const info = document.createElement('div'); info.className = 'impacta-offline-package__info';
      const title = document.createElement('strong'); title.dataset.translateIgnore = 'true'; title.textContent = escapeText(pkg.name);
      const meta = document.createElement('small'); meta.textContent = `${packageScopeName(pkg.scope)} · ${(pkg.mediaIds || []).length} materiais`;
      info.append(title, meta);
      const actions = document.createElement('div'); actions.className = 'impacta-offline-package__actions';
      const transfer = document.createElement('button'); transfer.type = 'button';
      transfer.textContent = packageIsOnDevice(pkg, records) ? 'Disponível' : 'Transferir aqui';
      transfer.disabled = packageIsOnDevice(pkg, records) || !navigator.onLine;
      transfer.dataset.packageTransfer = pkg.id;
      const remove = document.createElement('button'); remove.type = 'button'; remove.textContent = 'Remover'; remove.dataset.packageRemove = pkg.id;
      actions.append(transfer, remove); card.append(info, actions); root.append(card);
    });
  }

  async function updateStorageStatus() {
    const node = document.querySelector('[data-impacta-device-storage]');
    if (!node) return;
    const local = await localSavedMaterials();
    const materialBytes = local.reduce((total, record) => total + Number(record.content?.size || 0), 0);
    const queued = await window.ImpactaActionQueue?.list?.() || [];
    const queuedBytes = queued.reduce((total, action) => total + (action.files || []).reduce((sum, file) => sum + Number(file.blob?.size || 0), 0), 0);
    let estimateText = '';
    try {
      const estimate = await navigator.storage?.estimate?.();
      if (estimate?.quota) estimateText = ` · ${formatBytes(estimate.usage || 0)} usados de ${formatBytes(estimate.quota)} no navegador`;
    } catch (_) {}
    let persistenceText = '';
    try { persistenceText = await navigator.storage?.persisted?.() ? ' · armazenamento protegido pelo navegador' : ''; } catch (_) {}
    node.textContent = `Ficheiros offline da conta neste aparelho: ${formatBytes(materialBytes + queuedBytes)} · limite escolhido: ${formatBytes(Number(learningPrefs().offlineBudgetMb) * 1024 * 1024)}${estimateText}${persistenceText}. O navegador ainda pode apagar dados locais.`;
  }

  function isWifi() {
    const connection = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    return String(connection?.type || '').toLowerCase() === 'wifi';
  }

  function setAutomaticTransferStatus(message) {
    const node = document.querySelector('[data-offline-auto-status]');
    if (node) node.textContent = message;
  }

  function decodeBase64(value, mimeType) {
    const binary = atob(value);
    const chunks = [];
    for (let offset = 0; offset < binary.length; offset += 1024 * 1024) {
      const part = binary.slice(offset, offset + 1024 * 1024);
      const bytes = new Uint8Array(part.length);
      for (let index = 0; index < part.length; index += 1) bytes[index] = part.charCodeAt(index);
      chunks.push(bytes);
    }
    return new Blob(chunks, { type: mimeType || 'application/octet-stream' });
  }

  async function transferPackage(pkg, { automatic = false, button = null } = {}) {
    if (!navigator.onLine) throw new Error('Liga-te à Internet para transferir este pacote neste aparelho.');
    if (automatic && learningPrefs().wifiOnly && !isWifi()) {
      setAutomaticTransferStatus('A aguardar por uma rede Wi-Fi que o navegador consiga confirmar.');
      return false;
    }
    if (button) { button.disabled = true; button.textContent = 'A transferir…'; }
    try {
      const all = await libraryMaterials();
      const byId = new Map(all.map((record) => [String(record.mediaId), record]));
      const selected = (pkg.mediaIds || []).map((id) => byId.get(String(id))).filter(Boolean);
      if (selected.length !== (pkg.mediaIds || []).length) throw new Error('Existem materiais do pacote indispon\u00edveis na biblioteca da conta.');
      const missing = selected.filter((record) => !(record.content instanceof Blob));
      const local = await localSavedMaterials();
      const queued = await window.ImpactaActionQueue?.list?.() || [];
      const queuedBytes = queued.reduce((total, action) => total + (action.files || []).reduce((sum, file) => sum + Number(file.blob?.size || 0), 0), 0);
      const used = local.reduce((total, record) => total + Number(record.content?.size || 0), 0) + queuedBytes;
      const required = missing.reduce((total, record) => total + Number(record.size || 0), 0);
      const budget = Number(learningPrefs().offlineBudgetMb || 250) * 1024 * 1024;
      if (used + required > budget) throw new Error(`O pacote precisa de ${formatBytes(required)}; o limite de ${formatBytes(budget)} seria ultrapassado.`);
      await window.ImpactaOffline?.ensurePersistentStorage?.();
      for (const [index, record] of missing.entries()) {
        const response = await window.ImpactaApi.request(`/media/${encodeURIComponent(record.mediaId)}?offline=1&format=json`);
        const media = response?.media;
        if (!media?.contentBase64) throw new Error(`Não foi possível transferir ${record.title || record.filename}.`);
        const blob = decodeBase64(media.contentBase64, media.mimeType || record.mimeType);
        const saved = await window.ImpactaOffline.saveMaterial({
          id: `${userId()}:${record.mediaId}`, mediaId: record.mediaId, postId: record.postId,
          userId: userId(), savedByUserId: userId(), authorId: record.authorId,
          title: record.title || record.filename, filename: record.filename || record.title,
          accountSynced: true,
          savedBy: user()?.name || 'Membro Impactaao', blob
        });
        if (!saved) throw new Error(`O aparelho não conseguiu guardar ${record.title || record.filename}.`);
        if (button) button.textContent = `Transferidos ${index + 1}/${missing.length}...`;
      }
      await updateStorageStatus();
      await renderPackages();
      setAutomaticTransferStatus(`Pacote ${pkg.name} dispon\u00edvel neste aparelho.`);
      if (!automatic) window.Toast?.success(`Pacote ${pkg.name} preparado neste aparelho.`);
      return true;
    } finally {
      if (button?.isConnected) { button.disabled = false; button.textContent = 'Transferir aqui'; }
    }
  }

  async function syncAutomaticPackages() {
    if (automaticTransferPromise) {
      automaticTransferRequested = true;
      return automaticTransferPromise;
    }
    const run = async () => {
      const packages = learningPrefs().offlinePackages || [];
      if (!packages.length) {
        setAutomaticTransferStatus('Sem pacotes pendentes de transfer\u00eancia.');
        return;
      }
      if (!navigator.onLine) {
        setAutomaticTransferStatus('As transfer\u00eancias autom\u00e1ticas aguardam liga\u00e7\u00e3o \u00e0 Internet.');
        return;
      }
      if (learningPrefs().wifiOnly && !isWifi()) {
        setAutomaticTransferStatus('A aguardar por Wi-Fi. Se o navegador n\u00e3o indicar o tipo de rede, usa Transferir aqui.');
        return;
      }
      try {
        const records = await localSavedMaterials();
        const pending = packages.filter((pkg) => !packageIsOnDevice(pkg, records));
        if (!pending.length) {
          setAutomaticTransferStatus('Todos os pacotes est\u00e3o dispon\u00edveis neste aparelho.');
          return;
        }
        for (const pkg of pending) {
          setAutomaticTransferStatus(`A transferir o pacote ${pkg.name}...`);
          if (!await transferPackage(pkg, { automatic: true })) return;
        }
        setAutomaticTransferStatus('Todos os pacotes pendentes foram transferidos.');
      } catch (error) {
        setAutomaticTransferStatus(`Transfer\u00eancia autom\u00e1tica interrompida: ${error.message || 'n\u00e3o foi poss\u00edvel preparar o pacote.'}`);
      } finally {
        await updateStorageStatus();
        await renderPackages();
      }
    };
    automaticTransferPromise = run().finally(() => {
      automaticTransferPromise = null;
      if (automaticTransferRequested) {
        automaticTransferRequested = false;
        window.setTimeout(() => { void syncAutomaticPackages(); }, 0);
      }
    });
    return automaticTransferPromise;
  }

  function closePackageModal() {
    packageModal?.remove();
    packageModal = null;
  }

  async function openPackageManager() {
    closePackageModal();
    const overlay = document.createElement('div'); overlay.className = 'impacta-package-modal';
    overlay.addEventListener('click', (event) => { if (event.target === overlay) closePackageModal(); });
    const dialog = document.createElement('section'); dialog.className = 'impacta-package-dialog';
    dialog.setAttribute('role', 'dialog'); dialog.setAttribute('aria-modal', 'true');
    const header = document.createElement('header'); header.className = 'impacta-package-dialog__header';
    const heading = document.createElement('div');
    const title = document.createElement('h2'); title.textContent = 'Criar pacote sem rede';
    const intro = document.createElement('p'); intro.textContent = 'Escolhe materiais já guardados na biblioteca da tua conta. O pacote fica disponível para transferir noutros aparelhos.';
    heading.append(title, intro);
    const close = document.createElement('button'); close.type = 'button'; close.className = 'impacta-package-dialog__close'; close.textContent = '×'; close.setAttribute('aria-label', 'Fechar'); close.addEventListener('click', closePackageModal);
    header.append(heading, close);
    const body = document.createElement('div'); body.className = 'impacta-package-dialog__body';
    const name = document.createElement('input'); name.className = 'settings-input'; name.maxLength = 80; name.placeholder = 'Nome do pacote, por exemplo: Biologia · 2.º trimestre'; name.setAttribute('aria-label', 'Nome do pacote');
    const scope = document.createElement('select'); scope.className = 'filter-select'; scope.setAttribute('aria-label', 'Organizar pacote por');
    ['library', 'institution', 'course', 'community'].forEach((value) => { const option = new Option(packageScopeName(value), value); option.selected = learningPrefs().packageScope === value; scope.add(option); });
    const list = document.createElement('div'); list.className = 'impacta-package-materials'; list.setAttribute('aria-label', 'Materiais disponíveis');
    const status = document.createElement('p'); status.className = 'settings-toggle-desc'; status.setAttribute('role', 'status');
    const footer = document.createElement('footer'); footer.className = 'impacta-package-dialog__footer';
    const cancel = document.createElement('button'); cancel.type = 'button'; cancel.textContent = 'Cancelar'; cancel.addEventListener('click', closePackageModal);
    const submit = document.createElement('button'); submit.type = 'button'; submit.dataset.packageSubmit = ''; submit.textContent = 'Criar pacote e transferir';
    footer.append(cancel, submit); body.append(name, scope, list, status); dialog.append(header, body, footer); overlay.append(dialog); document.body.append(overlay); packageModal = overlay;
    const records = await libraryMaterials();
    if (!records.length) {
      const empty = document.createElement('p'); empty.className = 'settings-toggle-desc';
      empty.textContent = 'A biblioteca está vazia. Guarda primeiro PDFs ou e-books nos cartões de materiais do feed.';
      list.append(empty); submit.disabled = true;
    } else {
      records.forEach((record) => {
        const label = document.createElement('label'); label.className = 'impacta-package-material';
        const checkbox = document.createElement('input'); checkbox.type = 'checkbox'; checkbox.value = String(record.mediaId); checkbox.dataset.packageMaterial = '';
        const text = document.createElement('span'); text.textContent = record.title || record.filename || 'Material de estudo';
        const size = document.createElement('small'); size.textContent = record.content ? `${formatBytes(record.content.size)} · neste aparelho` : formatBytes(record.size);
        label.append(checkbox, text, size); list.append(label);
      });
    }
    submit.addEventListener('click', async () => {
      const selectedIds = [...list.querySelectorAll('[data-package-material]:checked')].map((input) => input.value);
      if (!name.value.trim()) { status.textContent = 'Escreve um nome para este pacote.'; name.focus(); return; }
      if (!selectedIds.length) { status.textContent = 'Escolhe pelo menos um material.'; return; }
      const next = learningPrefs();
      const pkg = { id: crypto.randomUUID(), name: name.value.trim(), scope: scope.value, mediaIds: selectedIds, createdAt: new Date().toISOString() };
      next.offlinePackages = [...(next.offlinePackages || []), pkg].slice(-20);
      submit.disabled = true;
      try {
        await saveLearningPreferences(next);
        status.textContent = 'Pacote guardado na tua conta. A preparar os ficheiros neste aparelho…';
        await syncAutomaticPackages();
        closePackageModal(); await renderPackages();
      } catch (error) {
        submit.disabled = false;
        status.textContent = error.message || 'Não foi possível criar o pacote.';
      }
    });
    close.focus();
  }

  async function handleSettingsClick(event) {
    const manage = event.target.closest('[data-offline-package-manage]');
    if (manage) { event.preventDefault(); void openPackageManager(); return; }
    const transfer = event.target.closest('[data-package-transfer]');
    if (transfer) {
      const pkg = learningPrefs().offlinePackages.find((item) => item.id === transfer.dataset.packageTransfer);
      if (pkg) void transferPackage(pkg, { button: transfer }).catch((error) => window.Toast?.error(error.message));
      return;
    }
    const remove = event.target.closest('[data-package-remove]');
    if (remove) {
      const next = learningPrefs();
      next.offlinePackages = next.offlinePackages.filter((item) => item.id !== remove.dataset.packageRemove);
      try { await saveLearningPreferences(next); await renderPackages(); }
      catch (error) { window.Toast?.error(error.message); }
      return;
    }
    const persist = event.target.closest('[data-persist-device-storage]');
    if (persist) {
      const granted = await window.ImpactaOffline?.ensurePersistentStorage?.();
      window.Toast?.[granted ? 'success' : 'info'](granted ? 'O navegador aceitou proteger o armazenamento deste aparelho.' : 'O navegador não garantiu armazenamento persistente. Mantém uma cópia dos materiais importantes.');
      await updateStorageStatus();
      return;
    }
    const speak = event.target.closest('[data-read-selected-text]');
    if (speak) {
      const status = document.querySelector('[data-a11y-status]');
      if (!a11yPrefs().readAloud) { if (status) status.textContent = 'Activa primeiro “Activar leitura em voz alta” e guarda as definições.'; return; }
      if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) { if (status) status.textContent = 'Este aparelho não disponibiliza leitura em voz alta.'; return; }
      const selected = String(window.getSelection?.() || '').trim();
      if (!selected) { if (status) status.textContent = 'Selecciona primeiro o texto que queres ouvir.'; return; }
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(selected);
      utterance.lang = user()?.preferredLang || 'pt-AO';
      window.speechSynthesis.speak(utterance);
      if (status) status.textContent = 'A ler o texto seleccionado.';
    }
  }

  async function updateSettingsPanel() {
    await Promise.all([renderPackages(), updateStorageStatus(), window.ImpactaActionQueue?.updateStatus?.()]);
    void syncAutomaticPackages();
  }

  window.ImpactaAccountExperience = {
    apply(profile = user()) { if (profile) { applyAccessibility(); applyMediaAccessibility(document); } },
    openPackageManager,
    updateSettingsPanel
  };

  document.addEventListener('click', (event) => { void handleSettingsClick(event); });
  window.addEventListener('impacta:settings-opened', () => { void updateSettingsPanel(); void syncPendingPreferences(); });
  window.addEventListener('impacta:profile-settings-saved', (event) => {
    if (event.detail?.accessibilityPreferences) applyAccessibility();
    void updateSettingsPanel();
    void syncAutomaticPackages();
  });
  window.addEventListener('impacta:app-ready', () => { applyAccessibility(); void updateSettingsPanel(); void syncPendingPreferences(); });
  window.addEventListener('online', () => { void syncPendingPreferences(); void updateSettingsPanel(); void syncAutomaticPackages(); });
  window.addEventListener('offline', () => setAutomaticTransferStatus('As transfer\u00eancias autom\u00e1ticas aguardam liga\u00e7\u00e3o \u00e0 Internet.'));
  const networkConnection = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  networkConnection?.addEventListener?.('change', () => { void syncAutomaticPackages(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void syncAutomaticPackages(); });
  const observer = new MutationObserver((records) => records.forEach((record) => record.addedNodes.forEach((node) => {
    if (node.nodeType === Node.ELEMENT_NODE) applyMediaAccessibility(node);
  })));
  observer.observe(document.documentElement, { childList: true, subtree: true });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { applyAccessibility(); void updateSettingsPanel(); }, { once: true });
  else { applyAccessibility(); void updateSettingsPanel(); }
})();
