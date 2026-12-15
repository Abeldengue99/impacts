(function () {
  'use strict';

  const userId = () => String(window.IMPACTA_DATA?.currentUser?.id || '');
  const localId = (type, id) => `${userId()}:${type}:${id}`;
  const fallbackKey = (accountId, type, id) => `impacta_learning_progress:${accountId}:${type}:${id}`;
  const timers = new Map();
  const lastCheckpoint = new Map();

  function readFallback(accountId, contentType, contentId) {
    try {
      const value = localStorage.getItem(fallbackKey(accountId, contentType, contentId));
      return value ? JSON.parse(value) : null;
    } catch (_) { return null; }
  }

  function listFallback(accountId) {
    const rows = [];
    const prefix = `impacta_learning_progress:${accountId}:`;
    try {
      for (let index = 0; index < localStorage.length; index += 1) {
        const key = localStorage.key(index);
        if (!key?.startsWith(prefix)) continue;
        try {
          const row = JSON.parse(localStorage.getItem(key) || 'null');
          if (row && String(row.userId) === String(accountId)) rows.push(row);
        } catch (_) { /* Ignora registos locais incompletos. */ }
      }
    } catch (_) { /* O navegador pode bloquear o armazenamento local. */ }
    return rows;
  }

  async function getLocalProgress(accountId, contentType, contentId) {
    let indexed = null;
    try { indexed = await window.ImpactaOffline?.getLocalLearningProgress?.(accountId, contentType, contentId); } catch (_) {}
    const fallback = readFallback(accountId, contentType, contentId);
    if (!indexed) return fallback;
    if (!fallback) return indexed;
    return Number(fallback.revision || 0) > Number(indexed.revision || 0) ? fallback : indexed;
  }

  async function getLocalProgressList(accountId) {
    let indexed = [];
    try { indexed = await window.ImpactaOffline?.getLocalLearningProgressList?.(accountId) || []; } catch (_) {}
    const byId = new Map(indexed.map((row) => [String(row.id), row]));
    listFallback(accountId).forEach((row) => {
      const previous = byId.get(String(row.id));
      if (!previous || Number(row.revision || 0) >= Number(previous.revision || 0)) byId.set(String(row.id), row);
    });
    return [...byId.values()];
  }

  async function saveLocalProgress(record) {
    let stored = false;
    try {
      localStorage.setItem(fallbackKey(record.userId, record.contentType, record.contentId), JSON.stringify(record));
      stored = true;
    } catch (_) { /* Continua a tentar IndexedDB. */ }
    try {
      if (await window.ImpactaOffline?.saveLocalLearningProgress?.(record)) stored = true;
    } catch (_) { /* O fallback local continua disponível. */ }
    return stored;
  }

  const LearningProgress = {
    async load(contentType, contentId) {
      const accountId = userId();
      if (!accountId || !contentId) return null;
      let local = await getLocalProgress(accountId, contentType, contentId);
      if (navigator.onLine && window.ImpactaApi?.getLearningProgress) {
        try {
          const response = await window.ImpactaApi.getLearningProgress(contentType, contentId);
          const remote = response?.progress?.[0] || null;
          if (remote && local?.pendingSync && Number(remote.revision) > Number(local.revision || 0)) {
            const mergedNotes = [remote.notes, local.notes].filter(Boolean).filter((value, index, array) => array.indexOf(value) === index).join('\n\n');
            local = {
              ...remote, ...local, id: localId(contentType, contentId), userId: accountId,
              notes: mergedNotes, revision: Number(remote.revision) + 1, pendingSync: true
            };
            await saveLocalProgress(local);
            void this.syncOne(local);
          } else if (remote && !local?.pendingSync) {
            local = { ...remote, id: localId(contentType, contentId), userId: accountId, pendingSync: false };
            await saveLocalProgress(local);
          }
        } catch (_) { /* Mantém o ponto local até a API voltar. */ }
      }
      return local;
    },

    async save(contentType, contentId, values) {
      const accountId = userId();
      if (!accountId || !contentId) return null;
      const previous = await getLocalProgress(accountId, contentType, contentId);
      const record = {
        ...previous,
        id: localId(contentType, contentId), userId: accountId, contentType, contentId,
        positionSeconds: Math.max(0, Number(values.positionSeconds || 0)),
        durationSeconds: Math.max(0, Number(values.durationSeconds || 0)),
        notes: String(values.notes || '').slice(0, 3000),
        revision: Math.max(Number(previous?.revision || 0), Number(values.revision || 0)) + 1,
        updatedAt: new Date().toISOString(), pendingSync: true
      };
      record.localStored = await saveLocalProgress(record);
      window.dispatchEvent(new CustomEvent('impacta:learning-progress-changed', { detail: record }));
      if (navigator.onLine) {
        const key = record.id;
        window.clearTimeout(timers.get(key));
        timers.set(key, window.setTimeout(() => void this.syncOne(record), 1200));
      }
      return record;
    },

    async saveNotes(contentId, video, notes) {
      const record = await this.save('reel', contentId, {
        positionSeconds: Number(video?.currentTime || 0),
        durationSeconds: Number(video?.duration || 0),
        notes
      });
      if (!record) return { saved: false, synced: false };
      const key = record.id;
      window.clearTimeout(timers.get(key));
      const synced = navigator.onLine ? await this.syncOne(record) : false;
      const localStored = Boolean(record.localStored);
      return {
        saved: synced || localStored, synced, syncError: record.syncError || null,
        record: synced ? { ...record, pendingSync: false } : record
      };
    },

    async listSavedNotes() {
      const accountId = userId();
      if (!accountId) return [];
      const byContent = new Map();
      const localRecords = await getLocalProgressList(accountId);
      localRecords
        .filter((item) => item.contentType === 'reel' && String(item.notes || '').trim())
        .forEach((item) => byContent.set(String(item.contentId), item));
      if (navigator.onLine && window.ImpactaApi?.getLearningProgress) {
        try {
          const response = await window.ImpactaApi.getLearningProgress('reel');
          const remoteRecords = Array.isArray(response?.progress) ? response.progress : [];
          remoteRecords.filter((item) => String(item.notes || '').trim()).forEach((item) => {
            const id = String(item.contentId || item.content_id || '');
            if (!id) return;
            const local = byContent.get(id);
            if (!local?.pendingSync && (!local || Date.parse(item.updatedAt || item.updated_at || 0) >= Date.parse(local.updatedAt || 0))) {
              byContent.set(id, { ...item, contentId: id, contentType: 'reel', pendingSync: false });
            }
          });
        } catch (_) { /* As notas locais continuam disponíveis sem rede. */ }
      }
      return [...byContent.values()].sort((a, b) => Date.parse(b.updatedAt || b.updated_at || 0) - Date.parse(a.updatedAt || a.updated_at || 0));
    },

    async syncOne(record) {
      if (!navigator.onLine || !record?.contentId || !window.ImpactaApi?.saveLearningProgress) return false;
      try {
        const result = await window.ImpactaApi.saveLearningProgress(record.contentType, record.contentId, {
          positionSeconds: record.positionSeconds, durationSeconds: record.durationSeconds,
          notes: record.notes, revision: record.revision
        });
        const saved = result?.progress;
        if (!saved) {
          record.syncError = 'A API nao confirmou a gravacao das notas.';
          return false;
        }
        const local = { ...saved, id: record.id, userId: record.userId, pendingSync: false };
        await saveLocalProgress(local);
        window.dispatchEvent(new CustomEvent('impacta:learning-progress-synced', { detail: local }));
        return true;
      } catch (error) {
        record.syncError = error?.message || 'Nao foi possivel sincronizar as notas.';
        return false;
      }
    },

    async syncPending() {
      if (!navigator.onLine || !userId()) return;
      const records = await getLocalProgressList(userId());
      for (const record of records.filter((item) => item.pendingSync)) {
        if (!navigator.onLine) break;
        await this.syncOne(record);
      }
    },

    async prepareVideo(video, postId, notesElement) {
      const progress = await this.load('reel', postId);
      if (progress && Number(progress.positionSeconds) > 0) {
        const duration = Number(video.duration || progress.durationSeconds || 0);
        const position = Number(progress.positionSeconds);
        if (position < duration - 2) video.currentTime = position;
      }
      if (notesElement && progress?.notes) notesElement.value = progress.notes;
      return progress;
    },

    checkpointVideo(video, postId, notes = '') {
      if (!video || !postId || !Number.isFinite(video.currentTime)) return;
      const key = String(postId);
      const current = Number(video.currentTime || 0);
      if (!video.paused && current - Number(lastCheckpoint.get(key) || 0) < 8) return;
      lastCheckpoint.set(key, current);
      void this.save('reel', postId, { positionSeconds: current, durationSeconds: Number(video.duration || 0), notes });
    }
  };

  window.ImpactaLearningProgress = LearningProgress;
  window.addEventListener('online', () => void LearningProgress.syncPending());
  window.addEventListener('impacta:app-ready', () => void LearningProgress.syncPending());
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => void LearningProgress.syncPending(), { once: true });
  else void LearningProgress.syncPending();
})();
