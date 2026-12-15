(function () {
  'use strict';

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const ownState = { reader: null, library: null, observer: null };
  const accountSavedMediaIds = new Set();
  let indexedLibraryAccountId = '';
  let indexSyncPromise = null;

  function sameOriginApiUrl(path) {
    // Mantém os ficheiros protegidos na origem do Apache, sem usar a porta externa 5001.
    const pagePath = window.location.pathname;
    const frontendIndex = pagePath.indexOf('/frontend/');
    const appMount = frontendIndex >= 0 ? pagePath.slice(0, frontendIndex) : '';
    const base = window.location.origin + appMount + '/api';
    return new URL(base + (path.startsWith('/') ? path : '/' + path), window.location.href).href;
  }

  function userId() {
    const current = window.IMPACTA_DATA?.currentUser?.id;
    if (current) return String(current);
    try { return String(localStorage.getItem('impacta_last_user_id') || ''); }
    catch (_) { return ''; }
  }

  function offlineKey(mediaId, accountId = userId()) {
    const ownerId = String(accountId || '');
    return ownerId && mediaId ? `${ownerId}:${mediaId}` : '';
  }

  function notify(type, message) {
    if (window.Toast?.[type]) window.Toast[type](message);
  }

  function formatCount(value) {
    return new Intl.NumberFormat(window.I18n?.currentLang || 'pt-AO', { notation: Number(value) > 999 ? 'compact' : 'standard', maximumFractionDigits: 1 }).format(Number(value) || 0);
  }

  function formatSize(bytes) {
    const size = Number(bytes || 0);
    if (!size) return 'Tamanho não disponível';
    return size < 1024 * 1024 ? `${Math.max(1, Math.round(size / 1024))} KB` : `${(size / (1024 * 1024)).toFixed(1)} MB`;
  }

  function getCard(button) {
    return button.closest('[data-material-card]');
  }

  function updateCardStats(card, stats) {
    if (!card || !stats) return;
    const values = {
      downloads: Number(stats.downloads || 0),
      readers: Number(stats.readers || 0),
      offlineSaves: Number(stats.offlineSaves || 0)
    };
    card.dataset.materialDownloads = String(values.downloads);
    card.dataset.materialReaders = String(values.readers);
    card.dataset.materialOfflineSaves = String(values.offlineSaves);
    const downloads = $('[data-material-downloads]', card);
    const readers = $('[data-material-readers]', card);
    if (downloads) downloads.textContent = formatCount(values.downloads);
    if (readers) readers.textContent = formatCount(values.readers);
  }

  function updateDownloadCount(card, count) {
    const next = Number(count);
    if (!card || !Number.isFinite(next)) return;
    card.dataset.materialDownloads = String(next);
    const node = $('[data-material-downloads]', card);
    if (node) node.textContent = formatCount(next);
  }

  async function postEvent(card, type) {
    if (!card || !window.ImpactaApi?.request) return null;
    try {
      const result = await window.ImpactaApi.request(`/posts/${encodeURIComponent(card.dataset.materialPostId)}/material-events`, {
        method: 'POST',
        body: { mediaAssetId: card.dataset.materialId, type }
      });
      updateCardStats(card, result?.material);
      const post = window.IMPACTA_DATA?.posts?.find((item) => item.id === card.dataset.materialPostId);
      if (post && result?.material) {
        post.materialDownloads = Number(result.material.downloads || 0);
        post.materialReaders = Number(result.material.readers || 0);
        post.materialOfflineSaves = Number(result.material.offlineSaves || 0);
        window.FeedModule?.syncEngagement?.();
      }
      return result?.material || null;
    } catch (_) { return null; }
  }

  async function fetchMaterial(card, mode = 'read') {
    const mediaId = card?.dataset.materialId;
    if (!mediaId) throw new Error('Este cart\u00e3o n\u00e3o tem uma refer\u00eancia v\u00e1lida ao ficheiro.');
    const suffix = mode === 'read' ? '' : mode === 'offline' ? '?offline=1&format=json' : '?' + mode + '=1';
    const path = '/media/' + encodeURIComponent(mediaId) + suffix;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), mode === 'read' ? 120000 : 30000);
    try {
      const response = await fetch(sameOriginApiUrl(path), {
        credentials: 'same-origin',
        cache: 'no-store',
        signal: controller.signal
      });
      if (!response.ok) {
        const type = response.headers.get('content-type') || '';
        const payload = type.includes('application/json') ? await response.json().catch(() => null) : null;
        const error = new Error(payload?.error || 'N\u00e3o foi poss\u00edvel carregar este material.');
        error.status = response.status;
        throw error;
      }
      let blob;
      if (mode === 'offline') {
        const payload = await response.json();
        const encoded = payload?.media?.contentBase64;
        if (!encoded) {
          const error = new Error(payload?.error || 'A API n\u00e3o devolveu o ficheiro para guardar offline.');
          error.status = response.status || 502;
          throw error;
        }
        const binary = window.atob(encoded);
        const bytes = new Uint8Array(binary.length);
        for (let offset = 0; offset < binary.length; offset += 0x8000) {
          const end = Math.min(offset + 0x8000, binary.length);
          for (let index = offset; index < end; index += 1) bytes[index] = binary.charCodeAt(index);
        }
        blob = new Blob([bytes], { type: payload.media.mimeType || 'application/octet-stream' });
      } else {
        blob = await response.blob();
      }
      if (!blob.size) throw new Error('A API devolveu um ficheiro vazio. Tenta novamente.');
      return { blob, response };
    } catch (cause) {
      if (cause instanceof Error && cause.status) throw cause;
      const error = new Error(controller.signal.aborted
        ? 'A transfer\u00eancia demorou demasiado. Tenta novamente.'
        : 'N\u00e3o foi poss\u00edvel carregar o ficheiro. Confirma se a API est\u00e1 activa e tenta novamente.');
      error.status = 0;
      error.cause = cause;
      throw error;
    } finally {
      window.clearTimeout(timeout);
    }
  }

  async function hasOfflineCopy(card) {
    if (!card?.dataset.materialId) return false;
    if (window.ImpactaOffline?.getMaterialForAccount) {
      const record = await window.ImpactaOffline.getMaterialForAccount(card.dataset.materialId, userId());
      if (record?.content) return true;
    }
    return accountSavedMediaIds.has(String(card.dataset.materialId));
  }

  function updateOfflineButton(card, saved) {
    if (!card) return;
    card.dataset.materialOffline = saved ? 'true' : 'false';
    const button = $('[data-material-action="offline"]', card);
    if (!button) return;
    const label = $('[data-offline-label]', button);
    if (label) label.textContent = saved ? 'Remover do offline' : 'Guardar offline';
    button.classList.toggle('is-saved', saved);
    button.setAttribute('aria-pressed', String(saved));
  }

  async function fetchAccountLibrary() {
    if (!navigator.onLine || !window.ImpactaApi?.offlineLibrary) return null;
    const response = await window.ImpactaApi.offlineLibrary();
    return Array.isArray(response?.materials) ? response.materials : [];
  }

  async function updateSavedCardStates() {
    await Promise.all($$('[data-material-card]').map(async (card) => {
      updateOfflineButton(card, await hasOfflineCopy(card));
    }));
  }

  async function syncLegacyOfflineMaterials(accountId = userId()) {
    if (!accountId || !navigator.onLine || !window.ImpactaApi?.offlineLibrary) return [];
    if (indexSyncPromise && indexedLibraryAccountId === accountId) return indexSyncPromise;
    indexedLibraryAccountId = accountId;
    indexSyncPromise = (async () => {
      const remoteMaterials = await fetchAccountLibrary();
      if (!remoteMaterials) return [];
      const remoteIds = new Set(remoteMaterials.map((item) => String(item.mediaId || '')).filter(Boolean));
      accountSavedMediaIds.clear();
      remoteIds.forEach((id) => accountSavedMediaIds.add(id));
      const localMaterials = await window.ImpactaOffline?.listSavedMaterials?.(accountId) || [];
      for (const local of localMaterials) {
        const mediaId = String(local.mediaId || "");
        if (!mediaId) continue;
        if (remoteIds.has(mediaId)) {
          if (!local.accountSynced) await window.ImpactaOffline?.markMaterialAccountSynced?.(local.id);
          continue;
        }
        if (local.accountSynced) {
          await window.ImpactaOffline?.deleteMaterial?.(local.id);
          continue;
        }
        if (!local.postId) continue;
        try {
          const result = await window.ImpactaApi.saveOfflineLibraryMaterial(local.postId, mediaId);
          const savedMediaId = String(result?.material?.mediaId || mediaId);
          remoteIds.add(savedMediaId);
          accountSavedMediaIds.add(savedMediaId);
          await window.ImpactaOffline?.markMaterialAccountSynced?.(local.id);
        } catch (_) {
          // Keep a legacy local copy if the account cannot accept it yet.
        }
      }
      await refreshLibraryCount();
      await updateSavedCardStates();
      return [...remoteIds];
    })();
    try { return await indexSyncPromise; }
    finally { indexSyncPromise = null; }
  }

  function scanCards(root = document) {
    let hasNewCard = false;
    $$('[data-material-card]', root).forEach((card) => {
      if (card.dataset.materialInitialized) return;
      hasNewCard = true;
      card.dataset.materialInitialized = 'true';
      hasOfflineCopy(card).then((saved) => updateOfflineButton(card, saved));
    });
    const newBadges = $$('[data-offline-library-count]', root).filter((badge) => !badge.dataset.libraryCountInitialized);
    newBadges.forEach((badge) => { badge.dataset.libraryCountInitialized = 'true'; });
    if (hasNewCard || newBadges.length) void refreshLibraryCount();
  }

  async function refreshLibraryCount() {
    const badges = $$("[data-offline-library-count]");
    if (!window.ImpactaOffline?.listSavedMaterials) return;
    const accountId = userId();
    let localMaterials = await window.ImpactaOffline.listSavedMaterials(accountId);
    if (accountId && navigator.onLine && window.ImpactaApi?.offlineLibrary) {
      try {
        const remoteMaterials = await fetchAccountLibrary();
        if (remoteMaterials) {
          indexedLibraryAccountId = accountId;
          accountSavedMediaIds.clear();
          const remoteIds = new Set(remoteMaterials.map((item) => String(item.mediaId || "")).filter(Boolean));
          remoteIds.forEach((id) => accountSavedMediaIds.add(id));
          for (const local of localMaterials) {
            const mediaId = String(local.mediaId || "");
            if (local.accountSynced && mediaId && !remoteIds.has(mediaId)) {
              await window.ImpactaOffline.deleteMaterial(local.id);
            } else if (mediaId && remoteIds.has(mediaId) && !local.accountSynced) {
              await window.ImpactaOffline.markMaterialAccountSynced?.(local.id);
            }
          }
          localMaterials = localMaterials.filter((local) => !local.accountSynced || remoteIds.has(String(local.mediaId || "")));
        }
      } catch (_) { /* Keep local copies while the account service is unavailable. */ }
    }
    const savedIds = new Set(localMaterials.map((item) => String(item.mediaId || "")).filter(Boolean));
    accountSavedMediaIds.forEach((id) => savedIds.add(id));
    badges.forEach((badge) => { badge.textContent = String(savedIds.size); badge.hidden = savedIds.size === 0; });
    const libraryButtons = $$("[data-material-action=\"library\"]");
    libraryButtons.forEach((button) => button.setAttribute("aria-label", `Biblioteca offline, ${savedIds.size} ${savedIds.size === 1 ? "material" : "materiais"}`));
    await updateSavedCardStates();
  }

  function createReaderShell(title, isOffline = false) {
    const overlay = document.createElement('div');
    overlay.className = 'material-reader-overlay';
    const dialog = document.createElement('section');
    dialog.className = 'material-reader-dialog';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', 'material-reader-title');
    const header = document.createElement('header');
    header.className = 'material-reader-header';
    const heading = document.createElement('div');
    heading.className = 'material-reader-heading';
    const eyebrow = document.createElement('span');
    eyebrow.textContent = isOffline ? 'BIBLIOTECA OFFLINE' : 'LEITOR DE MATERIAIS';
    const titleNode = document.createElement('h2');
    titleNode.id = 'material-reader-title';
    titleNode.textContent = title;
    const status = document.createElement('small');
    status.className = 'material-reader-status';
    status.setAttribute('role', 'status');
    status.textContent = isOffline ? 'A abrir a cópia guardada neste dispositivo…' : 'A preparar a leitura…';
    heading.append(eyebrow, titleNode, status);

    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'material-reader-close';
    close.setAttribute('data-reader-close', 'true');
    close.setAttribute('aria-label', 'Fechar leitor');
    close.textContent = '×';
    header.append(heading, close);

    const toolbar = document.createElement('div');
    toolbar.className = 'material-reader-toolbar';
    toolbar.innerHTML = '<div class="material-reader-pages"><button type="button" data-reader-action="previous" aria-label="Página anterior">Anterior</button><span data-reader-page>1</span><button type="button" data-reader-action="next" aria-label="Página seguinte">Seguinte</button></div><div class="material-reader-tools"><button type="button" data-reader-action="zoom-out" aria-label="Diminuir zoom">−</button><span data-reader-zoom>100%</span><button type="button" data-reader-action="zoom-in" aria-label="Aumentar zoom">+</button></div><div class="material-reader-quick-actions"><button type="button" data-reader-action="offline">Guardar offline</button><button type="button" data-reader-action="download">Transferir</button></div>';

    const stage = document.createElement('div');
    stage.className = 'material-reader-stage';
    const frame = document.createElement('iframe');
    frame.className = 'material-reader-frame';
    frame.title = `Leitor de ${title}`;
    frame.hidden = true;
    const watermark = document.createElement('div');
    watermark.className = 'material-reader-watermark';
    const currentUser = window.IMPACTA_DATA?.currentUser || {};
    const identity = [currentUser.displayName || 'Membro Impactaao', currentUser.handle ? `@${String(currentUser.handle).replace(/^@/, '')}` : ''].filter(Boolean).join(' ');
    watermark.textContent = `${identity} · IMPACTAAO`;
    watermark.setAttribute('aria-hidden', 'true');
    const loading = document.createElement('div');
    loading.className = 'material-reader-loading';
    loading.innerHTML = '<span class="material-reader-spinner" aria-hidden="true"></span><strong>A preparar o teu material</strong><span>Já podes ler sem sair da comunidade.</span>';
    stage.append(frame, watermark, loading);

    const footer = document.createElement('footer');
    footer.className = 'material-reader-footer';
    const hint = document.createElement('span');
    hint.textContent = 'A cópia transferida identifica quem a guardou e a Impactaao; não indica autoria.';
    const pageTip = document.createElement('span');
    pageTip.textContent = 'Usa os controlos do leitor para percorrer as páginas.';
    footer.append(hint, pageTip);
    dialog.append(header, toolbar, stage, footer);
    $('[data-reader-action="offline"]', toolbar).hidden = isOffline;
    overlay.append(dialog);
    document.body.classList.add('material-reader-open');
    document.body.append(overlay);
    return { overlay, dialog, frame, status, loading, pageNode: $('[data-reader-page]', toolbar), zoomNode: $('[data-reader-zoom]', toolbar), returnFocus: document.activeElement };
  }

  function setReaderSource(state, url) {
    state.sourceUrl = url;
    state.frame.hidden = false;
    state.loading.hidden = true;
    state.frame.src = `${url}#toolbar=1&navpanes=0&view=FitH&page=1&zoom=100`;
  }

  async function openReader(card, savedRecord = null) {
    if (ownState.reader) close();
    const name = savedRecord?.title || card?.dataset.materialName || 'Material de estudo';
    const isOffline = Boolean(savedRecord);
    const state = createReaderShell(name, isOffline);
    state.card = card;
    state.record = savedRecord;
    state.page = 1;
    state.zoom = 100;
    state.objectUrl = null;
    state.sourceUrl = null;
    ownState.reader = state;
    state.close = () => close();

    if (savedRecord?.content) {
      state.objectUrl = URL.createObjectURL(savedRecord.content);
      setReaderSource(state, state.objectUrl);
      state.status.textContent = 'A ler a cópia guardada sem internet.';
      return;
    }

    try {
      if (!navigator.onLine) {
        const offlineError = new Error('Sem ligação à Impactaao neste momento.');
        offlineError.status = 0;
        throw offlineError;
      }
      const mediaId = card?.dataset.materialId;
      if (!mediaId) throw new Error('Este cartão não tem uma referência válida ao ficheiro.');
      state.sourceUrl = sameOriginApiUrl(`/media/${encodeURIComponent(mediaId)}`);
      state.status.textContent = 'A carregar o PDF protegido pela tua sessão…';
      const { blob } = await fetchMaterial(card, 'read');
      if (ownState.reader !== state) return;
      if (!blob?.size) throw new Error('O servidor devolveu um ficheiro vazio. Tenta transferi-lo novamente.');

      // A leitura usa os mesmos cookies de sessão das restantes chamadas da API.
      // Isto evita deixar o visualizador nativo preso numa resposta HTML/JSON do proxy.
      const signature = await blob.slice(0, 5).text();
      if (signature !== '%PDF-') {
        throw new Error('O ficheiro recebido não é um PDF válido. Confirma o material publicado e tenta novamente.');
      }
      const pdfBlob = blob.type === 'application/pdf' ? blob : new Blob([blob], { type: 'application/pdf' });
      state.objectUrl = URL.createObjectURL(pdfBlob);
      setReaderSource(state, state.objectUrl);
      state.status.replaceChildren(document.createTextNode('PDF carregado · '));
      const openLink = document.createElement('a');
      // Abre os dados já recebidos para o navegador não visitar um endereço da API
      // que um gestor de transferências externo possa interceptar.
      openLink.href = state.objectUrl;
      openLink.target = '_blank';
      openLink.rel = 'noopener noreferrer';
      openLink.textContent = 'abrir noutra janela';
      state.status.append(openLink);
      void postEvent(card, 'read');
    } catch (error) {
      // Se o pedido falhar, remove do quadro o endereço activo da API. Assim,
      // o gestor de transferências não o intercepta em vez de mostrar o PDF.
      state.sourceUrl = null;
      const record = card && await window.ImpactaOffline?.getMaterialForAccount?.(card.dataset.materialId, userId());
      if (ownState.reader !== state) return;
      if (record?.content) {
        state.record = record;
        state.objectUrl = URL.createObjectURL(record.content);
        setReaderSource(state, state.objectUrl);
        state.status.textContent = 'Sem ligação · a mostrar a cópia guardada offline.';
      } else {
        state.loading.classList.add('has-error');
        state.loading.innerHTML = '<strong>Não foi possível abrir o material</strong><span data-reader-error></span><button type="button" data-reader-retry>Tentar novamente</button>';
        $('[data-reader-error]', state.loading).textContent = error.message || 'Verifica a ligação e tenta novamente.';
        state.status.textContent = 'Falha ao carregar';
      }
    }
  }

  function close() {
    const state = ownState.reader;
    if (!state) return;
    state.overlay.remove();
    window.clearTimeout(state.frameLoadTimer);
    if (state.objectUrl) URL.revokeObjectURL(state.objectUrl);
    ownState.reader = null;
    document.body.classList.remove('material-reader-open');
    if (state.returnFocus?.isConnected) state.returnFocus.focus();
  }

  async function openEpub(card) {
    const url = window.ImpactaApi?.mediaUrl(card.dataset.materialUrl) || card.dataset.materialUrl;
    if (!navigator.onLine) {
      const saved = await window.ImpactaOffline?.getMaterialForAccount?.(card.dataset.materialId, userId());
      if (!saved?.content) return notify('error', 'Este e-book ainda não foi guardado para leitura offline.');
      const objectUrl = URL.createObjectURL(saved.content);
      window.open(objectUrl, '_blank', 'noopener,noreferrer');
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60000);
      return;
    }
    window.open(url, '_blank', 'noopener,noreferrer');
    void postEvent(card, 'read');
  }

  async function saveOffline(card) {
    const accountId = userId();
    if (!accountId) return notify('error', 'Inicia sessão para guardar materiais na tua biblioteca offline.');
    if (card.dataset.materialOffline === 'true') {
      const key = offlineKey(card.dataset.materialId, accountId);
      try {
        await window.ImpactaApi.removeOfflineLibraryMaterial(card.dataset.materialId);
        accountSavedMediaIds.delete(String(card.dataset.materialId));
      } catch (_) {
        return notify('error', 'Liga-te à internet para remover este material da biblioteca sincronizada.');
      }
      const removed = await window.ImpactaOffline?.deleteMaterial?.(key);
      if (!removed) return notify('error', 'Não foi possível remover a cópia offline.');
      updateOfflineButton(card, false);
      await refreshLibraryCount();
      notify('success', 'Cópia removida da biblioteca offline.');
      return;
    }
    const button = $('[data-material-action="offline"]', card);
    if (button) { button.disabled = true; button.classList.add('is-loading'); }
    try {
      if (!window.ImpactaApi?.saveOfflineLibraryMaterial) {
        throw new Error('Não foi possível ligar à biblioteca da conta. Tenta novamente quando a ligação estiver disponível.');
      }
      const response = await window.ImpactaApi.saveOfflineLibraryMaterial(card.dataset.materialPostId, card.dataset.materialId);
      if (!response?.material?.mediaId) {
        throw new Error('O servidor não confirmou a gravação na biblioteca da conta. Tenta novamente.');
      }
      accountSavedMediaIds.add(String(response.material.mediaId));
      updateOfflineButton(card, true);

      let localCopySaved = false;
      let localCopyError = null;
      try {
        const { blob } = await fetchMaterial(card, 'offline');
        localCopySaved = Boolean(await window.ImpactaOffline?.saveMaterial?.({
          id: offlineKey(card.dataset.materialId, accountId),
          mediaId: card.dataset.materialId,
          postId: card.dataset.materialPostId,
          userId: accountId,
          savedByUserId: accountId,
          authorId: card.dataset.materialUserId,
          title: response.material.title || card.dataset.materialName,
          savedBy: window.IMPACTA_DATA?.currentUser?.displayName || 'Membro Impactaao',
          filename: response.material.filename || card.dataset.materialName,
          accountSynced: true,
          savedAt: response.material.savedAt,
          blob
        }));
        if (!localCopySaved) {
          localCopyError = new Error('O navegador não conseguiu guardar uma cópia para leitura sem internet. Verifica o espaço disponível.');
        }
      } catch (error) {
        localCopyError = error;
      }
      if (localCopySaved) await postEvent(card, 'offline');
      await refreshLibraryCount();
      if (!localCopySaved) {
        const detail = localCopyError?.message || "Podes transferi-lo ao abrir a biblioteca com internet.";
        notify('info', `Material guardado na biblioteca da tua conta. ${detail}`);
        return;
      }
      notify('success', card.dataset.materialFormat === 'PDF' ? 'Material guardado na tua biblioteca e neste dispositivo.' : 'E-book guardado na tua biblioteca e neste dispositivo.');
    } catch (error) { notify('error', error.message || 'Não foi possível guardar o material offline.'); }
    finally { if (button) { button.disabled = false; button.classList.remove('is-loading'); } }
  }
  function triggerBlobDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename || 'material-de-estudo.pdf';
    anchor.hidden = true;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  function downloadMaterial(card) {
    const mediaId = card?.dataset.materialId;
    if (!mediaId) return notify('error', 'Este cart\u00e3o n\u00e3o tem uma refer\u00eancia v\u00e1lida ao ficheiro.');
    const button = $('[data-material-action="download"]', card);
    if (button) { button.disabled = true; button.classList.add('is-loading'); }
    try {
      const anchor = document.createElement('a');
      anchor.href = sameOriginApiUrl('/media/' + encodeURIComponent(mediaId) + '?download=1');
      anchor.download = card.dataset.materialName || 'material-de-estudo.pdf';
      anchor.hidden = true;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      updateDownloadCount(card, Number(card.dataset.materialDownloads || 0) + 1);
      notify('success', 'Transfer\u00eancia iniciada. O ficheiro receber\u00e1 a identifica\u00e7\u00e3o Impactaao.');
    } catch (error) {
      notify('error', error.message || 'N\u00e3o foi poss\u00edvel iniciar a transfer\u00eancia.');
    } finally {
      if (button) { button.disabled = false; button.classList.remove('is-loading'); }
    }
  }

  function createLibraryShell() {
    const overlay = document.createElement('div');
    overlay.className = 'material-library-overlay';
    const dialog = document.createElement('section');
    dialog.className = 'material-library-dialog';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', 'material-library-title');
    const header = document.createElement('header');
    header.className = 'material-library-header';
    const titleWrap = document.createElement('div');
    const title = document.createElement('h2'); title.id = 'material-library-title'; title.textContent = 'Materiais offline';
    const description = document.createElement('p'); description.textContent = 'Continua a estudar mesmo quando a ligação falhar.';
    titleWrap.append(title, description);
    const closeButton = document.createElement('button'); closeButton.className = 'material-library-close'; closeButton.type = 'button'; closeButton.setAttribute('aria-label', 'Fechar biblioteca'); closeButton.textContent = '×';
    header.append(titleWrap, closeButton);
    const list = document.createElement('div'); list.className = 'material-library-list'; list.setAttribute('aria-live', 'polite');
    dialog.append(header, list); overlay.append(dialog);
    document.body.classList.add('material-reader-open');
    document.body.append(overlay);
    return { overlay, dialog, list, closeButton, returnFocus: document.activeElement };
  }

  function closeLibrary() {
    const state = ownState.library;
    if (!state) return;
    state.overlay.remove();
    ownState.library = null;
    if (!ownState.reader) document.body.classList.remove('material-reader-open');
    if (state.returnFocus?.isConnected) state.returnFocus.focus();
  }

  async function ensureLocalLibraryCopy(record, accountId = userId()) {
    if (record?.content instanceof Blob && record.content.size) return record;
    if (!navigator.onLine) throw new Error('Liga-te ? internet para transferir este material para este dispositivo.');
    const mediaId = String(record?.mediaId || '');
    if (!mediaId || !accountId) throw new Error('N?o foi poss?vel identificar este material ou a conta.');

    const existing = await window.ImpactaOffline?.getMaterialForAccount?.(mediaId, accountId);
    if (existing?.content instanceof Blob && existing.content.size) return existing;

    const { blob } = await fetchMaterial({ dataset: { materialId: mediaId } }, 'offline');
    const saved = await window.ImpactaOffline?.saveMaterial?.({
      id: offlineKey(mediaId, accountId),
      mediaId,
      postId: record.postId,
      userId: accountId,
      savedByUserId: accountId,
      authorId: record.authorId,
      title: record.title,
      savedBy: window.IMPACTA_DATA?.currentUser?.displayName || 'Membro Impactaao',
      filename: record.filename,
      accountSynced: true,
      savedAt: record.savedAt,
      blob
    });
    if (!saved) throw new Error('O ficheiro foi recebido, mas n?o foi poss?vel guard?-lo neste dispositivo. Verifica o espa?o dispon?vel.');
    const local = await window.ImpactaOffline?.getMaterialForAccount?.(mediaId, accountId);
    if (!local?.content) throw new Error('N?o foi poss?vel confirmar a c?pia neste dispositivo.');
    return local;
  }

  async function synchronizeLibraryForDevice(accountId) {
    const localMaterials = await window.ImpactaOffline?.listSavedMaterials?.(accountId) || [];
    const localByMedia = new Map(localMaterials.map((record) => [String(record.mediaId || ''), record]).filter(([id]) => id));
    if (!navigator.onLine || !window.ImpactaApi?.offlineLibrary) {
      return { records: localMaterials, status: 'Est?s sem liga??o. Os materiais guardados noutros dispositivos aparecem quando a biblioteca voltar a sincronizar.' };
    }

    let remoteMaterials;
    try {
      remoteMaterials = await fetchAccountLibrary();
    } catch (_) {
      return { records: localMaterials, status: 'N?o foi poss?vel sincronizar a biblioteca agora. As c?pias deste dispositivo continuam dispon?veis.' };
    }
    if (!remoteMaterials) return { records: localMaterials, status: '' };

    const remoteByMedia = new Map(remoteMaterials.map((record) => [String(record.mediaId || ''), {
      ...record,
      id: offlineKey(record.mediaId, accountId),
      userId: accountId,
      savedByUserId: accountId,
      content: null
    }]).filter(([id]) => id));
    accountSavedMediaIds.clear();
    remoteByMedia.forEach((_, id) => accountSavedMediaIds.add(id));

    // Sync legacy device-only saves once, then respect removals made on another device.
    for (const local of localMaterials) {
      const mediaId = String(local.mediaId || "");
      if (!mediaId) continue;
      if (remoteByMedia.has(mediaId)) {
        if (!local.accountSynced) await window.ImpactaOffline?.markMaterialAccountSynced?.(local.id);
        continue;
      }
      if (local.accountSynced) {
        await window.ImpactaOffline?.deleteMaterial?.(local.id);
        continue;
      }
      if (!local.postId) continue;
      try {
        const response = await window.ImpactaApi.saveOfflineLibraryMaterial(local.postId, mediaId);
        const saved = response?.material;
        if (saved?.mediaId) {
          await window.ImpactaOffline?.markMaterialAccountSynced?.(local.id);
          const id = String(saved.mediaId);
          accountSavedMediaIds.add(id);
          remoteByMedia.set(id, {
            ...saved, savedAt: local.savedAt, id: offlineKey(id, accountId),
            userId: accountId, savedByUserId: accountId, content: local.content
          });
        }
      } catch (_) {
        // Keep unsynchronized legacy copies if the source is no longer visible.
      }
    }
    let pendingDownloads = 0;
    for (const [mediaId, remote] of remoteByMedia) {
      let local = localByMedia.get(mediaId);
      if (!local?.content) {
        try {
          local = await ensureLocalLibraryCopy(remote, accountId);
          localByMedia.set(mediaId, local);
        } catch (_) {
          pendingDownloads += 1;
        }
      }
      if (local?.content) {
        remoteByMedia.set(mediaId, {
          ...remote,
          ...local,
          id: offlineKey(mediaId, accountId),
          postId: remote.postId || local.postId,
          mediaId,
          savedAt: local.savedAt || remote.savedAt,
          content: local.content
        });
      }
    }

    const records = [...remoteByMedia.values()];
    for (const local of localMaterials) {
      const mediaId = String(local.mediaId || '');
      if (!remoteByMedia.has(mediaId) && !local.accountSynced) records.push(local);
    }
    records.sort((a, b) => String(b.savedAt || '').localeCompare(String(a.savedAt || '')));
    return {
      records,
      status: pendingDownloads
        ? pendingDownloads + (pendingDownloads === 1
          ? ' material est\u00e1 na tua biblioteca, mas n\u00e3o foi poss\u00edvel transferi-lo agora. Tenta novamente com a internet ligada.'
          : ' materiais est\u00e3o na tua biblioteca, mas n\u00e3o foi poss\u00edvel transferi-los agora. Tenta novamente com a internet ligada.')
        : ''
    };
  }

  async function openSavedRecord(record) {
    try {
      const local = await ensureLocalLibraryCopy(record, userId());
      accountSavedMediaIds.add(String(record.mediaId || local.mediaId || ''));
      await refreshLibraryCount();
      closeLibrary();
      if (/\.epub$/i.test(local.filename || '')) {
        triggerBlobDownload(local.content, local.filename);
        return;
      }
      await openReader(null, local);
    } catch (error) {
      notify('error', error.message || 'N?o foi poss?vel abrir este material neste dispositivo.');
    }
  }

  async function openLibrary() {
    if (ownState.library) closeLibrary();
    const state = createLibraryShell();
    ownState.library = state;
    state.closeButton.addEventListener('click', closeLibrary);
    state.overlay.addEventListener('click', (event) => { if (event.target === state.overlay) closeLibrary(); });
    state.list.innerHTML = '<div class="material-library-loading"><span class="material-reader-spinner" aria-hidden="true"></span><span>A procurar materiais guardados?</span></div>';

    const accountId = userId();
    const library = await synchronizeLibraryForDevice(accountId);
    if (ownState.library !== state) return;
    state.list.replaceChildren();
    if (library.status) {
      const status = document.createElement('p');
      status.className = 'material-library-sync-note';
      status.setAttribute('role', 'status');
      status.textContent = library.status;
      state.list.append(status);
    }
    const records = library.records;
    if (!records.length) {
      const empty = document.createElement('div'); empty.className = 'material-library-empty';
      empty.innerHTML = '<span aria-hidden="true">?</span><strong>A tua biblioteca est? ? espera</strong><p>Guarda um PDF ou e-book no cart?o do material para poderes continuar a ler offline.</p>';
      state.list.append(empty);
    } else {
      records.forEach((record) => {
        const item = document.createElement('article'); item.className = 'material-library-item';
        const badge = document.createElement('span'); badge.className = 'material-library-file-badge'; badge.textContent = /\.epub$/i.test(record.filename || '') ? 'EPUB' : 'PDF';
        const details = document.createElement('div'); details.className = 'material-library-item__details';
        const name = document.createElement('strong'); name.textContent = record.title || record.filename || 'Material de estudo';
        const date = record.savedAt ? new Date(record.savedAt).toLocaleDateString(window.I18n?.currentLang || 'pt-AO') : '';
        const meta = document.createElement('small'); meta.textContent = formatSize(record.size) + (date ? ' ? Guardado ' + date : '');
        details.append(name, meta);
        const actions = document.createElement('div'); actions.className = 'material-library-item__actions';
        const read = document.createElement('button'); read.type = 'button'; read.className = 'material-library-read'; read.textContent = record.content ? 'Ler' : 'Transferir e ler';
        read.addEventListener('click', async () => {
          read.disabled = true;
          read.classList.add('is-loading');
          try { await openSavedRecord(record); }
          finally { read.disabled = false; read.classList.remove('is-loading'); }
        });
        const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'material-library-remove'; remove.setAttribute('aria-label', 'Remover ' + (record.title || record.filename)); remove.textContent = '?';
        remove.addEventListener('click', async () => {
          remove.disabled = true;
          try {
            if (navigator.onLine && window.ImpactaApi?.removeOfflineLibraryMaterial && record.mediaId) {
              await window.ImpactaApi.removeOfflineLibraryMaterial(record.mediaId);
              accountSavedMediaIds.delete(String(record.mediaId));
            } else if (record.mediaId && accountSavedMediaIds.has(String(record.mediaId))) {
              throw new Error('Liga-te ? internet para remover este material de todos os teus dispositivos.');
            }
            const removed = await window.ImpactaOffline?.deleteMaterial?.(record.id);
            if (!removed) throw new Error('N?o foi poss?vel remover a c?pia guardada neste dispositivo.');
            item.remove();
            if (!state.list.querySelector('.material-library-item')) void openLibrary();
            await refreshLibraryCount();
          } catch (error) {
            notify('error', error.message || 'N?o foi poss?vel remover este material da biblioteca.');
            remove.disabled = false;
          }
        });
        actions.append(read, remove); item.append(badge, details, actions); state.list.append(item);
      });
    }
    await refreshLibraryCount();
    state.closeButton.focus();
  }

  function handleReaderAction(button) {
    const state = ownState.reader;
    if (!state) return;
    const action = button.dataset.readerAction;
    if (action === 'previous' || action === 'next') {
      state.page = Math.max(1, state.page + (action === 'next' ? 1 : -1));
      state.pageNode.textContent = String(state.page);
      state.frame.src = `${state.sourceUrl}#toolbar=1&navpanes=0&view=FitH&page=${state.page}&zoom=${state.zoom}`;
    } else if (action === 'zoom-in' || action === 'zoom-out') {
      state.zoom = Math.min(200, Math.max(60, state.zoom + (action === 'zoom-in' ? 20 : -20)));
      state.zoomNode.textContent = `${state.zoom}%`;
      state.frame.src = `${state.sourceUrl}#toolbar=1&navpanes=0&view=FitH&page=${state.page}&zoom=${state.zoom}`;
    } else if (action === 'close') close();
    else if (action === 'download' && state.card) void downloadMaterial(state.card);
    else if (action === 'download' && state.record) triggerBlobDownload(state.record.content, state.record.filename);
    else if (action === 'offline' && state.card) void saveOffline(state.card);
  }

  function handleClick(event) {
    const retryButton = event.target.closest('[data-reader-retry]');
    if (retryButton && ownState.reader?.card) {
      event.preventDefault();
      void openReader(ownState.reader.card);
      return;
    }
    const readerAction = event.target.closest('[data-reader-action]');
    if (readerAction) {
      event.preventDefault(); event.stopPropagation(); handleReaderAction(readerAction); return;
    }
    const closeButton = event.target.closest('[data-reader-close]');
    if (closeButton) { event.preventDefault(); close(); return; }
    const actionButton = event.target.closest('[data-material-action]');
    if (!actionButton) return;
    event.preventDefault(); event.stopPropagation();
    const action = actionButton.dataset.materialAction;
    if (action === 'library') { void openLibrary(); return; }
    const card = getCard(actionButton);
    if (!card) return;
    if (action === 'read') {
      if (card.dataset.materialFormat === 'PDF') {
        void downloadMaterial(card);
        return;
      }
      if (actionButton.dataset.externalReader) void openEpub(card);
      else void openReader(card);
    } else if (action === 'offline') void saveOffline(card);
    else if (action === 'download') void downloadMaterial(card);
  }

  function init() {
    if (ownState.observer || !document.documentElement) return;
    document.addEventListener('click', handleClick);
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') { close(); closeLibrary(); return; }
      if (!ownState.reader || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
      const state = ownState.reader;
      state.page = Math.max(1, state.page + (event.key === 'ArrowRight' ? 1 : -1));
      state.pageNode.textContent = String(state.page);
      state.frame.src = `${state.sourceUrl}#toolbar=1&navpanes=0&view=FitH&page=${state.page}&zoom=${state.zoom}`;
    });
    ownState.observer = new MutationObserver(() => scanCards());
    ownState.observer.observe(document.documentElement, { childList: true, subtree: true });
    scanCards();
    window.addEventListener('impacta:app-ready', () => {
      void syncLegacyOfflineMaterials(userId()).catch(() => {});
    });
    window.addEventListener('online', () => {
      void syncLegacyOfflineMaterials(userId()).catch(() => {});
    });
    if (window.IMPACTA_DATA?.currentUser?.id) {
      void syncLegacyOfflineMaterials(userId()).catch(() => {});
    }
  }

  const DocPreviewModal = { init, close, open: openReader };
  window.DocPreviewModal = DocPreviewModal;
  window.ImpactaDownload = {
    openRealFile(url) {
      if (!url) { notify('info', 'Este conteúdo ainda não tem um ficheiro disponível.'); return false; }
      window.open(window.ImpactaApi?.mediaUrl(url) || url, '_blank', 'noopener,noreferrer');
      return true;
    },
    downloadPdf(filename, _title, mediaAssetId) { return mediaAssetId ? window.open(apiUrl(`/media/${encodeURIComponent(mediaAssetId)}?download=1`), '_blank', 'noopener,noreferrer') : false; },
    downloadVideo(filename, _title, mediaAssetId) { return this.downloadPdf(filename, _title, mediaAssetId); },
    downloadImage(filename, mediaAssetId) { return this.downloadPdf(filename, '', mediaAssetId); },
    downloadAudio(filename, mediaAssetId) { return this.downloadPdf(filename, '', mediaAssetId); }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
