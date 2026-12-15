/* ============================================================
   IMPACTAAO — Acesso offline a materiais de estudo (IndexedDB)
   Permite guardar e consultar materiais de estudo sem gastar dados móveis.
   ============================================================ */

const ImpactaOffline = {
  dbName: 'impacta_offline_apontamentos_db',
  dbVersion: 3,
  storeName: 'apontamentos',
  actionStoreName: 'pendingActions',
  progressStoreName: 'learningProgress',
  db: null,
  opening: null,

  async init() {
    if (this.db) return true;
    if (this.opening) return this.opening;
    if (!('indexedDB' in window)) {
      console.warn('[IMPACTAAO Offline] IndexedDB não suportado neste navegador.');
      return false;
    }

    this.opening = new Promise((resolve) => {
      const request = indexedDB.open(this.dbName, this.dbVersion);

      request.onupgradeneeded = (e) => {
        const db = e.target.result;
        let store;
        if (!db.objectStoreNames.contains(this.storeName)) {
          store = db.createObjectStore(this.storeName, { keyPath: 'id' });
        } else {
          store = e.target.transaction.objectStore(this.storeName);
        }
        if (!store.indexNames.contains('title')) store.createIndex('title', 'title', { unique: false });
        if (!store.indexNames.contains('savedAt')) store.createIndex('savedAt', 'savedAt', { unique: false });
        if (!store.indexNames.contains('savedByUserId')) store.createIndex('savedByUserId', 'savedByUserId', { unique: false });
        const actions = db.objectStoreNames.contains(this.actionStoreName)
          ? e.target.transaction.objectStore(this.actionStoreName)
          : db.createObjectStore(this.actionStoreName, { keyPath: 'id' });
        if (!actions.indexNames.contains('userId')) actions.createIndex('userId', 'userId', { unique: false });
        if (!actions.indexNames.contains('createdAt')) actions.createIndex('createdAt', 'createdAt', { unique: false });
        const progress = db.objectStoreNames.contains(this.progressStoreName)
          ? e.target.transaction.objectStore(this.progressStoreName)
          : db.createObjectStore(this.progressStoreName, { keyPath: 'id' });
        if (!progress.indexNames.contains('userId')) progress.createIndex('userId', 'userId', { unique: false });
        if (!progress.indexNames.contains('updatedAt')) progress.createIndex('updatedAt', 'updatedAt', { unique: false });
      };

      request.onsuccess = (e) => {
        this.db = e.target.result;
        this.db.onversionchange = () => {
          this.db.close();
          this.db = null;
        };
        console.log('[IMPACTAAO Offline] IndexedDB inicializado com sucesso.');
        resolve(true);
      };

      request.onerror = (e) => {
        console.error('[IMPACTAAO Offline] Erro ao abrir IndexedDB:', e.target.error);
        resolve(false);
      };

      request.onblocked = () => {
        console.warn('[IMPACTAAO Offline] A base de dados está ocupada noutra janela.');
        resolve(false);
      };
    });
    try {
      const opened = await this.opening;
      if (opened) void this.ensurePersistentStorage();
      return opened;
    } finally {
      this.opening = null;
    }
  },

  async ensurePersistentStorage() {
    try {
      if (!navigator.storage?.persist) return false;
      if (await navigator.storage.persisted()) return true;
      return await navigator.storage.persist();
    } catch (error) {
      console.warn('[IMPACTAAO Offline] O navegador não permitiu fixar o armazenamento persistente.', error);
      return false;
    }
  },

  async saveApontamento(apontamento) {
    if (!this.db) await this.init();
    if (!this.db) return false;

    return new Promise((resolve) => {
      try {
        const tx = this.db.transaction(this.storeName, 'readwrite');
        const store = tx.objectStore(this.storeName);
        const record = {
          id: apontamento.id || apontamento.filename || `apontamento_${Date.now()}`,
          title: apontamento.title || 'Material de estudo',
          author: apontamento.author || 'Estudante Impactaao',
          filename: apontamento.filename || 'apontamento.pdf',
          size: apontamento.size || '4.8 MB',
          pages: apontamento.pages || 36,
          content: apontamento.content || null,
          savedAt: apontamento.savedAt || new Date().toISOString(),
          watermark: `Propriedade Académica de ${apontamento.author || 'Impactaao Angola'} • Protegido por Direitos Autorais`,
        };

        const req = store.put(record);
        req.onsuccess = () => {
          console.log(`[IMPACTAAO Offline] Material "${record.title}" guardado para acesso sem internet.`);
          resolve(true);
        };
        req.onerror = () => resolve(false);
      } catch (err) {
        console.error('[IMPACTAAO Offline] Erro ao guardar material de estudo:', err);
        resolve(false);
      }
    });
  },

  async saveMaterial(material) {
    if (!this.db) await this.init();
    const accountId = String(material?.savedByUserId || material?.userId || '');
    if (!this.db || typeof Blob === 'undefined' || !material?.id || !accountId || !(material.blob instanceof Blob) || !material.blob.size) return false;
    await this.ensurePersistentStorage();
    return new Promise((resolve) => {
      try {
        const tx = this.db.transaction(this.storeName, 'readwrite');
        tx.objectStore(this.storeName).put({
          id: material.id,
          mediaId: material.mediaId,
          postId: material.postId,
          userId: accountId,
          savedByUserId: accountId,
          authorId: String(material.authorId || ''),
          title: material.title || 'Material de estudo',
          savedBy: material.savedBy || 'Membro Impactaao',
          filename: material.filename || 'material.pdf',
          size: Number(material.blob.size || 0),
          mimeType: material.blob.type || 'application/pdf',
          content: material.blob,
          accountSynced: material.accountSynced === true,
          savedAt: material.savedAt || new Date().toISOString(),
          watermark: material.blob.type === 'application/pdf'
            ? `Cópia guardada por ${material.savedBy || 'Membro Impactaao'} · Impactaao`
            : 'Cópia offline para leitura'
        });
        tx.oncomplete = async () => {
          const persisted = await this.getMaterial(material.id);
          resolve(Boolean(persisted?.content && persisted.content.size === material.blob.size));
        };
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch (_) { resolve(false); }
    });
  },

  async getMaterial(id) {
    if (!this.db) await this.init();
    if (!this.db) return null;
    return new Promise((resolve) => {
      try {
        const tx = this.db.transaction(this.storeName, 'readonly');
        const request = tx.objectStore(this.storeName).get(id);
        request.onsuccess = () => resolve(typeof Blob !== 'undefined' && request.result?.content instanceof Blob ? request.result : null);
        request.onerror = () => resolve(null);
      } catch (_) { resolve(null); }
    });
  },

  async getMaterialForAccount(mediaId, userId) {
    const accountId = String(userId || '');
    const assetId = String(mediaId || '');
    if (!accountId || !assetId) return null;
    const normalizedId = `${accountId}:${assetId}`;
    const direct = await this.getMaterial(normalizedId);
    if (direct) return direct;

    const legacy = (await this.listSavedMaterials(accountId))
      .filter((record) => String(record.mediaId || '') === assetId)
      .sort((a, b) => String(b.savedAt || '').localeCompare(String(a.savedAt || '')))[0];
    if (!legacy) return null;

    const migrated = { ...legacy, id: normalizedId, userId: accountId, savedByUserId: accountId };
    return new Promise((resolve) => {
      try {
        const tx = this.db.transaction(this.storeName, 'readwrite');
        const store = tx.objectStore(this.storeName);
        if (legacy.id !== normalizedId) store.delete(legacy.id);
        store.put(migrated);
        tx.oncomplete = () => resolve(migrated);
        tx.onerror = () => resolve(legacy);
        tx.onabort = () => resolve(legacy);
      } catch (_) { resolve(legacy); }
    });
  },

  async listSavedMaterials(userId) {
    const records = await this.listSaved();
    const accountId = String(userId || '');
    if (!accountId) return [];
    return records.filter((record) => typeof Blob !== 'undefined' && record.mediaId && record.content instanceof Blob && String(record.savedByUserId || record.userId || '') === accountId);
  },

  async deleteMaterial(id) {
    return this.deleteApontamento(id);
  },

  async markMaterialAccountSynced(id) {
    if (!this.db) await this.init();
    if (!this.db || !id) return false;
    return new Promise((resolve) => {
      try {
        let updated = false;
        const tx = this.db.transaction(this.storeName, 'readwrite');
        const store = tx.objectStore(this.storeName);
        const request = store.get(String(id));
        request.onsuccess = () => {
          if (!request.result) return;
          updated = true;
          store.put({ ...request.result, accountSynced: true });
        };
        tx.oncomplete = () => resolve(updated);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch (_) { resolve(false); }
    });
  },

  async isApontamentosaved(id) {
    if (!this.db) await this.init();
    if (!this.db) return false;

    return new Promise((resolve) => {
      try {
        const tx = this.db.transaction(this.storeName, 'readonly');
        const store = tx.objectStore(this.storeName);
        const req = store.get(id);
        req.onsuccess = () => resolve(!!req.result);
        req.onerror = () => resolve(false);
      } catch (e) {
        resolve(false);
      }
    });
  },

  async listSaved() {
    if (!this.db) await this.init();
    if (!this.db) return [];

    return new Promise((resolve) => {
      try {
        const tx = this.db.transaction(this.storeName, 'readonly');
        const store = tx.objectStore(this.storeName);
        const req = store.getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => resolve([]);
      } catch (e) {
        resolve([]);
      }
    });
  },

  async deleteApontamento(id) {
    if (!this.db) await this.init();
    if (!this.db) return false;

    return new Promise((resolve) => {
      try {
        const tx = this.db.transaction(this.storeName, 'readwrite');
        const store = tx.objectStore(this.storeName);
        const req = store.delete(id);
        req.onsuccess = () => resolve(true);
        req.onerror = () => resolve(false);
      } catch (e) {
        resolve(false);
      }
    });
  },

  async saveQueuedAction(action) {
    if (!this.db) await this.init();
    if (!this.db || !action?.id || !action?.userId || !action?.type) return false;
    return new Promise((resolve) => {
      try {
        const tx = this.db.transaction(this.actionStoreName, 'readwrite');
        tx.objectStore(this.actionStoreName).put({ ...action, updatedAt: new Date().toISOString() });
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch (_) { resolve(false); }
    });
  },

  async getQueuedActions(userId) {
    if (!this.db) await this.init();
    if (!this.db || !userId) return [];
    return new Promise((resolve) => {
      try {
        const tx = this.db.transaction(this.actionStoreName, 'readonly');
        const request = tx.objectStore(this.actionStoreName).index('userId').getAll(String(userId));
        request.onsuccess = () => resolve(request.result || []);
        request.onerror = () => resolve([]);
      } catch (_) { resolve([]); }
    });
  },

  async deleteQueuedAction(id) {
    if (!this.db) await this.init();
    if (!this.db || !id) return false;
    return new Promise((resolve) => {
      try {
        const tx = this.db.transaction(this.actionStoreName, 'readwrite');
        tx.objectStore(this.actionStoreName).delete(String(id));
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch (_) { resolve(false); }
    });
  },

  async saveLocalLearningProgress(progress) {
    if (!this.db) await this.init();
    if (!this.db || !progress?.id || !progress?.userId) return false;
    return new Promise((resolve) => {
      try {
        const tx = this.db.transaction(this.progressStoreName, 'readwrite');
        tx.objectStore(this.progressStoreName).put({ ...progress, updatedAt: progress.updatedAt || new Date().toISOString() });
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch (_) { resolve(false); }
    });
  },

  async getLocalLearningProgress(userId, contentType, contentId) {
    if (!this.db) await this.init();
    if (!this.db || !userId || !contentType || !contentId) return null;
    const id = `${userId}:${contentType}:${contentId}`;
    return new Promise((resolve) => {
      try {
        const tx = this.db.transaction(this.progressStoreName, 'readonly');
        const request = tx.objectStore(this.progressStoreName).get(id);
        request.onsuccess = () => resolve(request.result || null);
        request.onerror = () => resolve(null);
      } catch (_) { resolve(null); }
    });
  },

  async getLocalLearningProgressList(userId) {
    if (!this.db) await this.init();
    if (!this.db || !userId) return [];
    return new Promise((resolve) => {
      try {
        const tx = this.db.transaction(this.progressStoreName, 'readonly');
        const request = tx.objectStore(this.progressStoreName).index('userId').getAll(String(userId));
        request.onsuccess = () => resolve(request.result || []);
        request.onerror = () => resolve([]);
      } catch (_) { resolve([]); }
    });
  }
};

window.ImpactaOffline = ImpactaOffline;
document.addEventListener('DOMContentLoaded', () => {
  ImpactaOffline.init();
});

