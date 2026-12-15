(function () {
  'use strict';

  const configuredBase = document.querySelector('meta[name="impacta-api-base"]')?.content?.trim();
  const appPath = window.location.pathname.split('/frontend/')[0].replace(/\/$/, '');
  const sameOriginApiBase = `${window.location.origin}${appPath}/api`;
  // The same-origin PHP bridge works locally and after deployment, including subdirectory installs.
  const base = (configuredBase || sameOriginApiBase).replace(/\/$/, '');
  const mediaLimits = Object.freeze({
    photo: 5 * 1024 * 1024,
    video: 25 * 1024 * 1024,
    ebook: 20 * 1024 * 1024,
    audio: 10 * 1024 * 1024
  });
  const maxVideoDurationSeconds = 60;

  function readVideoDuration(file) {
    if (!(file instanceof Blob) || typeof URL.createObjectURL !== 'function') return Promise.resolve(null);
    const source = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    return new Promise((resolve) => {
      let finished = false;
      const finish = (duration) => {
        if (finished) return;
        finished = true;
        window.clearTimeout(timer);
        video.onloadedmetadata = null;
        video.onerror = null;
        video.removeAttribute('src');
        video.load();
        URL.revokeObjectURL(source);
        resolve(Number.isFinite(duration) && duration > 0 ? duration : null);
      };
      const timer = window.setTimeout(() => finish(null), 10000);
      video.onloadedmetadata = () => finish(video.duration);
      video.onerror = () => finish(null);
      video.src = source;
    });
  }

  async function request(path, options = {}) {
    const { timeoutMs = 30000, ...requestOptions } = options;
    const headers = new Headers(options.headers || {});
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), Math.max(1000, Number(timeoutMs) || 30000));
    const init = { ...requestOptions, headers, credentials: 'include', signal: controller.signal };
    if (init.body && typeof init.body !== 'string') {
      headers.set('Content-Type', 'application/json');
      init.body = JSON.stringify(init.body);
    }

    let response;
    try {
      response = await fetch(`${base}${path.startsWith('/') ? path : `/${path}`}`, init);
    } catch (cause) {
      const error = new Error(controller.signal.aborted
        ? 'A API demorou demasiado a responder. Confirma se o backend está activo na porta 5001.'
        : 'Não foi possível ligar à Impactaao. Confirma se o servidor está activo.');
      error.status = 0;
      error.code = controller.signal.aborted ? 'ETIMEDOUT' : 'ENETWORK';
      error.cause = cause;
      throw error;
    } finally {
      window.clearTimeout(timeout);
    }

    if (response.status === 204) return null;
    const type = response.headers.get('content-type') || '';
    const payload = type.includes('application/json') ? await response.json() : null;
    if (!response.ok) {
      const error = new Error(payload?.error || 'Não foi possível concluir esta operação.');
      error.status = response.status;
      throw error;
    }
    return payload;
  }

  async function requestBlob(path, options = {}) {
    const headers = new Headers(options.headers || {});
    let response;
    try {
      response = await fetch(base + (path.startsWith('/') ? path : '/' + path), {
        ...options,
        headers,
        credentials: 'include',
        cache: options.cache || 'no-store'
      });
    } catch (_) {
      const error = new Error('Não foi possível ligar à API para carregar este material. Confirma a ligação e a origem local autorizada.');
      error.status = 0;
      throw error;
    }
    if (!response.ok) {
      const type = response.headers.get('content-type') || '';
      const payload = type.includes('application/json') ? await response.json().catch(() => null) : null;
      const error = new Error(payload?.error || 'Não foi possível carregar este material.');
      error.status = response.status;
      throw error;
    }
    return { blob: await response.blob(), response };
  }

  function mediaUrl(value) {
    if (!value || typeof value !== 'string') return null;
    if (/^https?:\/\//i.test(value)) return value;
    if (value.startsWith('/api/')) return `${base}${value.slice(4)}`;
    return value;
  }

  async function uploadMedia(file, kind, scope = 'post') {
    const limit = mediaLimits[kind];
    if (limit && file?.size > limit) {
      const maxMb = Math.round(limit / (1024 * 1024));
      const label = { photo: 'A foto', video: 'O vídeo curto', ebook: 'O PDF/e-book', audio: 'O áudio' }[kind] || 'O ficheiro';
      throw new Error(`${label} deve ter no máximo ${maxMb} MB.`);
    }
    if (kind === 'video') {
      const duration = await readVideoDuration(file);
      if (duration > maxVideoDurationSeconds) {
        throw new Error('Os vídeos curtos/Reels podem ter no máximo 1 minuto (60 segundos).');
      }
    }
    const params = new URLSearchParams({ kind, scope, filename: file.name || 'ficheiro' });
    let response;
    try {
      response = await fetch(`${base}/media?${params.toString()}`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: file
      });
    } catch (_) {
      const error = new Error('Não foi possível enviar o ficheiro. Confirma se o servidor está activo.');
      error.status = 0;
      throw error;
    }
    const payload = (response.headers.get('content-type') || '').includes('application/json')
      ? await response.json() : null;
    if (!response.ok) {
      const error = new Error(payload?.error || 'Não foi possível enviar este ficheiro.');
      error.status = response.status;
      throw error;
    }
    return payload?.media;
  }

  function normalizeBootstrap(data) {
    if (!data || typeof data !== 'object') return data;
    if (data.currentUser) data.currentUser.avatarUrl = mediaUrl(data.currentUser.avatarUrl);
    normalizeInbox(data.inbox);
    (data.users || []).forEach((user) => { user.avatarUrl = mediaUrl(user.avatarUrl); });
    (data.posts || []).forEach((post) => {
      post.mediaUrl = mediaUrl(post.mediaUrl);
      post.userAvatarUrl = mediaUrl(post.userAvatarUrl);
      (post.mediaItems || []).forEach((item) => { item.url = mediaUrl(item.url || (item.id ? `/api/media/${encodeURIComponent(item.id)}` : null)); });
      if (post.sharedFrom) {
        post.sharedFrom.mediaUrl = mediaUrl(post.sharedFrom.mediaUrl);
        post.sharedFrom.avatarUrl = mediaUrl(post.sharedFrom.avatarUrl);
        (post.sharedFrom.mediaItems || []).forEach((item) => { item.url = mediaUrl(item.url || (item.id ? `/api/media/${encodeURIComponent(item.id)}` : null)); });
      }
    });
    (data.discover?.topEngagedPosts || []).forEach((post) => {
      post.mediaUrl = mediaUrl(post.mediaUrl);
      post.userAvatarUrl = mediaUrl(post.userAvatarUrl);
      (post.mediaItems || []).forEach((item) => { item.url = mediaUrl(item.url || (item.id ? `/api/media/${encodeURIComponent(item.id)}` : null)); });
      if (post.sharedFrom) {
        post.sharedFrom.mediaUrl = mediaUrl(post.sharedFrom.mediaUrl);
        post.sharedFrom.avatarUrl = mediaUrl(post.sharedFrom.avatarUrl);
        (post.sharedFrom.mediaItems || []).forEach((item) => { item.url = mediaUrl(item.url || (item.id ? `/api/media/${encodeURIComponent(item.id)}` : null)); });
      }
    });
    (data.reels || []).forEach((post) => {
      post.mediaUrl = mediaUrl(post.mediaUrl);
      post.userAvatarUrl = mediaUrl(post.userAvatarUrl);
      (post.mediaItems || []).forEach((item) => { item.url = mediaUrl(item.url || (item.id ? `/api/media/${encodeURIComponent(item.id)}` : null)); });
    });
    (data.discover?.popularVideos || []).forEach((item) => { item.thumb = mediaUrl(item.thumb); });
    return data;
  }

  function normalizeInbox(inbox) {
    if (!inbox || typeof inbox !== 'object') return inbox;
    (inbox.messages || []).forEach((message) => { message.avatarUrl = mediaUrl(message.avatarUrl); });
    (inbox.notifications || []).forEach((notification) => { notification.actorAvatarUrl = mediaUrl(notification.actorAvatarUrl); });
    (inbox.mentions || []).forEach((notification) => { notification.actorAvatarUrl = mediaUrl(notification.actorAvatarUrl); });
    return inbox;
  }

  window.ImpactaApi = {
    base,
    mediaLimits,
    request,
    requestBlob,
    mediaUrl,
    normalizeBootstrap,
    login: (email, password, remember = false) => request('/auth/login', { method: 'POST', body: { email, password, remember } }),
    verifyTwoFactorLogin: (code) => request('/auth/2fa/verify', { method: 'POST', body: { code } }),
    cancelTwoFactorLogin: () => request('/auth/2fa/cancel', { method: 'POST' }),
    signup: (account) => request('/auth/signup', { method: 'POST', body: account }),
    resendVerification: (email) => request('/auth/verification/resend', { method: 'POST', body: { email } }),
    verifyEmail: (token, password) => request('/auth/email/verify', { method: 'POST', body: { token, password } }),
    requestPasswordReset: (email) => request('/auth/password/forgot', { method: 'POST', body: { email } }),
    resetPassword: (token, password) => request('/auth/password/reset', { method: 'POST', body: { token, password } }),
    logout: async () => {
      try { return await request('/auth/logout', { method: 'POST' }); }
      finally { try { localStorage.removeItem('impacta_last_user_id'); } catch (_) {} }
    },
    me: (options = {}) => request('/auth/me', options),
    bootstrap: async (options = {}) => normalizeBootstrap(await request('/app/bootstrap', options)),
    reels: async ({ limit = 24, offset = 0 } = {}) => {
      const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
      const result = await request(`/reels?${params.toString()}`, { cache: 'no-store' });
      (result.reels || []).forEach((post) => {
        post.mediaUrl = mediaUrl(post.mediaUrl);
        post.userAvatarUrl = mediaUrl(post.userAvatarUrl);
      });
      return result;
    },
    getTrendingTopics: () => request('/discovery/trending-topics'),
    listInstitutions: () => request('/institutions', { cache: 'no-store' }),
    updateProfile: async (profile) => {
      const result = await request('/profile', { method: 'PATCH', body: profile });
      if (result?.user) result.user.avatarUrl = mediaUrl(result.user.avatarUrl);
      return result;
    },
    profileMetrics: (period = '30', offset = 0, limit = 25) => {
      const params = new URLSearchParams({ period: String(period), offset: String(offset), limit: String(limit) });
      return request(`/profile/metrics?${params.toString()}`, { cache: 'no-store' });
    },
    offlineLibrary: () => request('/offline-library', { cache: 'no-store' }),
    saveOfflineLibraryMaterial: (postId, mediaAssetId) => request('/offline-library', {
      method: 'POST', body: { postId, mediaAssetId }
    }),
    removeOfflineLibraryMaterial: (mediaAssetId) => request(`/offline-library/${encodeURIComponent(mediaAssetId)}`, {
      method: 'DELETE'
    }),
    setProfilePaused: (paused) => request('/profile/pause', { method: 'POST', body: { paused } }),
    scheduleAccountDeletion: (password, confirmation) => request('/account/deletion', {
      method: 'POST', body: { password, confirmation }
    }),
    cancelAccountDeletion: (password) => request('/account/deletion/cancel', {
      method: 'POST', body: { password }
    }),
    updateAvatar: async (mediaAssetId) => {
      const result = await request('/profile/avatar', { method: 'PATCH', body: { mediaAssetId } });
      if (result?.user) result.user.avatarUrl = mediaUrl(result.user.avatarUrl);
      return result;
    },
    search: async (query, options = {}) => {
      const params = new URLSearchParams({ q: query });
      if (Number.isFinite(Number(options.offset)) && Number(options.offset) > 0) params.set('offset', String(Math.trunc(Number(options.offset))));
      const result = await request(`/search?${params.toString()}`);
      (result.results || []).forEach((item) => {
        if (item.post) {
          item.post.mediaUrl = mediaUrl(item.post.mediaUrl);
          item.post.userAvatarUrl = mediaUrl(item.post.userAvatarUrl);
          (item.post.mediaItems || []).forEach((media) => { media.url = mediaUrl(media.url || (media.id ? `/api/media/${encodeURIComponent(media.id)}` : null)); });
          if (item.post.sharedFrom) {
            item.post.sharedFrom.mediaUrl = mediaUrl(item.post.sharedFrom.mediaUrl);
            item.post.sharedFrom.avatarUrl = mediaUrl(item.post.sharedFrom.avatarUrl);
            (item.post.sharedFrom.mediaItems || []).forEach((media) => { media.url = mediaUrl(media.url || (media.id ? `/api/media/${encodeURIComponent(media.id)}` : null)); });
          }
        }
        if (item.type === 'user') item.avatarUrl = mediaUrl(item.avatarUrl);
      });
      return result;
    },
    feed: async (tab) => {
      const result = await request(`/feed?tab=${encodeURIComponent(tab || 'foryou')}`, { cache: 'no-store' });
      (result.posts || []).forEach((post) => {
        post.mediaUrl = mediaUrl(post.mediaUrl);
        post.userAvatarUrl = mediaUrl(post.userAvatarUrl);
        (post.mediaItems || []).forEach((item) => { item.url = mediaUrl(item.url || (item.id ? `/api/media/${encodeURIComponent(item.id)}` : null)); });
        if (post.sharedFrom) {
          post.sharedFrom.mediaUrl = mediaUrl(post.sharedFrom.mediaUrl);
          post.sharedFrom.avatarUrl = mediaUrl(post.sharedFrom.avatarUrl);
          (post.sharedFrom.mediaItems || []).forEach((item) => { item.url = mediaUrl(item.url || (item.id ? `/api/media/${encodeURIComponent(item.id)}` : null)); });
        }
      });
      return result;
    },
    topEngaged: async () => {
      const result = await request('/feed/top-engaged', { cache: 'no-store' });
      (result.posts || []).forEach((post) => {
        post.mediaUrl = mediaUrl(post.mediaUrl);
        post.userAvatarUrl = mediaUrl(post.userAvatarUrl);
        (post.mediaItems || []).forEach((item) => { item.url = mediaUrl(item.url || (item.id ? `/api/media/${encodeURIComponent(item.id)}` : null)); });
        if (post.sharedFrom) {
          post.sharedFrom.mediaUrl = mediaUrl(post.sharedFrom.mediaUrl);
          post.sharedFrom.avatarUrl = mediaUrl(post.sharedFrom.avatarUrl);
          (post.sharedFrom.mediaItems || []).forEach((item) => { item.url = mediaUrl(item.url || (item.id ? `/api/media/${encodeURIComponent(item.id)}` : null)); });
        }
      });
      return result;
    },
    hiddenUsers: async () => {
      const result = await request('/feed/hidden-users', { cache: 'no-store' });
      (result.users || []).forEach((user) => { user.avatarUrl = mediaUrl(user.avatarUrl); });
      return result;
    },
    hideUser: (id) => request(`/users/${encodeURIComponent(id)}/hide`, { method: 'POST' }),
    unhideUser: (id) => request(`/users/${encodeURIComponent(id)}/hide`, { method: 'DELETE' }),
    post: async (id) => {
      const result = await request(`/posts/${encodeURIComponent(id)}`);
      if (result?.post) {
        result.post.mediaUrl = mediaUrl(result.post.mediaUrl);
        result.post.userAvatarUrl = mediaUrl(result.post.userAvatarUrl);
        (result.post.mediaItems || []).forEach((item) => { item.url = mediaUrl(item.url || (item.id ? `/api/media/${encodeURIComponent(item.id)}` : null)); });
        if (result.post.sharedFrom) {
          result.post.sharedFrom.mediaUrl = mediaUrl(result.post.sharedFrom.mediaUrl);
          result.post.sharedFrom.avatarUrl = mediaUrl(result.post.sharedFrom.avatarUrl);
          (result.post.sharedFrom.mediaItems || []).forEach((item) => { item.url = mediaUrl(item.url || (item.id ? `/api/media/${encodeURIComponent(item.id)}` : null)); });
        }
      }
      return result;
    },
    uploadMedia,
    maxVideoDurationSeconds,
    mediaStatus: async (id) => (await request(`/media/${encodeURIComponent(id)}/status`)).media,
    createPost: async (content, subject, options = {}) => {
      const result = await request('/posts', {
        method: 'POST', body: {
          content, subject, type: options.type || 'standard',
          mediaAssetId: options.mediaAssetId || null,
          ...(options.clientActionId ? { clientActionId: options.clientActionId } : {}),
          ...(Array.isArray(options.mediaAssetIds) ? { mediaAssetIds: options.mediaAssetIds } : {})
        }
      });
      if (result?.post) {
        result.post.mediaUrl = mediaUrl(result.post.mediaUrl);
        result.post.userAvatarUrl = mediaUrl(result.post.userAvatarUrl);
        (result.post.mediaItems || []).forEach((item) => { item.url = mediaUrl(item.url || (item.id ? `/api/media/${encodeURIComponent(item.id)}` : null)); });
      }
      return result;
    },
    like: (id, liked) => request(`/posts/${encodeURIComponent(id)}/like`, { method: liked ? 'POST' : 'DELETE' }),
    reportPost: (id, reason, description = '') => request(`/posts/${encodeURIComponent(id)}/report`, {
      method: 'POST', body: { reason, description }
    }),
    bookmark: (id, saved) => request(`/posts/${encodeURIComponent(id)}/bookmark`, { method: saved ? 'POST' : 'DELETE' }),
    follow: (id, followed) => request(`/users/${encodeURIComponent(id)}/follow`, { method: followed ? 'POST' : 'DELETE' }),
    join: (id, joined) => request(`/communities/${encodeURIComponent(id)}/join`, { method: joined ? 'POST' : 'DELETE' }),
    createCommunity: (name, description, visibility = 'public', institutionId = null) => request('/communities', {
      method: 'POST', body: { name, description, visibility, institutionId: institutionId || null }
    }),
    communityChat: async (id) => {
      const result = await request(`/communities/${encodeURIComponent(id)}/chat`);
      (result.members || []).forEach((member) => { member.avatarUrl = mediaUrl(member.avatarUrl); });
      (result.joinRequests || []).forEach((item) => { item.avatarUrl = mediaUrl(item.avatarUrl); });
      (result.messages || []).forEach((message) => {
        message.avatarUrl = mediaUrl(message.avatarUrl);
        if (message.attachment) {
          message.attachment.url = mediaUrl(`/api/communities/${encodeURIComponent(id)}/chat/media/${encodeURIComponent(message.attachment.id)}`);
        }
      });
      return result;
    },
    reviewCommunityJoinRequest: (communityId, userId, decision) => request(
      `/communities/${encodeURIComponent(communityId)}/requests/${encodeURIComponent(userId)}`,
      { method: 'PATCH', body: { decision } }
    ),
    sendCommunityChatMessage: (id, body, mediaAssetId = null, replyToMessageId = null) => request(
      `/communities/${encodeURIComponent(id)}/chat/messages`,
      { method: 'POST', body: { body, mediaAssetId, replyToMessageId } }
    ),
    setCommunityChatOpen: (id, chatOpen) => request(
      `/communities/${encodeURIComponent(id)}/chat`, { method: 'PATCH', body: { chatOpen } }
    ),
    setCommunityChatMuted: (id, muted) => request(
      `/communities/${encodeURIComponent(id)}/chat/preferences`, { method: 'PATCH', body: { muted } }
    ),
    deleteCommunityChatMessage: (communityId, messageId) => request(
      `/communities/${encodeURIComponent(communityId)}/chat/messages/${encodeURIComponent(messageId)}`, { method: 'DELETE' }
    ),
    updateCommunityChatMessage: (communityId, messageId, body) => request(
      `/communities/${encodeURIComponent(communityId)}/chat/messages/${encodeURIComponent(messageId)}`,
      { method: 'PATCH', body: { body } }
    ),
    pinCommunityChatMessage: (communityId, messageId, pinned) => request(
      `/communities/${encodeURIComponent(communityId)}/chat/messages/${encodeURIComponent(messageId)}/pin`,
      { method: 'PATCH', body: { pinned } }
    ),
    reactToCommunityChatMessage: (communityId, messageId, emoji) => request(
      `/communities/${encodeURIComponent(communityId)}/chat/messages/${encodeURIComponent(messageId)}/reactions`,
      { method: 'POST', body: { emoji } }
    ),
    comments: (id) => request(`/posts/${encodeURIComponent(id)}/comments`),
    addComment: (id, content, mediaAssetId = null, clientActionId = null) => request(`/posts/${encodeURIComponent(id)}/comments`, {
      method: 'POST', body: { content, mediaAssetId, ...(clientActionId ? { clientActionId } : {}) }
    }),
    sharePost: async (id, target) => {
      const result = await request(`/posts/${encodeURIComponent(id)}/share`, { method: 'POST', body: { target } });
      if (result?.sharedPost) {
        result.sharedPost.mediaUrl = mediaUrl(result.sharedPost.mediaUrl);
        result.sharedPost.userAvatarUrl = mediaUrl(result.sharedPost.userAvatarUrl);
        (result.sharedPost.mediaItems || []).forEach((item) => { item.url = mediaUrl(item.url || (item.id ? `/api/media/${encodeURIComponent(item.id)}` : null)); });
        if (result.sharedPost.sharedFrom) {
          result.sharedPost.sharedFrom.mediaUrl = mediaUrl(result.sharedPost.sharedFrom.mediaUrl);
          result.sharedPost.sharedFrom.avatarUrl = mediaUrl(result.sharedPost.sharedFrom.avatarUrl);
          (result.sharedPost.sharedFrom.mediaItems || []).forEach((item) => { item.url = mediaUrl(item.url || (item.id ? `/api/media/${encodeURIComponent(item.id)}` : null)); });
        }
      }
      return result;
    },
    inbox: async () => normalizeInbox(await request('/inbox', { cache: 'no-store' })),
    messages: async (id, cursor = null) => {
      const query = new URLSearchParams();
      if (cursor?.afterCreatedAt && cursor?.afterId) {
        query.set('afterCreatedAt', cursor.afterCreatedAt);
        query.set('afterId', cursor.afterId);
      }
      const suffix = query.toString();
      const result = await request(`/conversations/${encodeURIComponent(id)}/messages${suffix ? `?${suffix}` : ''}`, { cache: 'no-store' });
      (result.messages || []).forEach((message) => {
        message.avatarUrl = mediaUrl(message.avatarUrl);
        if (message.attachment?.id) message.attachment.url = mediaUrl(`/api/media/${encodeURIComponent(message.attachment.id)}`);
      });
      return result;
    },
    sendMessage: async (id, body, mediaAssetId = null, clientActionId = null) => {
      const result = await request(`/conversations/${encodeURIComponent(id)}/messages`, {
        method: 'POST', body: { body, mediaAssetId, ...(clientActionId ? { clientActionId } : {}) }
      });
      if (result?.message?.attachment?.id) {
        result.message.attachment.url = mediaUrl(`/api/media/${encodeURIComponent(result.message.attachment.id)}`);
      }
      return result;
    },
    startConversation: (userId, body, clientActionId = null) => request('/conversations', {
      method: 'POST', body: { userId, body, ...(clientActionId ? { clientActionId } : {}) }
    }),
    getLearningProgress: (contentType, contentId) => {
      const query = new URLSearchParams();
      if (contentType) query.set('contentType', contentType);
      if (contentId) query.set('contentId', contentId);
      return request(`/learning-progress${query.size ? `?${query.toString()}` : ''}`, { cache: 'no-store' });
    },
    saveLearningProgress: (contentType, contentId, progress) => request(
      `/learning-progress/${encodeURIComponent(contentType)}/${encodeURIComponent(contentId)}`,
      { method: 'PUT', body: progress }
    ),
    markNotificationRead: (id) => request(`/notifications/${encodeURIComponent(id)}/read`, { method: 'POST' }),
    markAllNotificationsRead: () => request('/notifications/read-all', { method: 'POST' }),
    getNotifications: async () => {
      const result = await request('/notifications', { cache: 'no-store' });
      (result.notifications || []).forEach((notification) => { notification.actorAvatarUrl = mediaUrl(notification.actorAvatarUrl); });
      return result;
    },
    getActiveAnnouncements: () => request('/announcements/active', { cache: 'no-store' }),
    getInformationPages: () => request('/information', { cache: 'no-store' }),
    getTwoFactorSettings: () => request('/security/two-factor', { cache: 'no-store' }),
    beginTwoFactorSetup: (password) => request('/security/two-factor/enroll', { method: 'POST', body: { password } }),
    confirmTwoFactorSetup: (code) => request('/security/two-factor/confirm', { method: 'POST', body: { code } }),
    cancelTwoFactorSetup: () => request('/security/two-factor/cancel-enrollment', { method: 'POST' }),
    disableTwoFactor: (password, code) => request('/security/two-factor/disable', { method: 'POST', body: { password, code } }),
    regenerateTwoFactorRecoveryCodes: (password, code) => request('/security/two-factor/recovery-codes', { method: 'POST', body: { password, code } }),
    getUserVerification: () => request('/user-verification', { cache: 'no-store' }),
    submitUserVerification: (application) => request('/user-verification', { method: 'POST', body: application }),
    getPublicTestimonials: (limit = 8) => request(`/testimonials/approved?limit=${encodeURIComponent(limit)}`, { cache: 'no-store' }),
    getMyTestimonial: () => request('/testimonials/mine', { cache: 'no-store' }),
    submitTestimonial: (testimonial) => request('/testimonials', { method: 'POST', body: testimonial }),
    getMySuggestions: () => request('/suggestions/mine', { cache: 'no-store' }),
    submitPlatformSuggestion: (suggestion) => request('/suggestions', { method: 'POST', body: suggestion }),
    getAdminSuggestions: (params = {}) => {
      const query = new URLSearchParams(Object.entries(params).filter(([, value]) => value !== undefined && value !== null));
      const suffix = query.toString();
      return request(`/admin/suggestions${suffix ? `?${suffix}` : ''}`, { cache: 'no-store' });
    },
    reviewAdminSuggestion: (id, status, adminNote) => request(`/admin/suggestions/${encodeURIComponent(id)}`, {
      method: 'PATCH', body: { status, adminNote }
    }),
    getAdminTestimonials: (params = {}) => {
      const query = new URLSearchParams(Object.entries(params).filter(([, value]) => value !== undefined && value !== null));
      const suffix = query.toString();
      return request(`/admin/testimonials${suffix ? `?${suffix}` : ''}`, { cache: 'no-store' });
    },
    reviewAdminTestimonial: (id, status, adminNote) => request(`/admin/testimonials/${encodeURIComponent(id)}`, {
      method: 'PATCH', body: { status, adminNote }
    }),
    adminData: (section, params = {}) => {
      const query = new URLSearchParams(Object.entries(params).filter(([, value]) => value !== undefined && value !== null));
      const suffix = query.toString();
      return request(`/admin/${encodeURIComponent(section)}${suffix ? `?${suffix}` : ''}`);
    },
    saveAdminAnnouncement: (announcement, id = '') => request(
      id ? `/admin/announcements/${encodeURIComponent(id)}` : '/admin/announcements',
      { method: id ? 'PATCH' : 'POST', body: announcement }
    ),
    adminGameQuestions: () => request('/admin/games/questions', { cache: 'no-store' }),
    saveAdminGameQuestion: (question, id = '') => request(
      id ? `/admin/games/questions/${encodeURIComponent(id)}` : '/admin/games/questions',
      { method: id ? 'PATCH' : 'POST', body: question }
    ),
    saveAdminInformationPage: (slug, page) => request(`/admin/information/${encodeURIComponent(slug)}`, { method: 'PATCH', body: page }),
    adminModerateUser: (id, status, reason) => request(`/admin/users/${encodeURIComponent(id)}`, { method: 'PATCH', body: { status, reason } }),
    adminSetUserSeal: (id, isVerified, reason) => request(`/admin/users/${encodeURIComponent(id)}`, { method: 'PATCH', body: { is_verified: isVerified, reason } }),
    adminReviewUserVerification: (id, status, note) => request(`/admin/user-verifications/${encodeURIComponent(id)}`, { method: 'PATCH', body: { status, note } }),
    adminModerateReport: (id, status, note) => request(`/admin/reports/${encodeURIComponent(id)}`, { method: 'PATCH', body: { status, note } }),
    adminModeratePost: (id, status, reason) => request(`/admin/posts/${encodeURIComponent(id)}`, { method: 'PATCH', body: { status, reason } }),
    adminModerateComment: (id, status, reason) => request(`/admin/comments/${encodeURIComponent(id)}`, { method: 'PATCH', body: { status, reason } }),
    adminModerateCommunity: (id, status, reason) => request(`/admin/communities/${encodeURIComponent(id)}`, { method: 'PATCH', body: { status, reason } }),
    adminCreateInstitution: (institution) => request('/admin/institutions', { method: 'POST', body: institution }),
    adminUpdateInstitution: (id, changes, reason) => request(`/admin/institutions/${encodeURIComponent(id)}`, { method: 'PATCH', body: { ...changes, reason } })
  };
})();
(function configureImpactaLanApi() {
  if (typeof window === 'undefined' || !window.location || !window.document) return;
  const isMobile = window.navigator.userAgentData?.mobile
    || /Android|iPhone|iPad|iPod|Mobile/i.test(window.navigator.userAgent || '');
  if (isMobile) return;
  const host = window.location.hostname.toLowerCase();
  const isLocalNetwork = /^(localhost|127(?:\.\d{1,3}){3}|10(?:\.\d{1,3}){3}|192\.168(?:\.\d{1,3}){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2})$/.test(host)
    || host.endsWith('.local');
  if (!isLocalNetwork) return;

  const appPath = window.location.pathname.split('/frontend/')[0].replace(/\/$/, '');
  let apiMeta = window.document.querySelector('meta[name="impacta-api-base"]');
  if (!apiMeta) {
    apiMeta = window.document.createElement('meta');
    apiMeta.name = 'impacta-api-base';
    window.document.head.appendChild(apiMeta);
  }
  apiMeta.content = `${window.location.origin}${appPath}/api`;
})();

