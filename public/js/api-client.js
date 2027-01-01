// =========================================================
// OpenWeb API-Client
// =========================================================

(() => {
  'use strict';

  const API_PREFIX = '/api';

  async function api(method, path, body = null) {
    const opts = {
      method,
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
    };
    if (body !== null) {
      opts.body = JSON.stringify(body);
    }

    const response = await fetch(`${API_PREFIX}${path}`, opts);
    const text = await response.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      json = { ok: false, error: text || `HTTP ${response.status}` };
    }

    if (response.status === 428 && json.code === 'CONFIRM_ACTION' && path.startsWith('/admin/') && !body?._confirmation) {
      const data = opts.body ? JSON.parse(opts.body) : {};
      const proof = await window.confirmAdminAction(path, method, json.options);
      if (!proof) throw new Error('Bestätigung abgebrochen.');
      return api(method, path, { ...data, _confirmation: proof });
    }
    if (!response.ok || !json.ok) {
      const err = new Error(json.error || `HTTP ${response.status}`);
      err.status = response.status;
      if (json.field) err.field = json.field; // z. B. Kontaktformular: betroffenes Feld
      if (json.code) err.code = json.code;
      throw err;
    }
    return json.data;
  }

  const get = (path) => api('GET', path);
  const post = (path, body) => api('POST', path, body);
  const put = (path, body) => api('PUT', path, body);
  const patch = (path, body) => api('PATCH', path, body);
  const del = (path, body = null) => api('DELETE', path, body);

  window.api = {
    // Öffentlich
    getProfile: () => get('/profile'),
    getWeather: () => get('/profile/weather'),
    recentSongs: () => get('/music/recent'),
    requestSong: (body) => post('/music/requests', body),
    getLegalContent: () => get('/legal-content'),
    getLinks: () => get('/links'),
    getLinkCategories: () => get('/links/categories'),
    trackLinkClick: (id, utm) => post(`/links/${id}/click`, { utm }),
    unlockLink: (id, password) => post(`/links/${id}/unlock`, { password }),

    // Auth
    login: (email, password) => post('/login', { email, password }),
    logout: () => post('/admin/logout'),
    me: () => get('/admin/me'),

    // Admin
    getDbInfo: () => get('/admin/db-info'),
    getFeatures: () => get('/admin/features'),
    saveFeatures: (changes) => patch('/admin/features', changes),
    setWallpaper: (image) => put('/admin/features/wallpaper', { image }),
    getMusicRecap: (year) => get('/admin/music/recap?year=' + encodeURIComponent(year)),
    getRequests: () => get('/admin/music/requests'),
    reviewRequest: (id, state) => patch('/admin/music/requests/' + encodeURIComponent(id), { state }),
    getIntegrations: () => get('/admin/integrations'),
    getTrash: () => get('/admin/trash'),
    restoreItem: (id, kind) => post('/admin/trash/' + encodeURIComponent(id) + '/restore', { kind }),
    getServerInfo: () => get('/admin/server-info'),
    getAuditLog: () => get('/admin/audit-log'),
    getAdminLinks: () => get('/admin/links'),
    createLink: (link) => post('/admin/links', link),
    updateLink: (id, patchObj) => patch(`/admin/links/${id}`, patchObj),
    deleteLink: (id) => del(`/admin/links/${id}`),
    reorderLinks: (orderedIds) => post('/admin/links/reorder', { orderedIds }),
    checkLink: (id) => get(`/admin/links/${id}/check`),
    getLinkStats: (days = 30, tz = '') => get(`/admin/stats/links?days=${encodeURIComponent(days)}${tz ? `&tz=${encodeURIComponent(tz)}` : ''}`),

    getAdminLinkCategories: () => get('/admin/link-categories'),
    getQRCode: (text) => get(`/qr-code?text=${encodeURIComponent(text)}`),
    createLinkCategory: (cat) => post('/admin/link-categories', cat),
    updateLinkCategory: (id, cat) => patch(`/admin/link-categories/${id}`, cat),
    deleteLinkCategory: (id) => del(`/admin/link-categories/${id}`),

    getMetrics: (since = 0) => get(`/admin/metrics${since ? `?since=${encodeURIComponent(since)}` : ''}`),
    getDashboardIcons: (q = '') => get(`/admin/icons/dashboard?q=${encodeURIComponent(q)}`),
    resolveIcon: ({ icon = '', url = '', title = '' }) =>
      get(`/admin/icons/resolve?icon=${encodeURIComponent(icon)}&url=${encodeURIComponent(url)}&title=${encodeURIComponent(title)}`),

    getAdminProfile: () => get('/admin/profile'),
    saveAdminProfile: (profile) => post('/admin/profile', profile),

    getAdminSettings: () => get('/admin/settings'),
    saveAdminSettings: (settings) => post('/admin/settings', settings),
    testDiscordWebhook: () => post('/admin/settings/discord/test'),

    searchWeatherLocations: query => post('/admin/settings/weather/locations', { query }),
    saveWeather: data => put('/admin/settings/weather', data),
    removeWeather: () => del('/admin/settings/weather', {}),
    testWeather: data => post('/admin/settings/weather/test', data),
    getElementSettings: () => get('/admin/settings/element'),
    saveElementSettings: (settings) => post('/admin/settings/element', settings),
    testElementConnection: () => post('/admin/settings/element/test', {}),
    resetElementLive: () => post('/admin/settings/element/reset-live', {}),

    getAlertSettings: () => get('/admin/alert-settings'),
    saveAlertSettings: (settings) => post('/admin/alert-settings', settings),
    getBotguardSettings: () => get('/admin/settings/botguard'),
    saveBotguardSettings: (settings) => post('/admin/settings/botguard', settings),
    syncBotguardUfw: () => post('/admin/settings/botguard/sync', {}),
    getOgSettings: () => get('/admin/og'),
    saveOgImage: (image, key, custom = false) => post('/admin/og/image', { image, key, custom }),
    deleteOgImage: () => del('/admin/og/image'),
    saveOgOptions: (options) => post('/admin/og/options', options),
    getWhatsNew: (since = '', limit = 5) => get(`/admin/whats-new?limit=${encodeURIComponent(limit)}${since ? `&since=${encodeURIComponent(since)}` : ''}`),
    getMaintenanceSettings: () => get('/admin/settings/maintenance'),
    saveMaintenanceSettings: (settings) => post('/admin/settings/maintenance', settings),
    getContactSettings: () => get('/admin/settings/contact'),
    saveContactSettings: (settings) => post('/admin/settings/contact', settings),
    testContactForm: () => post('/admin/settings/contact/test', {}),
    getContactToken: () => get('/contact/token'),
    sendContactMessage: (message) => post('/contact', message),
    testAlertSettings: () => post('/admin/alert-settings/test'),
    getBackups: () => get('/admin/backups'),
    getBackupS3: () => get('/admin/backups/s3'),
    saveBackupS3: data => put('/admin/backups/s3', data),
    testBackupS3: () => post('/admin/backups/s3/test', {}),
    disconnectBackupS3: () => del('/admin/backups/s3', {}),
    createBackup: () => post('/admin/backups', {}),
    createEncryptionKeyBackup: (backupPassword) =>
      post('/admin/encryption-key/backup', { backupPassword }),
    restoreEncryptionKey: (payload) => post('/admin/encryption-key/restore', payload),
    getApiKeys: () => get('/admin/api-keys'),
    createApiKey: (name) => post('/admin/api-keys', { name }),
    deleteApiKey: (id) => del(`/admin/api-keys/${id}`),

    getMusicHistory: () => get('/admin/music-history'),

    getNavidromeSettings: () => get('/admin/settings/navidrome'),
    saveNavidromeSettings: (cfg) => post('/admin/settings/navidrome', cfg),
    // Ohne Argument: gespeicherte Werte pruefen; mit { url, username, password } bzw. { url, probe }: ohne Speichern
    testNavidromeConnection: (candidate) => post('/admin/settings/navidrome/test', candidate || {}),
    testNavidromeDiscordWebhook: (source) => post('/admin/settings/navidrome/discord-test', source ? { source } : {}),

    getInstagramSettings: () => get('/admin/settings/instagram'),
    saveInstagramSettings: (cfg) => post('/admin/settings/instagram', cfg),
    startInstagramAuthorization: () => post('/admin/settings/instagram/authorize'),
    disconnectInstagram: () => post('/admin/settings/instagram/disconnect'),
    syncInstagram: () => post('/admin/settings/instagram/sync'),

    getSpotifySettings: () => get('/admin/settings/spotify'),
    saveSpotifySettings: (cfg) => post('/admin/settings/spotify', cfg),
    startSpotifyAuthorization: () => post('/admin/settings/spotify/authorize'),
    disconnectSpotify: () => post('/admin/settings/spotify/disconnect'),
    testSpotifyConnection: () => post('/admin/settings/spotify/test'),

    getMusicAssistantSettings: () => get('/admin/settings/musicassistant'),
    saveMusicAssistantSettings: (cfg) => post('/admin/settings/musicassistant', cfg),
    getMusicAssistantUsers: () => get('/admin/settings/musicassistant/users'),
    // Ohne Argument: gespeicherte Werte pruefen; mit { url, token }: ohne Speichern
    testMusicAssistantConnection: (candidate) => post('/admin/settings/musicassistant/test', candidate || {}),

    exportData: () => get('/admin/export'),
    importData: (data) => post('/admin/import', data),
    importLinktreeCSV: (rows) => post('/admin/import/linktree-csv', { rows }),

    changePassword: (newPassword) => post('/admin/change-password', { newPassword }),

    // Navidrome (öffentlicher Proxy)
    navidromeNowPlaying: () => get('/navidrome/now-playing'),
    navidromeControl: (action) => post('/navidrome/control', { action }),

    // 2FA & WebAuthn
    get2faStatus: () => get('/admin/settings/2fa/status'),
    setupTotp: () => post('/admin/settings/2fa/totp/setup', {}),
    verifyTotp: (code) => post('/admin/settings/2fa/totp/verify', { code }),
    disableTotp: () => post('/admin/settings/2fa/totp/disable', {}),
    getWebauthnRegisterOptions: () => post('/admin/settings/2fa/webauthn/register-options', {}),
    verifyWebauthnRegister: (res) => post('/admin/settings/2fa/webauthn/register-verify', res),
    deleteWebauthn: (id) => del(`/admin/settings/2fa/webauthn/${encodeURIComponent(id)}`, {}),
    renameWebauthn: (id, name) => put(`/admin/settings/2fa/webauthn/${id}`, { name }),

    loginTotp: (code) => post('/login/totp', { code }),
    getWebauthnLoginOptions: () => post('/login/webauthn/options'),
    verifyWebauthnLogin: (res) => post('/login/webauthn/verify', res)
  };
})();
