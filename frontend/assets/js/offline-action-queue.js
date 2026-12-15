(function () {
  'use strict';

  const api = () => window.ImpactaApi;
  const currentUserId = () => String(window.IMPACTA_DATA?.currentUser?.id || '');
  const makeId = () => window.crypto?.randomUUID?.() || 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (letter) => {
    const random = Math.random() * 16 | 0;
    return (letter === 'x' ? random : (random & 3 | 8)).toString(16);
  });
  const emit = () => window.dispatchEvent(new CustomEvent('impacta:offline-queue-changed'));
  const maxBytesByKind = Object.freeze({ photo: 5 * 1024 * 1024, video: 25 * 1024 * 1024, ebook: 20 * 1024 * 1024, audio: 10 * 1024 * 1024 });
  const fileKind = (file) => {
    const type = String(file?.type || '').toLowerCase();
    if (type.startsWith('image/')) return 'photo';
    if (type.startsWith('video/')) return 'video';
    if (type.startsWith('audio/')) return 'audio';
    if (type === 'application/pdf' || type === 'application/epub+zip') return 'ebook';
    // Alguns navegadores, sobretudo em telemóveis, não preenchem o MIME.
    // O servidor valida o conteúdo real do ficheiro durante o upload.
    const extension = String(file?.name || '').split('.').pop()?.toLowerCase();
    if (['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'tif', 'tiff'].includes(extension)) return 'photo';
    if (['mp4', 'm4v', 'mov', 'webm', 'avi'].includes(extension)) return 'video';
    if (['wav', 'flac', 'ogg', 'oga', 'mp3', 'mpeg', 'mpga', 'aac', 'm4a', 'opus'].includes(extension)) return 'audio';
    if (['pdf', 'epub'].includes(extension)) return 'ebook';
    throw new Error('Este formato ainda não pode ficar na fila offline.');
  };
  const isConnectionFailure = (error) => !navigator.onLine
    || (error instanceof TypeError && /fetch|network|load/i.test(error.message || ''))
    || error?.status === 0
    || ['ENETWORK', 'ETIMEDOUT', 'ECONNRESET', 'OFFLINE'].includes(String(error?.code || '').toUpperCase());

  const Queue = {
    isConnectionFailure,
    flushing: false,

    async enqueue(type, payload, files = []) {
      const userId = currentUserId();
      if (!userId || !window.ImpactaOffline?.saveQueuedAction) {
        throw new Error('Inicia sessão e confirma que o armazenamento local está disponível.');
      }
      if (!['post', 'comment', 'message', 'newConversation'].includes(type)) {
        throw new Error('Este tipo de acção não pode ser guardado para envio posterior.');
      }
      const normalizedFiles = (Array.isArray(files) ? files : [files]).filter((file) => file instanceof Blob);
      const totalBytes = normalizedFiles.reduce((sum, file) => sum + file.size, 0);
      const budget = Number(window.IMPACTA_DATA?.currentUser?.learningPreferences?.offlineBudgetMb || 250) * 1024 * 1024;
      if (totalBytes > budget) {
        throw new Error('Os anexos ultrapassam o limite de armazenamento offline escolhido.');
      }
      normalizedFiles.forEach((file) => {
        const kind = fileKind(file);
        if (file.size > maxBytesByKind[kind]) {
          const maxMb = maxBytesByKind[kind] / (1024 * 1024);
          throw new Error(`Este anexo excede o limite de ${maxMb} MB aceite pela plataforma.`);
        }
      });
      const [savedMaterials, queuedActions] = await Promise.all([
        window.ImpactaOffline?.listSavedMaterials?.(userId) || Promise.resolve([]),
        this.list()
      ]);
      const materialBytes = savedMaterials.reduce((sum, item) => sum + Number(item.content?.size || 0), 0);
      const queuedBytes = queuedActions.reduce((sum, item) => sum + (item.files || []).reduce((fileSum, file) => fileSum + Number(file.blob?.size || 0), 0), 0);
      if (materialBytes + queuedBytes + totalBytes > budget) {
        throw new Error('A fila ultrapassaria o limite de armazenamento offline escolhido. Remove materiais ou acoes pendentes e tenta novamente.');
      }
      const action = {
        id: payload.clientActionId || makeId(), userId, type, payload: { ...payload },
        files: normalizedFiles.map((blob) => ({ blob, name: blob.name || 'anexo', mimeType: blob.type || 'application/octet-stream' })),
        mediaAssetIds: [...new Set([
          ...(Array.isArray(payload.mediaAssetIds) ? payload.mediaAssetIds : []),
          ...(payload.mediaAssetId ? [payload.mediaAssetId] : [])
        ].filter(Boolean))], attempts: 0, status: 'pending',
        createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
      };
      const saved = await window.ImpactaOffline.saveQueuedAction(action);
      if (!saved) throw new Error('Não foi possível guardar esta acção neste dispositivo. Liberta espaço e tenta novamente.');
      emit();
      if (navigator.onLine) void this.flush();
      return action;
    },

    async list() {
      return window.ImpactaOffline?.getQueuedActions?.(currentUserId()) || [];
    },

    async _uploadAttachments(action) {
      const uploadedIds = [...(action.mediaAssetIds || [])];
      for (let index = 0; index < (action.files || []).length; index += 1) {
        const file = action.files[index];
        const upload = new File([file.blob], file.name || 'anexo', { type: file.mimeType || file.blob.type });
        const kind = fileKind(upload);
        const scope = action.type === 'message' || action.type === 'newConversation' ? 'conversation' : 'post';
        let media = uploadedIds[index]
          ? await api().mediaStatus(uploadedIds[index])
          : await api().uploadMedia(upload, kind, scope);
        if (!media?.id) throw new Error('O servidor não confirmou o anexo.');
        uploadedIds[index] = media.id;
        action.mediaAssetIds = uploadedIds;
        await window.ImpactaOffline.saveQueuedAction(action);
        if (media.status === 'quarantined') {
          for (let attempt = 0; attempt < 30 && media.status === 'quarantined'; attempt += 1) {
            await new Promise((resolve) => window.setTimeout(resolve, 1200));
            media = await api().mediaStatus(uploadedIds[index]);
          }
        }
        if (media.status === 'rejected') {
          const error = new Error('O servidor rejeitou este anexo. Remove a acao pendente e escolhe outro ficheiro.');
          error.code = 'EATTACHMENTREJECTED';
          throw error;
        }
        if (media.status !== 'ready') throw new Error('O anexo ainda está a ser validado. A fila tentará novamente.');
      }
      return uploadedIds;
    },

    async _send(action) {
      const uploadedIds = await this._uploadAttachments(action);
      const payloadIds = [...(Array.isArray(action.payload.mediaAssetIds) ? action.payload.mediaAssetIds : [])];
      if (action.payload.mediaAssetId && !payloadIds.includes(action.payload.mediaAssetId)) payloadIds.unshift(action.payload.mediaAssetId);
      const mediaAssetIds = [...new Set([...payloadIds, ...uploadedIds].filter(Boolean))];
      const mediaAssetId = action.payload.mediaAssetId || mediaAssetIds[0] || null;
      if (action.type === 'post') {
        return api().createPost(action.payload.content, action.payload.subject, {
          type: action.payload.postType || 'standard', mediaAssetId, mediaAssetIds,
          clientActionId: action.id
        });
      }
      if (action.type === 'comment') {
        return api().addComment(action.payload.postId, action.payload.content, mediaAssetId, action.id);
      }
      if (action.type === 'message') {
        return api().sendMessage(action.payload.conversationId, action.payload.body, mediaAssetId, action.id);
      }
      if (action.type === 'newConversation') {
        return api().startConversation(action.payload.userId, action.payload.body, action.id);
      }
      throw new Error('Acção offline desconhecida.');
    },

    async flush() {
      if (this.flushing || !navigator.onLine || !currentUserId() || !api()) return;
      this.flushing = true;
      try {
        const actions = (await this.list()).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
        for (const action of actions) {
          if (!navigator.onLine) break;
          if (action.status === 'failed') continue;
          action.status = 'sending';
          action.attempts = Number(action.attempts || 0) + 1;
          await window.ImpactaOffline.saveQueuedAction(action);
          emit();
          try {
            const response = await this._send(action);
            await window.ImpactaOffline.deleteQueuedAction(action.id);
            emit();
            window.dispatchEvent(new CustomEvent('impacta:queued-action-synced', { detail: { action, response } }));
          } catch (error) {
            const permanentClientError = error.code === 'EATTACHMENTREJECTED'
              || Number(error.status) >= 400 && Number(error.status) < 500
              || !Number.isFinite(Number(error.status)) && !this.isConnectionFailure(error);
            action.status = permanentClientError ? 'failed' : 'pending';
            action.lastError = error.message || 'Envio adiado.';
            await window.ImpactaOffline.saveQueuedAction(action);
            emit();
            if (!navigator.onLine || this.isConnectionFailure(error)) break;
          }
        }
      } finally {
        this.flushing = false;
      }
    },

    async updateStatus(root = document) {
      const nodes = [...root.querySelectorAll('[data-offline-queue-status]')];
      if (root.matches?.('[data-offline-queue-status]')) nodes.unshift(root);
      const actions = await this.list();
      const sending = actions.filter((action) => action.status === 'sending').length;
      const waiting = actions.filter((action) => action.status === 'pending').length;
      const failed = actions.filter((action) => action.status === 'failed').length;
      const latestError = actions.find((action) => action.lastError)?.lastError || '';
      nodes.forEach((node) => {
        const summary = [];
        if (sending) summary.push(`${sending} a enviar`);
        if (waiting) summary.push(`${waiting} por enviar`);
        if (failed) summary.push(`${failed} com erro`);
        node.textContent = summary.length
          ? `${summary.join(' \u00b7 ')}${!navigator.onLine && waiting ? ' \u00b7 Aguardam liga\u00e7\u00e3o.' : '.'}`
          : 'N\u00e3o h\u00e1 ac\u00e7\u00f5es pendentes.';
        node.title = latestError ? `O envio mais recente falhou: ${latestError}` : '';
        node.dataset.pendingCount = String(waiting + sending);
      });
      root.querySelectorAll?.('[data-offline-queue-sync]').forEach((button) => {
        button.disabled = !navigator.onLine || waiting === 0;
        button.textContent = waiting ? `Sincronizar ${waiting}` : failed ? `${failed} com erro` : 'Tudo sincronizado';
      });
      root.querySelectorAll?.('[data-offline-queue-items]').forEach((list) => {
        list.replaceChildren();
        actions.forEach((action) => {
          const row = document.createElement('div');
          row.className = 'impacta-queued-action';
          const summary = document.createElement('span');
          const label = ({ post: 'Publica\u00e7\u00e3o', comment: 'Coment\u00e1rio', message: 'Mensagem', newConversation: 'Nova conversa' })[action.type] || 'Ac\u00e7\u00e3o';
          summary.textContent = `${label}: ${action.status === 'failed' ? action.lastError || 'N\u00e3o foi poss\u00edvel enviar.' : action.status === 'sending' ? 'A enviar...' : 'A aguardar liga\u00e7\u00e3o.'}`;
          row.append(summary);
          if (action.status === 'failed') {
            const retry = document.createElement('button');
            retry.type = 'button'; retry.className = 'btn btn--outline btn--sm';
            retry.dataset.offlineQueueRetry = action.id; retry.textContent = 'Tentar novamente';
            row.append(retry);
          }
          const remove = document.createElement('button');
          remove.type = 'button'; remove.className = 'btn btn--outline btn--sm';
          remove.dataset.offlineQueueRemove = action.id; remove.textContent = 'Remover';
          remove.disabled = action.status === 'sending';
          row.append(remove);
          list.append(row);
        });
      });
    }
  };

  window.ImpactaActionQueue = Queue;
  window.addEventListener('online', () => void Queue.flush());
  window.addEventListener('impacta:app-ready', () => { void Queue.flush(); void Queue.updateStatus(); });
  window.addEventListener('impacta:offline-queue-changed', () => void Queue.updateStatus());
  window.addEventListener('impacta:settings-opened', () => void Queue.updateStatus());
  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-offline-queue-sync]');
    if (button) { event.preventDefault(); void Queue.flush(); return; }
    const retry = event.target.closest('[data-offline-queue-retry]');
    if (retry) {
      event.preventDefault();
      void Queue.list().then((actions) => {
        const action = actions.find((item) => item.id === retry.dataset.offlineQueueRetry);
        if (!action) return;
        action.status = 'pending'; action.lastError = '';
        return window.ImpactaOffline.saveQueuedAction(action).then(() => { emit(); return Queue.flush(); });
      });
      return;
    }
    const remove = event.target.closest('[data-offline-queue-remove]');
    if (remove) {
      event.preventDefault();
      void Promise.resolve(window.ImpactaOffline?.deleteQueuedAction?.(remove.dataset.offlineQueueRemove)).then(emit);
    }
  });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => void Queue.flush(), { once: true });
  else void Queue.flush();
})();
