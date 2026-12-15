(function () {
  'use strict';

  const api = window.ImpactaApi;
  const queue = window.ImpactaActionQueue || window.ImpactaOfflineActionQueue || window.ImpactaOfflineQueue;
  if (!api || !queue || typeof queue.enqueue !== 'function') return;

  const isConnectionFailure = (error) => !navigator.onLine
    || (error instanceof TypeError && /fetch|network|load/i.test(error.message || ''))
    || error?.status === 0
    || ['ENETWORK', 'ETIMEDOUT', 'ECONNRESET', 'OFFLINE'].includes(String(error?.code || '').toUpperCase());

  const collectFiles = (values) => {
    const files = [];
    for (const value of values) {
      if (value instanceof File || (typeof Blob !== 'undefined' && value instanceof Blob)) {
        files.push(value);
        continue;
      }
      if (!value || typeof value !== 'object') continue;
      for (const key of ['files', 'attachments', 'file', 'attachment']) {
        const candidate = value[key];
        if (candidate instanceof File || (typeof Blob !== 'undefined' && candidate instanceof Blob)) files.push(candidate);
        else if (candidate && typeof candidate[Symbol.iterator] === 'function') {
          for (const item of candidate) if (item instanceof File || (typeof Blob !== 'undefined' && item instanceof Blob)) files.push(item);
        }
      }
    }
    return [...new Set(files)];
  };

  const asObject = (value) => value && typeof value === 'object' && !Array.isArray(value) ? { ...value } : {};
  const makePayload = {
    post(args) {
      const first = asObject(args[0]);
      const options = asObject(args[2]);
      return {
        content: typeof args[0] === 'string' ? args[0] : (first.content ?? first.text ?? first.body ?? ''),
        subject: typeof args[1] === 'string' ? args[1] : (first.subject ?? options.subject ?? ''),
        postType: options.type || first.postType || first.type || 'standard',
        mediaAssetId: options.mediaAssetId || first.mediaAssetId || null,
        mediaAssetIds: options.mediaAssetIds || first.mediaAssetIds || []
      };
    },
    comment(args) {
      const first = asObject(args[0]);
      return Object.keys(first).length
        ? { ...first, content: first.content ?? first.text ?? '' }
        : { postId: args[0], content: args[1] || '', mediaAssetId: args[2] || null };
    },
    message(args) {
      const first = asObject(args[0]);
      return Object.keys(first).length
        ? { ...first, body: first.body ?? first.text ?? first.content ?? '' }
        : { conversationId: args[0], body: args[1] || '', mediaAssetId: args[2] || null };
    },
    newConversation(args) {
      const first = asObject(args[0]);
      return Object.keys(first).length
        ? { ...first, body: first.body ?? first.text ?? first.message ?? '' }
        : { userId: args[0], body: args[1] || '' };
    }
  };

  const install = (method, type, shape) => {
    const original = api[method];
    if (typeof original !== 'function' || original.__impactaOfflineBridge) return;
    const wrapped = async function (...args) {
      const clientActionId = window.crypto?.randomUUID?.()
        || 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (letter) => {
          const random = Math.random() * 16 | 0;
          return (letter === 'x' ? random : (random & 3 | 8)).toString(16);
        });
      if (method === 'createPost') {
        args[2] = { ...asObject(args[2]), clientActionId: asObject(args[2]).clientActionId || clientActionId };
      } else if (method === 'addComment' || method === 'sendMessage') {
        args[3] = args[3] || clientActionId;
      } else {
        args[2] = args[2] || clientActionId;
      }
      try {
        if (!navigator.onLine) {
          const payload = shape(args);
          payload.clientActionId ||= clientActionId;
          const queuedAction = await queue.enqueue(type, payload, collectFiles(args));
          return { success: true, queued: true, localOnly: true, action: queuedAction };
        }
        return await original.apply(this, args);
      } catch (error) {
        if (!(queue.isConnectionFailure?.(error) || isConnectionFailure(error))) throw error;
        const files = collectFiles(args);
        const payload = shape(args);
        payload.clientActionId ||= clientActionId;
        const queuedAction = await queue.enqueue(type, payload, files);
        window.dispatchEvent(new CustomEvent('impacta:offline-action-queued', {
          detail: { type, queuedAction, payload }
        }));
        return { success: true, queued: true, localOnly: true, action: queuedAction };
      }
    };
    wrapped.__impactaOfflineBridge = true;
    api[method] = wrapped;
  };

  install('createPost', 'post', makePayload.post);
  install('addComment', 'comment', makePayload.comment);
  install('sendMessage', 'message', makePayload.message);
  install('startConversation', 'newConversation', makePayload.newConversation);
})();
