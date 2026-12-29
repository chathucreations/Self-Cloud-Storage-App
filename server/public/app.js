/* SelfCloud web UI — vanilla JS, authenticated with a session-scoped bearer token. */
(() => {
  'use strict';

  const SESSION_KEY = 'selfcloud.session.v1';
  const IMPERSONATION_KEY = 'selfcloud.impersonation.v1';
  const THEME_KEY = 'selfcloud.theme.v1';
  const VIEW_KEY = 'selfcloud.view.v1';
  const API = '/api';

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  const els = {};
  const ids = [
    'bootScreen', 'authView', 'loginForm', 'loginUsername', 'loginPassword', 'loginError', 'loginSubmit',
    'togglePassword', 'appView', 'sidebar', 'sidebarClose', 'sidebarBackdrop', 'menuBtn', 'newFolderSide',
    'newFolderTop', 'logoutBtn', 'userAvatar', 'userName', 'searchInput', 'clearSearch', 'uploadsPill',
    'uploadsPillText', 'uploadBtn', 'refreshBtn', 'breadcrumbs', 'sortSelect', 'orderBtn', 'orderLabel',
    'viewListBtn', 'viewGridBtn', 'pageTitle', 'pageSubtitle', 'activeFilter', 'dropzone', 'fileArea',
    'uploadsPanel', 'uploadsSummary', 'uploadsClose', 'uploadsList', 'uploadsClear', 'toasts', 'modalRoot',
    'dragOverlay', 'filePicker', 'dashboardPage', 'filesPage', 'usersPage', 'usersNavBtn', 'userRole',
    'impersonationBar', 'impersonationText', 'returnToAdminBtn', 'themeToggle', 'themeToggleLabel',
    'authThemeToggle',
    'loginIntro', 'loginTabPassword', 'loginTabOtp', 'passwordPanel', 'otpPanel', 'otpPhone', 'otpSendBtn',
    'otpCodeField', 'otpCode', 'otpHint', 'userChip',
  ];

  const state = {
    token: null,
    user: null,
    theme: 'light',
    impersonation: null,
    page: 'dashboard',
    dashboard: null,
    dashboardLoading: false,
    dashboardError: null,
    dashboardSeq: 0,
    usersData: null,
    usersLoading: false,
    usersError: null,
    usersSeq: 0,
    smsData: null,
    smsLoading: false,
    smsError: null,
    smsSeq: 0,
    folderId: 'root',
    folder: { id: 'root', name: 'My Drive', type: 'folder' },
    breadcrumb: [{ id: 'root', name: 'My Drive' }],
    items: [],
    total: 0,
    sort: 'name',
    order: 'asc',
    type: 'all',
    search: '',
    view: safeLocalGet(VIEW_KEY) === 'grid' ? 'grid' : 'list',
    loading: false,
    error: null,
    loadSeq: 0,
    uploads: new Map(),
    uploadRenderQueued: false,
    picker: null,
    previewUrl: null,
    modalKeyHandler: null,
    leaving: false,
    login: { mode: 'password', phone: '', sent: false, resendAt: 0, resendTimer: null },
  };

  // ---------------------------------------------------------------------------
  // Small utilities
  // ---------------------------------------------------------------------------
  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[ch]));
  }

  function icon(name, extraClass = '') {
    return `<svg class="icon ${extraClass}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
  }

  function safeLocalGet(key) {
    try { return window.localStorage.getItem(key); } catch { return null; }
  }
  function safeLocalSet(key, value) {
    try { window.localStorage.setItem(key, value); } catch { /* ignore */ }
  }
  function readSession() {
    try {
      const raw = window.sessionStorage.getItem(SESSION_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch { return null; }
  }
  function writeSession() {
    try {
      window.sessionStorage.setItem(SESSION_KEY, JSON.stringify({ token: state.token, user: state.user }));
    } catch { /* ignore */ }
  }
  function clearSession() {
    try { window.sessionStorage.removeItem(SESSION_KEY); } catch { /* ignore */ }
  }
  function readImpersonation() {
    try {
      const raw = window.sessionStorage.getItem(IMPERSONATION_KEY);
      if (!raw) return null;
      const data = JSON.parse(raw);
      if (!data || typeof data.adminToken !== 'string' || !data.adminToken || !data.adminUser) return null;
      return { adminToken: data.adminToken, adminUser: data.adminUser };
    } catch { return null; }
  }
  function writeImpersonation(value) {
    try {
      if (value) window.sessionStorage.setItem(IMPERSONATION_KEY, JSON.stringify(value));
      else window.sessionStorage.removeItem(IMPERSONATION_KEY);
    } catch { /* ignore */ }
  }

  // Theme: light is always the default; dark is opt-in and remembered per browser.
  function readTheme() {
    return safeLocalGet(THEME_KEY) === 'dark' ? 'dark' : 'light';
  }
  function applyTheme(theme) {
    const next = theme === 'dark' ? 'dark' : 'light';
    state.theme = next;
    const dark = next === 'dark';
    document.documentElement.setAttribute('data-theme', next);
    const toggle = els.themeToggle;
    if (toggle) {
      const use = $('use', toggle);
      if (use) use.setAttribute('href', dark ? '#i-sun' : '#i-moon');
      const label = dark ? 'Light mode' : 'Dark mode';
      toggle.setAttribute('aria-label', `Switch to ${label.toLowerCase()}`);
      toggle.setAttribute('aria-pressed', String(dark));
      toggle.title = `Switch to ${label.toLowerCase()}`;
      if (els.themeToggleLabel) els.themeToggleLabel.textContent = label;
    }
    if (els.authThemeToggle) {
      const use = $('use', els.authThemeToggle);
      if (use) use.setAttribute('href', dark ? '#i-sun' : '#i-moon');
      const label = dark ? 'Switch to light mode' : 'Switch to dark mode';
      els.authThemeToggle.setAttribute('aria-label', label);
      els.authThemeToggle.title = label;
    }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', dark ? '#0b1220' : '#2563eb');
  }
  function toggleTheme() {
    const next = state.theme === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    safeLocalSet(THEME_KEY, next);
  }

  function formatBytes(bytes) {
    const value = Number(bytes) || 0;
    if (value < 1024) return `${value} B`;
    const units = ['KB', 'MB', 'GB', 'TB'];
    let size = value / 1024;
    let unit = 0;
    while (size >= 1024 && unit < units.length - 1) { size /= 1024; unit += 1; }
    return `${size >= 100 ? size.toFixed(0) : size >= 10 ? size.toFixed(1) : size.toFixed(2)} ${units[unit]}`;
  }

  function formatDate(iso) {
    if (!iso) return '—';
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '—';
    try {
      return new Intl.DateTimeFormat(undefined, {
        year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
      }).format(date);
    } catch {
      return date.toLocaleString();
    }
  }

  function extensionOf(name) {
    const dot = String(name || '').lastIndexOf('.');
    return dot > 0 ? String(name).slice(dot + 1).toLowerCase() : '';
  }

  function fileKind(item) {
    if (item.type === 'folder') return { kind: 'folder', icon: 'folder', label: 'Folder' };
    const mime = String(item.mimeType || '').toLowerCase();
    const ext = extensionOf(item.name);
    if (mime.startsWith('image/')) return { kind: 'image', icon: 'image', label: 'Image' };
    if (mime === 'application/pdf' || ext === 'pdf') return { kind: 'pdf', icon: 'file-text', label: 'PDF' };
    if (mime.startsWith('video/')) return { kind: 'video', icon: 'video', label: 'Video' };
    if (mime.startsWith('audio/')) return { kind: 'audio', icon: 'audio', label: 'Audio' };
    if (['zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz'].includes(ext)) return { kind: 'archive', icon: 'archive', label: 'Archive' };
    if (
      ['txt', 'md', 'csv', 'json', 'xml', 'log', 'yml', 'yaml', 'rtf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx'].includes(ext) ||
      mime.startsWith('text/')
    ) return { kind: 'doc', icon: 'file-text', label: 'Document' };
    return { kind: 'file', icon: 'file', label: 'File' };
  }

  function isImage(item) {
    return item.type === 'file' && String(item.mimeType || '').toLowerCase().startsWith('image/');
  }

  function previewKind(item) {
    if (!item || item.type !== 'file') return null;
    const { kind } = fileKind(item);
    if (kind === 'image' || kind === 'pdf' || kind === 'video' || kind === 'audio') return kind;
    const mime = String(item.mimeType || '').toLowerCase();
    const ext = extensionOf(item.name);
    if ((kind === 'doc' || mime.startsWith('text/')) && ['txt', 'md', 'csv', 'json', 'xml', 'log', 'yml', 'yaml', 'ini', 'conf'].includes(ext) || mime === 'text/plain') {
      if (Number(item.size) <= 2 * 1024 * 1024) return 'text';
    }
    return null;
  }

  function apiMimeFromName(name) {
    const ext = extensionOf(name);
    const map = {
      png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml',
      pdf: 'application/pdf', txt: 'text/plain', md: 'text/markdown', json: 'application/json', csv: 'text/csv',
      mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mp3: 'audio/mpeg', wav: 'audio/wav', zip: 'application/zip',
    };
    return map[ext] || '';
  }

  function iconHtml(item, { thumb = false } = {}) {
    const { kind, icon: iconName } = fileKind(item);
    const attrs = thumb && isImage(item)
      ? ` data-thumb-id="${escapeHtml(item.id)}" data-thumb-version="${escapeHtml(item.version)}"`
      : '';
    return `<span class="file-icon type-${kind}"${attrs}>${icon(iconName)}</span>`;
  }

  function toast(message, type = 'info') {
    const node = document.createElement('div');
    node.className = `toast ${type}`;
    node.innerHTML = `${icon(type === 'error' ? 'alert' : type === 'success' ? 'check' : 'cloud')}<span></span>`;
    $('span', node).textContent = message;
    els.toasts.appendChild(node);
    window.setTimeout(() => {
      node.style.transition = 'opacity .2s, transform .2s';
      node.style.opacity = '0';
      node.style.transform = 'translateY(6px)';
      window.setTimeout(() => node.remove(), 220);
    }, type === 'error' ? 4500 : 3200);
  }

  // ---------------------------------------------------------------------------
  // API layer
  // ---------------------------------------------------------------------------
  class ApiError extends Error {
    constructor(message, code = 'request_failed', status = 0, details = undefined) {
      super(message);
      this.name = 'ApiError';
      this.code = code;
      this.status = status;
      this.details = details;
    }
  }

  async function errorFromResponse(res) {
    let data = null;
    try { data = await res.json(); } catch { /* non-JSON error */ }
    const err = data && data.error ? data.error : {};
    return new ApiError(err.message || `Request failed (HTTP ${res.status}).`, err.code || 'request_failed', res.status, err.details);
  }

  // `anonymous: true` is for the public sign-in endpoints: no bearer token is
  // attached (a stale token must not interfere) and a 401 is a normal error
  // instead of a lost session.
  async function api(path, { method = 'GET', body, headers = {}, anonymous = false } = {}) {
    const finalHeaders = { ...headers };
    if (state.token && !anonymous) finalHeaders.Authorization = `Bearer ${state.token}`;
    let payload = body;
    if (body !== undefined && !(body instanceof FormData)) {
      finalHeaders['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    let res;
    try {
      res = await fetch(path, { method, headers: finalHeaders, body: payload });
    } catch {
      throw new ApiError('Cannot reach the server. Check your connection and try again.', 'network_error');
    }
    if (res.status === 401 && state.token && !anonymous) {
      handleSessionLost();
      throw new ApiError('Your session expired. Please sign in again.', 'unauthorized', 401);
    }
    if (!res.ok) throw await errorFromResponse(res);
    if (res.status === 204) return null;
    return res.json();
  }

  async function apiBlob(path) {
    let res;
    try {
      res = await fetch(path, { headers: { Authorization: `Bearer ${state.token}` } });
    } catch {
      throw new ApiError('Cannot reach the server. Check your connection and try again.', 'network_error');
    }
    if (res.status === 401) {
      handleSessionLost();
      throw new ApiError('Your session expired. Please sign in again.', 'unauthorized', 401);
    }
    if (!res.ok) throw await errorFromResponse(res);
    return res.blob();
  }

  // ---------------------------------------------------------------------------
  // Session / auth
  // ---------------------------------------------------------------------------
  function resetStateForNewSession() {
    abortAllUploads();
    state.uploads.clear();
    state.page = 'dashboard';
    state.dashboard = null;
    state.dashboardLoading = false;
    state.dashboardError = null;
    state.dashboardSeq += 1;
    state.usersData = null;
    state.usersLoading = false;
    state.usersError = null;
    state.usersSeq += 1;
    state.smsData = null;
    state.smsLoading = false;
    state.smsError = null;
    state.smsSeq += 1;
    if (els.usersPage) els.usersPage.innerHTML = '';
    state.folderId = 'root';
    state.folder = { id: 'root', name: 'My Drive', type: 'folder' };
    state.breadcrumb = [{ id: 'root', name: 'My Drive' }];
    state.items = [];
    state.total = 0;
    state.search = '';
    state.type = 'all';
    state.sort = 'name';
    state.order = 'asc';
    state.error = null;
    state.loading = false;
    state.picker = null;
    els.searchInput.value = '';
    els.sortSelect.value = 'name';
    els.uploadsPanel.classList.add('hidden');
    renderUploads();
    closeModal();
  }

  function showLogin(message = '') {
    closeModal();
    resetStateForNewSession();
    clearResendTimer();
    state.login.sent = false;
    state.login.phone = '';
    state.login.resendAt = 0;
    els.otpPhone.value = '';
    els.otpCode.value = '';
    els.otpCodeField.classList.add('hidden');
    setLoginMode('password');
    els.bootScreen.classList.add('hidden');
    els.appView.classList.add('hidden');
    els.authView.classList.remove('hidden');
    els.loginError.textContent = message;
    els.loginError.classList.toggle('hidden', !message);
    els.loginPassword.value = '';
    els.loginSubmit.disabled = false;
    window.setTimeout(() => {
      (els.loginUsername.value ? els.loginPassword : els.loginUsername).focus();
    }, 30);
  }

  function handleSessionLost() {
    if (state.leaving) return;
    state.leaving = true;
    state.token = null;
    state.user = null;
    state.impersonation = null;
    writeImpersonation(null);
    clearSession();
    showLogin('Your session expired. Please sign in again.');
    state.leaving = false;
  }

  // ---------------------------------------------------------------------------
  // Sign-in: password or SMS OTP
  // ---------------------------------------------------------------------------
  function setLoginError(message = '') {
    els.loginError.textContent = message;
    els.loginError.classList.toggle('hidden', !message);
  }

  function setOtpHint(message = '') {
    els.otpHint.textContent = message;
    els.otpHint.classList.toggle('hidden', !message);
  }

  function clearResendTimer() {
    if (state.login.resendTimer) {
      window.clearInterval(state.login.resendTimer);
      state.login.resendTimer = null;
    }
  }

  function otpSecondsRemaining() {
    if (!state.login.sent) return 0;
    return Math.max(0, Math.ceil((state.login.resendAt - Date.now()) / 1000));
  }

  function updateOtpButtons() {
    if (state.login.mode !== 'otp') {
      // Password mode shares the submit button; OTP labels only apply on the phone tab.
      els.loginSubmit.textContent = 'Sign in';
      return;
    }
    if (!state.login.sent) {
      els.loginSubmit.textContent = 'Send code';
      els.otpSendBtn.textContent = 'Send code';
      els.otpSendBtn.disabled = false;
      return;
    }
    const remaining = otpSecondsRemaining();
    els.loginSubmit.textContent = 'Verify and sign in';
    els.otpSendBtn.disabled = remaining > 0;
    els.otpSendBtn.textContent = remaining > 0 ? `Resend in ${remaining}s` : 'Resend code';
  }

  function setLoginMode(mode) {
    const next = mode === 'otp' ? 'otp' : 'password';
    state.login.mode = next;
    const otp = next === 'otp';
    els.loginTabPassword.classList.toggle('is-active', !otp);
    els.loginTabOtp.classList.toggle('is-active', otp);
    els.loginTabPassword.setAttribute('aria-selected', String(!otp));
    els.loginTabOtp.setAttribute('aria-selected', String(otp));
    els.loginTabPassword.tabIndex = otp ? -1 : 0;
    els.loginTabOtp.tabIndex = otp ? 0 : -1;
    els.passwordPanel.classList.toggle('hidden', otp);
    els.otpPanel.classList.toggle('hidden', !otp);
    els.loginIntro.textContent = otp
      ? 'We will text a 6-digit sign-in code to the phone number linked to your account.'
      : 'Use the account created on your SelfCloud server.';
    setLoginError('');
    updateOtpButtons();
    window.setTimeout(() => {
      if (otp) els.otpPhone.focus();
      else (els.loginUsername.value ? els.loginPassword : els.loginUsername).focus();
    }, 30);
  }

  function startResendCountdown(seconds) {
    clearResendTimer();
    const wait = Math.max(0, Number(seconds) || 0);
    state.login.resendAt = Date.now() + wait * 1000;
    updateOtpButtons();
    if (wait <= 0) return;
    state.login.resendTimer = window.setInterval(() => {
      if (!state.login.sent) {
        clearResendTimer();
        return;
      }
      if (Date.now() >= state.login.resendAt) clearResendTimer();
      updateOtpButtons();
    }, 250);
  }

  function resetOtpState() {
    clearResendTimer();
    state.login.sent = false;
    state.login.phone = '';
    state.login.resendAt = 0;
    els.otpCodeField.classList.add('hidden');
    els.otpCode.value = '';
    setOtpHint('');
    updateOtpButtons();
  }

  function finishLogin(data) {
    state.token = data.token;
    state.user = data.user;
    state.impersonation = null;
    writeImpersonation(null);
    writeSession();
    resetStateForNewSession();
    enterApp();
    toast(`Welcome back, ${data.user.username}.`, 'success');
  }

  async function requestOtpCode() {
    const phone = els.otpPhone.value.trim();
    if (!phone) {
      setLoginError('Enter the phone number linked to your account.');
      els.otpPhone.focus();
      return false;
    }
    setLoginError('');
    setOtpHint('');
    els.loginSubmit.disabled = true;
    els.otpSendBtn.disabled = true;
    try {
      const data = await api(`${API}/auth/otp/request`, {
        method: 'POST',
        body: { phone },
        anonymous: true,
      });
      state.login.sent = true;
      state.login.phone = phone;
      els.otpCodeField.classList.remove('hidden');
      els.otpCode.value = '';
      const minutes = Math.max(1, Math.round((data.expiresInSeconds || 600) / 60));
      setOtpHint(`If ${phone} is linked to an account, a 6-digit code is on its way. It expires in ${minutes} minute${minutes === 1 ? '' : 's'}.`);
      startResendCountdown(data.resendAfterSeconds ?? 60);
      window.setTimeout(() => els.otpCode.focus(), 30);
      return true;
    } catch (err) {
      // A cooldown response means a code was sent recently; show the code field
      // and mirror the server's countdown instead of letting the user retry.
      if (err.code === 'otp_cooldown' && err.details?.retryAfterSeconds) {
        state.login.sent = true;
        state.login.phone = phone;
        els.otpCodeField.classList.remove('hidden');
        startResendCountdown(err.details.retryAfterSeconds);
        setOtpHint('A code was sent recently. Enter it below, or wait for the resend timer.');
        return false;
      }
      setLoginError(err.message || 'Could not send the verification code.');
      return false;
    } finally {
      els.loginSubmit.disabled = false;
      updateOtpButtons();
    }
  }

  async function login(event) {
    event.preventDefault();
    if (state.login.mode === 'otp') {
      if (!state.login.sent) {
        await requestOtpCode();
        return;
      }
      const phone = els.otpPhone.value.trim();
      const code = els.otpCode.value.trim();
      if (!/^\d{6}$/.test(code)) {
        setLoginError('Enter the 6-digit code from the SMS.');
        els.otpCode.focus();
        els.otpCode.select();
        return;
      }
      setLoginError('');
      els.loginSubmit.disabled = true;
      els.loginSubmit.textContent = 'Signing in…';
      try {
        const data = await api(`${API}/auth/otp/verify`, {
          method: 'POST',
          body: { phone, code },
          anonymous: true,
        });
        resetOtpState();
        finishLogin(data);
      } catch (err) {
        const remaining = err.details?.attemptsRemaining;
        if (err.code === 'invalid_otp' && Number.isInteger(remaining)) {
          setLoginError(`${err.message} ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`);
        } else {
          setLoginError(err.message || 'Sign in failed.');
        }
        if (err.code === 'otp_attempts_exceeded' || err.code === 'otp_expired') {
          els.otpCode.value = '';
          setOtpHint('Request a new code to try again.');
        }
        els.otpCode.focus();
        els.otpCode.select();
      } finally {
        if (document.body.contains(els.loginSubmit)) {
          els.loginSubmit.disabled = false;
          updateOtpButtons();
        }
      }
      return;
    }

    const username = els.loginUsername.value.trim();
    const password = els.loginPassword.value;
    if (!username || !password) {
      setLoginError('Enter both your username and password.');
      return;
    }
    setLoginError('');
    els.loginSubmit.disabled = true;
    els.loginSubmit.textContent = 'Signing in…';
    try {
      const data = await api(`${API}/auth/login`, {
        method: 'POST',
        body: { username, password },
        anonymous: true,
      });
      finishLogin(data);
    } catch (err) {
      setLoginError(err.message || 'Sign in failed.');
      els.loginPassword.focus();
      els.loginPassword.select();
    } finally {
      els.loginSubmit.disabled = false;
      if (state.login.mode === 'otp') updateOtpButtons();
      else els.loginSubmit.textContent = 'Sign in';
    }
  }

  async function logout() {
    if (state.leaving) return;
    const adminToken = state.impersonation?.adminToken;
    state.leaving = true;
    try {
      if (adminToken && adminToken !== state.token) {
        await fetch(`${API}/auth/logout`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${adminToken}` },
        });
      }
    } catch { /* best effort: the admin session is abandoned locally regardless */ }
    try {
      if (state.token) {
        await fetch(`${API}/auth/logout`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${state.token}` },
        });
      }
    } catch { /* logging out locally still works if the server is unreachable */ }
    state.token = null;
    state.user = null;
    state.impersonation = null;
    writeImpersonation(null);
    clearSession();
    showLogin();
    state.leaving = false;
    toast('You have been signed out.');
  }

  function isSuperAdmin() {
    return state.user?.role === 'super_admin';
  }

  function syncRoleUi() {
    const admin = isSuperAdmin();
    els.usersNavBtn.classList.toggle('hidden', !admin);
    if (els.userRole) els.userRole.textContent = admin ? 'Super admin' : 'Member';
  }

  function renderUserIdentity() {
    const username = state.user?.username || 'User';
    els.userName.textContent = username;
    els.userAvatar.textContent = ([...username.trim()][0] || 'U').toUpperCase();
    els.userChip.title = state.user?.phone ? `Edit profile · +${state.user.phone}` : 'Edit profile';
    els.userChip.setAttribute(
      'aria-label',
      state.user?.phone ? `Edit profile for ${username}, phone +${state.user.phone}` : `Edit profile for ${username}`,
    );
    syncRoleUi();
    renderImpersonationBar();
  }

  function renderImpersonationBar() {
    const active = Boolean(state.impersonation && state.user);
    els.impersonationBar.classList.toggle('hidden', !active);
    els.appView.classList.toggle('is-impersonating', active);
    if (active) {
      els.impersonationText.innerHTML = `Signed in as <strong>${escapeHtml(state.user.username)}</strong> <span class="muted">· auto-login from ${escapeHtml(state.impersonation.adminUser?.username || 'admin')}</span>`;
    } else {
      els.impersonationText.textContent = '';
    }
  }

  async function returnToAdmin() {
    const impersonation = state.impersonation;
    if (!impersonation) return;
    const impersonatedToken = state.token;
    state.leaving = true;
    try {
      if (impersonatedToken) {
        await fetch(`${API}/auth/logout`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${impersonatedToken}` },
        });
      }
    } catch { /* the impersonated token simply expires on its own */ }
    state.impersonation = null;
    writeImpersonation(null);
    state.token = impersonation.adminToken;
    state.user = impersonation.adminUser;
    writeSession();
    try {
      const me = await api(`${API}/auth/me`);
      state.user = me.user;
      writeSession();
    } catch (err) {
      state.leaving = false;
      if (err.status === 401) {
        state.token = null;
        state.user = null;
        clearSession();
        showLogin('Your admin session expired. Please sign in again.');
        return;
      }
      // Server unreachable: keep the saved admin session and let the app retry.
    }
    state.leaving = false;
    resetStateForNewSession();
    enterApp();
    toast(`Back as ${state.user?.username || 'admin'}.`, 'success');
  }

  function enterApp() {
    els.bootScreen.classList.add('hidden');
    els.authView.classList.add('hidden');
    els.appView.classList.remove('hidden');
    renderUserIdentity();
    closeSidebar();
    renderViewToggle();
    renderSortControls();
    showPage('dashboard');
    window.scrollTo(0, 0);
    loadDashboard();
  }

  // ---------------------------------------------------------------------------
  // File listing
  // ---------------------------------------------------------------------------
  async function loadFiles({ silent = false } = {}) {
    if (!state.token) return;
    const seq = ++state.loadSeq;
    state.error = null;
    if (!silent) {
      state.loading = true;
      renderHeader();
      renderFilterChips();
      renderFiles();
    }
    try {
      const params = new URLSearchParams({
        sort: state.sort, order: state.order, type: state.type, limit: '500',
      });
      if (state.search) params.set('search', state.search);
      else params.set('folderId', state.folderId);
      const data = await api(`${API}/files?${params.toString()}`);
      if (seq !== state.loadSeq) return;
      state.items = data.items || [];
      state.total = data.total ?? state.items.length;
      if (!state.search) {
        state.folder = data.folder || { id: 'root', name: 'My Drive', type: 'folder' };
        state.breadcrumb = data.breadcrumb || [{ id: 'root', name: 'My Drive' }];
        state.folderId = state.folder.id || 'root';
      }
      state.loading = false;
      renderAll();
    } catch (err) {
      if (seq !== state.loadSeq || err.code === 'unauthorized') return;
      if (err.code === 'folder_not_found' && !state.search) {
        state.folderId = 'root';
        toast('That folder no longer exists. Returning to My Drive.', 'error');
        loadFiles();
        return;
      }
      state.loading = false;
      state.error = err.message || 'Could not load this folder.';
      renderAll();
    }
  }

  function renderAll() {
    renderSidebar();
    renderBreadcrumbs();
    renderHeader();
    renderFilterChips();
    renderFiles();
    renderViewToggle();
    renderSortControls();
  }

  function renderSidebar() {
    const onFiles = state.page === 'files';
    const dashBtn = $('[data-nav="dashboard"]', els.sidebar);
    if (dashBtn) dashBtn.classList.toggle('active', state.page === 'dashboard');
    const driveActive = onFiles && !state.search && state.folderId === 'root' && state.type === 'all';
    const driveBtn = $('[data-nav="drive"]', els.sidebar);
    if (driveBtn) driveBtn.classList.toggle('active', driveActive);
    if (els.usersNavBtn) els.usersNavBtn.classList.toggle('active', state.page === 'users');
    $$('[data-nav="type"]', els.sidebar).forEach((btn) => {
      const type = btn.dataset.type;
      const active = onFiles && state.type === type && !(type === 'all' && driveActive);
      btn.classList.toggle('active', active);
    });
  }

  function renderBreadcrumbs() {
    let html = '';
    if (state.search) {
      html += `<button class="crumb" type="button" data-crumb-id="root">${icon('home')}<span>My Drive</span></button>`;
      html += `${icon('chevron-right', 'crumb-sep')}<span class="chip">${icon('search')}<span>${escapeHtml(state.search)}</span></span>`;
    } else {
      const crumbs = state.breadcrumb.length ? state.breadcrumb : [{ id: 'root', name: 'My Drive' }];
      html = crumbs.map((crumb, index) => {
        const isLast = index === crumbs.length - 1;
        const label = crumb.id === 'root' ? `<span>${escapeHtml(crumb.name || 'My Drive')}</span>` : `<span>${escapeHtml(crumb.name)}</span>`;
        return `${index > 0 ? icon('chevron-right', 'crumb-sep') : ''}<button class="crumb ${isLast ? 'current' : ''}" type="button" data-crumb-id="${escapeHtml(crumb.id)}" title="${escapeHtml(crumb.name)}">${index === 0 ? icon('home') : ''}${label}</button>`;
      }).join('');
    }
    els.breadcrumbs.innerHTML = html;
  }

  function renderHeader() {
    const typeLabel = state.type === 'file' ? 'files' : state.type === 'folder' ? 'folders' : 'items';
    if (state.search) {
      els.pageTitle.textContent = 'Search results';
      els.pageSubtitle.textContent = state.loading ? 'Searching…' : `${state.total} ${typeLabel} matching “${state.search}”`;
    } else {
      els.pageTitle.textContent = state.folder?.name || 'My Drive';
      els.pageSubtitle.textContent = state.loading ? 'Loading…' : `${state.total} ${typeLabel}`;
    }
  }

  function renderFilterChips() {
    const chips = [];
    if (state.search) {
      chips.push(`<span class="chip">${icon('search')} Search: ${escapeHtml(state.search)}<button type="button" data-chip-clear="search" aria-label="Clear search">${icon('x')}</button></span>`);
    }
    if (state.type !== 'all') {
      chips.push(`<span class="chip">${icon(state.type === 'folder' ? 'folder' : 'file')} ${state.type === 'folder' ? 'Folders only' : 'Files only'}<button type="button" data-chip-clear="type" aria-label="Clear filter">${icon('x')}</button></span>`);
    }
    els.activeFilter.innerHTML = chips.join('');
  }

  function renderViewToggle() {
    els.viewListBtn.classList.toggle('active', state.view === 'list');
    els.viewGridBtn.classList.toggle('active', state.view === 'grid');
    els.viewListBtn.setAttribute('aria-pressed', String(state.view === 'list'));
    els.viewGridBtn.setAttribute('aria-pressed', String(state.view === 'grid'));
  }

  function renderSortControls() {
    els.sortSelect.value = state.sort;
    const labels = {
      name: ['A–Z', 'Z–A'],
      modified: ['Oldest', 'Newest'],
      size: ['Smallest', 'Largest'],
      type: ['A–Z', 'Z–A'],
    };
    const pair = labels[state.sort] || labels.name;
    els.orderLabel.textContent = state.order === 'asc' ? pair[0] : pair[1];
    els.orderBtn.title = state.order === 'asc' ? 'Ascending — click for descending' : 'Descending — click for ascending';
  }

  function skeletonHtml() {
    const rows = Array.from({ length: 6 }, () => `
      <div class="skeleton-row">
        <div class="sk sk-icon"></div>
        <div class="sk-lines"><div class="sk sk-line"></div><div class="sk sk-line short"></div></div>
      </div>`).join('');
    return `<div class="skeleton-list" aria-label="Loading files">${rows}</div>`;
  }

  function emptyStateHtml() {
    if (state.search) {
      return `<div class="empty-state">
        <div class="empty-art">${icon('search')}</div>
        <h2>No matches found</h2>
        <p>Nothing named “${escapeHtml(state.search)}” is in this view. Try a different search or clear the filters.</p>
        <button class="btn btn-secondary" type="button" data-empty-action="clear-search">Clear search</button>
      </div>`;
    }
    if (state.type !== 'all') {
      return `<div class="empty-state">
        <div class="empty-art">${icon(state.type === 'folder' ? 'folder' : 'file')}</div>
        <h2>No ${state.type === 'folder' ? 'folders' : 'files'} here yet</h2>
        <p>${state.type === 'folder' ? 'Create a folder to start organizing this space.' : 'Upload a file from your device or drop it anywhere on this page.'}</p>
        ${state.type === 'folder'
          ? `<button class="btn btn-primary" type="button" data-empty-action="new-folder">${icon('plus')} New folder</button>`
          : `<button class="btn btn-primary" type="button" data-empty-action="upload">${icon('upload')} Upload files</button>`}
      </div>`;
    }
    return `<div class="empty-state">
      <div class="empty-art">${icon('folder-plus')}</div>
      <h2>${state.folderId === 'root' ? 'Your drive is ready for its first file' : 'This folder is empty'}</h2>
      <p>Upload files or create a folder. On Android, enable Auto-Sync to back up a phone folder over Wi-Fi automatically.</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center">
        <button class="btn btn-primary" type="button" data-empty-action="upload">${icon('upload')} Upload files</button>
        <button class="btn btn-secondary" type="button" data-empty-action="new-folder">${icon('folder-plus')} New folder</button>
      </div>
    </div>`;
  }

  function publicBadge() {
    return `<span class="badge-public" title="Anyone with the public link can view and download this file">${icon('share')} Public</span>`;
  }

  function actionButtons(item) {
    const id = escapeHtml(item.id);
    const name = escapeHtml(item.name);
    const download = item.type === 'file'
      ? `<button class="icon-btn" type="button" data-action="download" data-id="${id}" title="Download ${name}" aria-label="Download ${name}">${icon('download')}</button>`
      : '';
    const share = item.type === 'file'
      ? `<button class="icon-btn ${item.isPublic ? 'is-public' : ''}" type="button" data-action="share" data-id="${id}" title="${item.isPublic ? 'Public link — manage sharing' : 'Share'} ${name}" aria-label="${item.isPublic ? 'Manage public link for' : 'Share'} ${name}">${icon('share')}</button>`
      : '';
    return `${download}${share}
      <button class="icon-btn rename-btn" type="button" data-action="rename" data-id="${id}" title="Rename ${name}" aria-label="Rename ${name}">${icon('edit')}</button>
      <button class="icon-btn move-btn" type="button" data-action="move" data-id="${id}" title="Move ${name}" aria-label="Move ${name}">${icon('move')}</button>
      <button class="icon-btn danger" type="button" data-action="delete" data-id="${id}" title="Delete ${name}" aria-label="Delete ${name}">${icon('trash')}</button>`;
  }

  function listViewHtml(items) {
    const rows = items.map((item) => {
      const size = item.type === 'folder' ? '—' : formatBytes(item.size);
      const date = formatDate(item.modifiedAt);
      const name = escapeHtml(item.name);
      const id = escapeHtml(item.id);
      return `<div class="file-row" data-row-id="${id}">
        <div class="file-name-cell">
          <button class="file-open" type="button" data-open="${id}" title="${item.type === 'folder' ? 'Open' : previewKind(item) ? 'Preview' : 'Download'} ${name}">
            ${iconHtml(item, { thumb: true })}
            <span class="file-name-wrap">
              <span class="file-name-line">
                <span class="file-name">${name}</span>
                ${item.isPublic ? publicBadge() : ''}
              </span>
              <span class="file-meta-mobile">${size} · ${escapeHtml(date)}</span>
            </span>
          </button>
        </div>
        <div class="col-size">${size}</div>
        <div class="col-date">${escapeHtml(date)}</div>
        <div class="file-actions">${actionButtons(item)}</div>
      </div>`;
    }).join('');
    return `<div class="file-list" role="list" aria-label="Files">
      <div class="file-list-head" aria-hidden="true"><div>Name</div><div>Size</div><div>Last modified</div><div class="col-actions">Actions</div></div>
      ${rows}
    </div>`;
  }

  function gridViewHtml(items) {
    const cards = items.map((item) => {
      const size = item.type === 'folder' ? 'Folder' : formatBytes(item.size);
      const date = formatDate(item.modifiedAt);
      const name = escapeHtml(item.name);
      const id = escapeHtml(item.id);
      return `<article class="file-card" data-row-id="${id}">
        <div class="file-card-actions">${actionButtons(item)}</div>
        <button class="file-card-open" type="button" data-open="${id}" title="${item.type === 'folder' ? 'Open' : previewKind(item) ? 'Preview' : 'Download'} ${name}">
          <span class="file-card-thumb">${iconHtml(item, { thumb: true })}</span>
          <span class="file-card-info">
            <span class="file-card-name">${name}</span>
            <span class="file-card-meta">${size} · ${escapeHtml(date)}</span>
            ${item.isPublic ? publicBadge() : ''}
          </span>
        </button>
      </article>`;
    }).join('');
    return `<div class="file-grid" role="list" aria-label="Files">${cards}</div>`;
  }

  function renderFiles() {
    if (state.loading) {
      els.fileArea.innerHTML = skeletonHtml();
      return;
    }
    if (state.error) {
      els.fileArea.innerHTML = `<div class="load-error">
        ${icon('alert')}
        <strong>Could not load files</strong>
        <span class="muted">${escapeHtml(state.error)}</span>
        <button class="btn btn-secondary" type="button" data-empty-action="retry">${icon('refresh')} Try again</button>
      </div>`;
      return;
    }
    if (!state.items.length) {
      els.fileArea.innerHTML = emptyStateHtml();
      return;
    }
    els.fileArea.innerHTML = state.view === 'grid' ? gridViewHtml(state.items) : listViewHtml(state.items);
    hydrateThumbnails();
  }

  // ---------------------------------------------------------------------------
  // Image thumbnails (authenticated fetch -> object URL, small concurrency pool)
  // ---------------------------------------------------------------------------
  const thumbCache = new Map();   // key -> { url } | { promise }
  const thumbQueue = [];
  let thumbActive = 0;

  function cacheThumbUrl(key, url) {
    thumbCache.set(key, { url });
    while (thumbCache.size > 160) {
      const oldestKey = thumbCache.keys().next().value;
      const old = thumbCache.get(oldestKey);
      thumbCache.delete(oldestKey);
      if (old && old.url) URL.revokeObjectURL(old.url);
    }
  }

  function clearThumbCache() {
    for (const entry of thumbCache.values()) {
      if (entry && entry.url) URL.revokeObjectURL(entry.url);
    }
    thumbCache.clear();
    thumbQueue.length = 0;
  }

  function applyThumb(el, url) {
    if (!el.isConnected) return;
    const img = document.createElement('img');
    img.alt = '';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.src = url;
    el.textContent = '';
    el.appendChild(img);
    const wrap = el.closest('.file-card-thumb');
    if (wrap) wrap.classList.add('type-image-real');
  }

  function hydrateThumbnails(root = els.fileArea) {
    $$('[data-thumb-id]', root).forEach((el) => {
      const id = el.dataset.thumbId;
      const version = el.dataset.thumbVersion || '1';
      const key = `${id}:${version}`;
      const cached = thumbCache.get(key);
      if (cached && cached.url) {
        applyThumb(el, cached.url);
        return;
      }
      if (el.dataset.thumbQueued === '1') return;
      el.dataset.thumbQueued = '1';
      thumbQueue.push({ el, id, version, key });
    });
    pumpThumbQueue();
  }

  function pumpThumbQueue() {
    while (thumbActive < 4 && thumbQueue.length) {
      const job = thumbQueue.shift();
      if (!job.el.isConnected) continue;
      thumbActive += 1;
      getThumbUrl(job.id, job.version, job.key)
        .then((url) => applyThumb(job.el, url))
        .catch(() => { /* fall back to the generic image icon */ })
        .finally(() => {
          thumbActive -= 1;
          pumpThumbQueue();
        });
    }
  }

  function getThumbUrl(id, version, key) {
    const cached = thumbCache.get(key);
    if (cached && cached.url) return Promise.resolve(cached.url);
    if (cached && cached.promise) return cached.promise;
    const promise = apiBlob(`${API}/files/${encodeURIComponent(id)}/download?inline=1`)
      .then((blob) => {
        const url = URL.createObjectURL(blob);
        cacheThumbUrl(key, url);
        return url;
      })
      .catch((err) => {
        thumbCache.delete(key);
        throw err;
      });
    thumbCache.set(key, { promise });
    return promise;
  }

  // ---------------------------------------------------------------------------
  // Dashboard
  // ---------------------------------------------------------------------------
  const DASHBOARD_TYPES = {
    images: { label: 'Images', icon: 'image', iconClass: 'image' },
    videos: { label: 'Videos', icon: 'video', iconClass: 'video' },
    audio: { label: 'Audio', icon: 'audio', iconClass: 'audio' },
    documents: { label: 'Documents', icon: 'file-text', iconClass: 'doc' },
    archives: { label: 'Archives', icon: 'archive', iconClass: 'archive' },
    other: { label: 'Other', icon: 'file', iconClass: 'file' },
  };

  function formatRelative(iso) {
    if (!iso) return '—';
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '—';
    const diffSeconds = Math.round((date.getTime() - Date.now()) / 1000);
    const abs = Math.abs(diffSeconds);
    if (abs < 45) return 'just now';
    try {
      const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
      if (abs < 3600) return rtf.format(Math.round(diffSeconds / 60), 'minute');
      if (abs < 86400) return rtf.format(Math.round(diffSeconds / 3600), 'hour');
      if (abs < 86400 * 14) return rtf.format(Math.round(diffSeconds / 86400), 'day');
    } catch { /* fall through to absolute date */ }
    return formatDate(iso);
  }

  function activityLabel(entry) {
    if (entry.action === 'delete') return 'Deleted';
    if (Number(entry.version) > 1) return 'Updated';
    return entry.type === 'folder' ? 'Created folder' : 'Uploaded';
  }

  async function loadDashboard() {
    if (!state.token) return;
    const seq = ++state.dashboardSeq;
    state.dashboardError = null;
    state.dashboardLoading = true;
    if (state.page === 'dashboard' && !state.dashboard) renderDashboard();
    els.dashboardPage.classList.toggle('is-refreshing', true);
    try {
      const data = await api(`${API}/dashboard`);
      if (seq !== state.dashboardSeq) return;
      state.dashboard = data;
      state.dashboardLoading = false;
      els.dashboardPage.classList.remove('is-refreshing');
      if (state.page === 'dashboard') renderDashboard();
    } catch (err) {
      if (seq !== state.dashboardSeq || err.code === 'unauthorized') return;
      state.dashboardLoading = false;
      els.dashboardPage.classList.remove('is-refreshing');
      state.dashboardError = err.message || 'Could not load the dashboard.';
      if (state.dashboard) {
        // Keep showing the last good overview and surface the failure as a toast.
        const message = state.dashboardError;
        state.dashboardError = null;
        toast(message, 'error');
      } else if (state.page === 'dashboard') {
        renderDashboard();
      }
    }
  }

  function dashboardSkeletonHtml() {
    const cards = Array.from({ length: 4 }, () => `
      <div class="stat-card">
        <div class="sk sk-stat-icon"></div>
        <div class="sk-lines"><div class="sk sk-line short"></div><div class="sk sk-line"></div><div class="sk sk-line short"></div></div>
      </div>`).join('');
    const row = `<div class="sk-row"><div class="sk sk-icon"></div><div class="sk-lines"><div class="sk sk-line"></div><div class="sk sk-line short"></div></div></div>`;
    const panel = `<section class="dash-card"><div class="sk sk-line short" style="margin-bottom:16px"></div>${row}${row}${row}</section>`;
    return `<div class="dash-head"><div><h1>Dashboard</h1><p class="muted">Loading your server overview…</p></div></div>
      <div class="dash-stats">${cards}</div>
      <div class="dash-grid"><div class="dash-col">${panel}${panel}</div><div class="dash-col">${panel}${panel}</div></div>`;
  }

  function renderDashboard() {
    if (!state.token) return;
    if (state.dashboardError && !state.dashboard) {
      els.dashboardPage.innerHTML = `<div class="dash-head"><div><h1>Dashboard</h1><p class="muted">Overview of your SelfCloud server.</p></div></div>
        <div class="load-error">${icon('alert')}<strong>Could not load the dashboard</strong><span class="muted">${escapeHtml(state.dashboardError)}</span><button class="btn btn-secondary" type="button" data-dash-action="refresh">${icon('refresh')} Try again</button></div>`;
      return;
    }
    if (!state.dashboard) {
      els.dashboardPage.innerHTML = dashboardSkeletonHtml();
      return;
    }

    const data = state.dashboard;
    const username = data.user?.username || state.user?.username || 'there';
    const storage = data.storage || {};
    const usedBytes = Number(storage.usedBytes || 0);
    const fileCount = Number(storage.fileCount || 0);
    const folderCount = Number(storage.folderCount || 0);
    const maxUpload = Number(data.limits?.maxUploadBytes || 0);
    const types = (storage.types || []).filter((entry) => Number(entry.count) > 0);
    const activityCount = Number(data.activityCount || 0);

    const typeRows = types.length
      ? types.map((entry) => {
        const meta = DASHBOARD_TYPES[entry.kind] || DASHBOARD_TYPES.other;
        const bytes = Number(entry.bytes || 0);
        const pct = usedBytes > 0 ? (bytes / usedBytes) * 100 : 0;
        const share = usedBytes > 0 ? Math.round((bytes / usedBytes) * 100) : 0;
        const count = Number(entry.count || 0);
        return `<div class="type-row">
          <span class="file-icon type-${meta.iconClass}">${icon(meta.icon)}</span>
          <div class="type-info">
            <div class="type-top">
              <span class="type-name">${meta.label}</span>
              <span class="type-meta">${count} file${count === 1 ? '' : 's'} · ${escapeHtml(formatBytes(bytes))}</span>
            </div>
            <div class="type-bar"><div class="type-bar-fill kind-${escapeHtml(entry.kind)}" style="width:${Math.max(2, Math.min(100, pct)).toFixed(1)}%"></div></div>
          </div>
          <span class="type-share">${share}%</span>
        </div>`;
      }).join('')
      : `<div class="dash-empty">${icon('hard-drive')}<span>No files yet. Upload something and the breakdown will appear here.</span></div>`;

    const recentFiles = data.recentFiles || [];
    const recentRows = recentFiles.length
      ? recentFiles.map((item) => {
        const canPreview = Boolean(previewKind(item));
        return `<button class="recent-row" type="button" data-dash-open="${escapeHtml(item.id)}" title="${canPreview ? 'Preview' : 'Show in folder'} ${escapeHtml(item.name)}">
          ${iconHtml(item, { thumb: true })}
          <span class="recent-info">
            <span class="recent-name">${escapeHtml(item.name)}</span>
            <span class="recent-meta">${escapeHtml(formatBytes(item.size))} · ${escapeHtml(formatDate(item.modifiedAt))}</span>
          </span>
          ${icon('chevron-right', 'recent-chev')}
        </button>`;
      }).join('')
      : `<div class="dash-empty">${icon('file')}<span>No files uploaded yet.</span></div>`;

    const activity = data.activity || [];
    const activityRows = activity.length
      ? activity.map((entry) => {
        const pseudo = { type: entry.type, name: entry.name || 'item', mimeType: entry.mimeType };
        return `<li class="activity-row">
          ${iconHtml(pseudo)}
          <div class="activity-info">
            <span class="activity-text"><strong>${escapeHtml(activityLabel(entry))}</strong> ${escapeHtml(entry.name || 'item')}</span>
            <span class="activity-time" title="${escapeHtml(formatDate(entry.at))}">${escapeHtml(formatRelative(entry.at))}</span>
          </div>
        </li>`;
      }).join('')
      : `<li class="dash-empty">${icon('activity')}<span>No activity yet. Everything you upload, rename or delete shows up here.</span></li>`;

    els.dashboardPage.innerHTML = `
      <div class="dash-head">
        <div>
          <h1>Dashboard</h1>
          <p class="muted">Welcome back, <strong>${escapeHtml(username)}</strong>. Here is what is on your server right now.</p>
        </div>
        <div class="dash-actions">
          <button class="icon-btn" type="button" data-dash-action="refresh" title="Refresh dashboard" aria-label="Refresh dashboard">${icon('refresh')}</button>
          <button class="btn btn-secondary btn-sm" type="button" data-dash-action="new-folder">${icon('folder-plus')} New folder</button>
          <button class="btn btn-primary btn-sm" type="button" data-dash-action="upload">${icon('upload')} Upload files</button>
          <button class="btn btn-ghost btn-sm" type="button" data-dash-action="open-drive">${icon('home')} My Drive</button>
        </div>
      </div>

      <div class="dash-stats">
        <article class="stat-card">
          <span class="stat-icon tone-blue">${icon('hard-drive')}</span>
          <div class="stat-body">
            <span class="stat-label">Storage used</span>
            <strong class="stat-value">${escapeHtml(formatBytes(usedBytes))}</strong>
            <span class="stat-sub">across ${fileCount} file${fileCount === 1 ? '' : 's'}</span>
          </div>
        </article>
        <article class="stat-card">
          <span class="stat-icon tone-green">${icon('file')}</span>
          <div class="stat-body">
            <span class="stat-label">Files</span>
            <strong class="stat-value">${fileCount}</strong>
            <span class="stat-sub">max ${escapeHtml(formatBytes(maxUpload))} per upload</span>
          </div>
        </article>
        <article class="stat-card">
          <span class="stat-icon tone-amber">${icon('folder')}</span>
          <div class="stat-body">
            <span class="stat-label">Folders</span>
            <strong class="stat-value">${folderCount}</strong>
            <span class="stat-sub">in your drive</span>
          </div>
        </article>
        <article class="stat-card">
          <span class="stat-icon tone-violet">${icon('activity')}</span>
          <div class="stat-body">
            <span class="stat-label">Sync events</span>
            <strong class="stat-value">${activityCount}</strong>
            <span class="stat-sub">changes in your history</span>
          </div>
        </article>
      </div>

      <div class="dash-grid">
        <div class="dash-col">
          <section class="dash-card">
            <header class="dash-card-head">
              <h2>Storage by type</h2>
              <span class="muted">${escapeHtml(formatBytes(usedBytes))} used</span>
            </header>
            <div class="type-breakdown">${typeRows}</div>
          </section>

          <section class="dash-card">
            <header class="dash-card-head">
              <h2>Recent files</h2>
              <button class="link-btn" type="button" data-dash-action="open-drive">View all</button>
            </header>
            <div id="dashRecentFiles" class="recent-files">${recentRows}</div>
          </section>
        </div>

        <div class="dash-col">
          <section class="dash-card">
            <header class="dash-card-head">
              <h2>Recent activity</h2>
              <span class="muted">${activityCount ? `latest ${activity.length} of ${activityCount}` : 'nothing yet'}</span>
            </header>
            <ul class="activity-list">${activityRows}</ul>
          </section>

          <section class="dash-card">
            <header class="dash-card-head">
              <h2>Account &amp; server</h2>
              <span class="dash-card-icon">${icon('server')}</span>
            </header>
            <dl class="info-list">
              <div><dt>Signed in as</dt><dd>${escapeHtml(username)}</dd></div>
              <div><dt>Member since</dt><dd>${escapeHtml(formatDate(data.user?.createdAt))}</dd></div>
              <div><dt>Session expires</dt><dd>${escapeHtml(formatDate(data.session?.expiresAt))}</dd></div>
              <div><dt>Max upload size</dt><dd>${escapeHtml(formatBytes(maxUpload))}</dd></div>
              <div><dt>Server time</dt><dd>${escapeHtml(formatDate(data.server?.time))}</dd></div>
              <div><dt>Server version</dt><dd>SelfCloud ${escapeHtml(data.server?.version || '')}</dd></div>
            </dl>
          </section>
        </div>
      </div>`;

    const recentRoot = $('#dashRecentFiles', els.dashboardPage);
    if (recentRoot) hydrateThumbnails(recentRoot);
  }

  function handleDashboardClick(event) {
    const actionBtn = event.target.closest('[data-dash-action]');
    if (actionBtn) {
      const action = actionBtn.dataset.dashAction;
      if (action === 'refresh') loadDashboard();
      if (action === 'open-drive') goToRootFiles();
      if (action === 'upload') {
        goToRootFiles();
        els.filePicker.click();
      }
      if (action === 'new-folder') {
        goToRootFiles();
        openNewFolderModal();
      }
      return;
    }
    const openBtn = event.target.closest('[data-dash-open]');
    if (openBtn) {
      const item = (state.dashboard?.recentFiles || []).find((entry) => entry.id === openBtn.dataset.dashOpen);
      if (!item) return;
      if (previewKind(item)) openPreview(item);
      else navigateFolder(item.parentId || 'root');
    }
  }

  // ---------------------------------------------------------------------------
  // Users & storage management (super admin only)
  // ---------------------------------------------------------------------------
  function generatePassword(length = 16) {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%*-_';
    const out = [];
    const cryptoObj = window.crypto || window.msCrypto;
    if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
      const bytes = new Uint8Array(length);
      cryptoObj.getRandomValues(bytes);
      for (let i = 0; i < length; i += 1) out.push(alphabet[bytes[i] % alphabet.length]);
    } else {
      for (let i = 0; i < length; i += 1) out.push(alphabet[Math.floor(Math.random() * alphabet.length)]);
    }
    return out.join('');
  }

  function wirePasswordGenerator(card, input, button) {
    button.addEventListener('click', () => {
      input.value = generatePassword(16);
      input.focus();
      input.select();
    });
  }

  async function loadSmsSettings() {
    if (!state.token || !isSuperAdmin()) return;
    const seq = ++state.smsSeq;
    state.smsError = null;
    state.smsLoading = true;
    try {
      const data = await api(`${API}/admin/sms`);
      if (seq !== state.smsSeq) return;
      state.smsData = data.sms;
      state.smsLoading = false;
    } catch (err) {
      if (seq !== state.smsSeq || err.code === 'unauthorized') return;
      state.smsLoading = false;
      state.smsError = err.message || 'Could not load SMS settings.';
    }
    if (state.page === 'users') renderUsers();
  }

  async function loadUsers() {
    if (!state.token || !isSuperAdmin()) return;
    const seq = ++state.usersSeq;
    state.usersError = null;
    state.usersLoading = true;
    loadSmsSettings();
    if (state.page === 'users') renderUsers();
    try {
      const data = await api(`${API}/admin/users`);
      if (seq !== state.usersSeq) return;
      state.usersData = data;
      state.usersLoading = false;
      if (state.page === 'users') renderUsers();
    } catch (err) {
      if (seq !== state.usersSeq || err.code === 'unauthorized') return;
      state.usersLoading = false;
      if (err.status === 403) {
        // The account was demoted while this tab kept its old role.
        state.user = { ...(state.user || {}), role: 'user' };
        writeSession();
        syncRoleUi();
        toast('Super admin access is required.', 'error');
        goToRootFiles();
        return;
      }
      state.usersError = err.message || 'Could not load users.';
      if (state.page === 'users') renderUsers();
    }
  }

  function usersSkeletonHtml() {
    const cards = Array.from({ length: 4 }, () => `
      <div class="stat-card">
        <div class="sk sk-stat-icon"></div>
        <div class="sk-lines"><div class="sk sk-line short"></div><div class="sk sk-line"></div><div class="sk sk-line short"></div></div>
      </div>`).join('');
    const row = `<div class="sk-row"><div class="sk sk-icon"></div><div class="sk-lines"><div class="sk sk-line"></div><div class="sk sk-line short"></div></div></div>`;
    return `<div class="dash-head"><div><h1>Users &amp; storage</h1><p class="muted">Loading accounts…</p></div></div>
      <div class="dash-stats">${cards}</div>
      <section class="dash-card"><div class="sk sk-line short" style="margin-bottom:16px"></div>${row}${row}${row}</section>`;
  }

  function userFoldersHtml(user) {
    const folders = user.folders || [];
    if (!folders.length) return '<span class="muted">No top-level folders yet</span>';
    const shown = folders.slice(0, 6);
    const rest = folders.length - shown.length;
    return shown.map((folder) => `<span class="chip">${icon('folder')} ${escapeHtml(folder.name)}</span>`).join('')
      + (rest > 0 ? `<span class="chip chip-more">+${rest} more</span>` : '');
  }

  function smsSettingsHtml() {
    if (state.smsError && !state.smsData) {
      return `<section class="dash-card sms-card">
        <header class="dash-card-head">
          <div><h2>SMS sign-in (OTP)</h2><p class="muted sms-sub">ServerClub SMS gateway configuration.</p></div>
        </header>
        <div class="load-error">${icon('alert')}<strong>Could not load SMS settings</strong><span class="muted">${escapeHtml(state.smsError)}</span><button class="btn btn-secondary" type="button" data-users-action="sms-refresh">${icon('refresh')} Try again</button></div>
      </section>`;
    }
    if (!state.smsData) {
      return `<section class="dash-card sms-card">
        <header class="dash-card-head">
          <div><h2>SMS sign-in (OTP)</h2><p class="muted sms-sub">Loading SMS configuration...</p></div>
        </header>
        <div class="sk-row"><div class="sk sk-line"></div></div>
        <div class="sk-row"><div class="sk sk-line short"></div></div>
      </section>`;
    }

    const sms = state.smsData;
    const configured = Boolean(sms.configured);
    const enabled = Boolean(sms.enabled);
    const tokenConfigured = Boolean(sms.apiTokenConfigured);
    const source = sms.apiTokenSource || 'none';
    const sourceLabel = source === 'admin'
      ? 'Saved in admin area'
      : source === 'env'
        ? 'From server/.env'
        : 'No token saved';
    let bannerText;
    if (configured) {
      bannerText = 'SMS sign-in is active. Users can request a 6-digit code from the sign-in page with the phone number saved in their profile.';
    } else if (!enabled) {
      bannerText = 'SMS sign-in is turned off. Turn it on below and make sure an API token is saved to enable code sign-in.';
    } else {
      bannerText = 'SMS sign-in is not configured on this server. Paste a ServerClub API token below and save to turn it on.';
    }
    const updated = sms.updatedAt
      ? `Last saved by ${escapeHtml(sms.updatedBy || 'admin')} on ${escapeHtml(formatDate(sms.updatedAt))}.`
      : 'Using server/.env defaults.';
    const envToken = sms.env && sms.env.apiTokenConfigured ? 'present' : 'not set';
    const removeButton = source === 'admin'
      ? `<button class="btn btn-secondary" type="button" data-users-action="sms-remove-token">${icon('trash')} Remove saved token</button>`
      : '';

    return `<section class="dash-card sms-card" id="smsSettingsCard">
      <header class="dash-card-head">
        <div>
          <h2>SMS sign-in (OTP)</h2>
          <p class="muted sms-sub">ServerClub SMS gateway. Changes take effect immediately; no restart needed.</p>
        </div>
        <span class="sms-status ${configured ? 'is-on' : 'is-off'}">${icon(configured ? 'check' : 'alert')} ${configured ? 'Configured' : 'Not configured'}</span>
      </header>
      <form id="smsSettingsForm" class="sms-form" novalidate>
        <div class="sms-banner ${configured ? 'is-on' : 'is-off'}">
          ${icon(configured ? 'phone' : 'alert')}
          <span>${bannerText}</span>
        </div>
        <label class="sms-check">
          <input id="smsEnabled" type="checkbox" ${enabled ? 'checked' : ''}>
          <span>
            <strong>Enable SMS sign-in</strong>
            <small>When off, the sign-in page reports that SMS sign-in is not configured.</small>
          </span>
        </label>
        <div class="sms-grid">
          <label class="sms-field sms-field-wide">
            <span class="sms-label">ServerClub API token <span class="sms-source sms-source-${escapeHtml(source)}">${escapeHtml(sourceLabel)}</span></span>
            <input id="smsApiToken" class="modal-input" type="password" maxlength="512" autocomplete="new-password" autocapitalize="none" spellcheck="false" placeholder="${tokenConfigured ? 'Leave blank to keep the current token' : 'Paste your ServerClub API token'}">
            <small>Get the token from the ServerClub SMS portal (sms.serverclub.lk). It is write-only: once saved it is never shown again. Leave blank to keep the current token.</small>
          </label>
          <label class="sms-field sms-field-wide">
            <span>API URL</span>
            <input id="smsApiUrl" class="modal-input" type="url" maxlength="512" value="${escapeHtml(sms.apiUrl)}" required>
          </label>
          <label class="sms-field">
            <span>Sender ID</span>
            <input id="smsSenderId" class="modal-input" type="text" maxlength="64" value="${escapeHtml(sms.senderId)}" required>
          </label>
          <label class="sms-field">
            <span>Request timeout (ms)</span>
            <input id="smsTimeoutMs" class="modal-input" type="number" min="500" max="60000" step="1" value="${Number(sms.timeoutMs)}" required>
          </label>
          <label class="sms-field">
            <span>Code lifetime (seconds)</span>
            <input id="smsOtpTtl" class="modal-input" type="number" min="60" max="3600" step="1" value="${Number(sms.otpTtlSeconds)}" required>
          </label>
          <label class="sms-field">
            <span>Resend cooldown (seconds)</span>
            <input id="smsOtpCooldown" class="modal-input" type="number" min="0" max="3600" step="1" value="${Number(sms.otpCooldownSeconds)}" required>
          </label>
          <label class="sms-field">
            <span>Max verification attempts</span>
            <input id="smsOtpMaxAttempts" class="modal-input" type="number" min="1" max="10" step="1" value="${Number(sms.otpMaxAttempts)}" required>
          </label>
        </div>
        <p id="smsFormError" class="form-error hidden" role="alert"></p>
        <div class="sms-actions">
          <button class="btn btn-primary" type="submit" data-sms-submit>${icon('check')} Save SMS settings</button>
          ${removeButton}
          <span class="muted sms-updated">${updated} server/.env token: ${envToken}.</span>
        </div>
      </form>
    </section>`;
  }

  async function saveSmsSettings(form) {
    const submit = $('[data-sms-submit]', form);
    const errorEl = $('#smsFormError', form);
    const showError = (message) => {
      errorEl.textContent = message;
      errorEl.classList.remove('hidden');
    };
    errorEl.textContent = '';
    errorEl.classList.add('hidden');

    const body = {
      enabled: Boolean($('#smsEnabled', form).checked),
      apiUrl: $('#smsApiUrl', form).value.trim(),
      senderId: $('#smsSenderId', form).value.trim(),
      timeoutMs: Number($('#smsTimeoutMs', form).value),
      otpTtlSeconds: Number($('#smsOtpTtl', form).value),
      otpCooldownSeconds: Number($('#smsOtpCooldown', form).value),
      otpMaxAttempts: Number($('#smsOtpMaxAttempts', form).value),
    };
    const token = $('#smsApiToken', form).value.trim();
    if (token) body.apiToken = token;

    submit.disabled = true;
    try {
      const data = await api(`${API}/admin/sms`, { method: 'PUT', body });
      state.smsData = data.sms;
      state.smsError = null;
      // Clear the write-only token field from the page as soon as it is saved.
      $('#smsApiToken', form).value = '';
      renderUsers();
      toast(data.sms.configured
        ? 'SMS settings saved. SMS sign-in is now active.'
        : 'SMS settings saved. SMS sign-in is not active yet.', 'success');
    } catch (err) {
      submit.disabled = false;
      showError(err.message || 'Could not save SMS settings.');
    }
  }

  async function removeSmsToken() {
    if (!window.confirm('Remove the saved SMS API token? SMS sign-in will stay off until a new token is saved.')) return;
    try {
      const data = await api(`${API}/admin/sms`, { method: 'PUT', body: { removeApiToken: true } });
      state.smsData = data.sms;
      state.smsError = null;
      renderUsers();
      toast('Saved SMS API token removed.', 'success');
    } catch (err) {
      toast(err.message || 'Could not remove the saved SMS token.', 'error');
    }
  }

  function renderUsers() {
    if (!state.token) return;
    if (state.usersError && !state.usersData) {
      els.usersPage.innerHTML = `<div class="dash-head"><div><h1>Users &amp; storage</h1><p class="muted">Accounts and their private server folders.</p></div></div>
        <div class="load-error">${icon('alert')}<strong>Could not load users</strong><span class="muted">${escapeHtml(state.usersError)}</span><button class="btn btn-secondary" type="button" data-users-action="refresh">${icon('refresh')} Try again</button></div>`;
      return;
    }
    if (!state.usersData) {
      els.usersPage.innerHTML = usersSkeletonHtml();
      return;
    }

    const data = state.usersData;
    const totals = data.totals || {};
    const users = data.users || [];
    const userCount = Number(totals.userCount ?? users.length);
    const adminCount = Number(totals.superAdminCount ?? 0);
    const activeSessions = Number(totals.activeSessions ?? 0);
    const fileCount = Number(totals.fileCount ?? 0);
    const folderCount = Number(totals.folderCount ?? 0);
    const usedBytes = Number(totals.usedBytes ?? 0);

    const rows = users.map((user) => {
      const initial = ([...(user.username || 'U').trim()][0] || 'U').toUpperCase();
      const isAdmin = user.role === 'super_admin';
      const isLastAdmin = isAdmin && adminCount <= 1;
      const lockRole = user.isSelf || isLastAdmin;
      const lockDelete = user.isSelf || isLastAdmin;
      const roleTitle = user.isSelf
        ? 'You cannot change your own role'
        : isLastAdmin
          ? 'The last super admin cannot be demoted'
          : isAdmin ? 'Demote to user' : 'Promote to super admin';
      const deleteTitle = user.isSelf
        ? 'You cannot delete your own account'
        : isLastAdmin
          ? 'The last super admin cannot be deleted'
          : `Delete ${user.username}`;
      const passwordTitle = user.isSelf
        ? 'Reset your password (signs you out)'
        : `Reset password for ${user.username}`;
      const loginTitle = user.isSelf
        ? 'You are already signed in as this account'
        : `Login as ${user.username} without a password`;
      const storage = user.storage || {};
      return `<div class="user-row" data-user-id="${escapeHtml(user.id)}">
        <span class="avatar user-avatar">${escapeHtml(initial)}</span>
        <div class="user-main">
          <div class="user-name-line">
            <strong>${escapeHtml(user.username)}</strong>
            ${user.isSelf ? '<span class="tag tag-self">You</span>' : ''}
            <span class="tag ${isAdmin ? 'tag-admin' : 'tag-user'}">${isAdmin ? 'Super admin' : 'User'}</span>
          </div>
          <div class="user-sub">${user.phone ? `Phone +${escapeHtml(user.phone)} · ` : ''}Joined ${escapeHtml(formatDate(user.createdAt))} · ${Number(user.activeSessions || 0)} active session${Number(user.activeSessions || 0) === 1 ? '' : 's'}</div>
          <div class="user-folders">${userFoldersHtml(user)}</div>
        </div>
        <div class="user-storage">
          <strong>${escapeHtml(formatBytes(storage.usedBytes || 0))}</strong>
          <span>${Number(storage.fileCount || 0)} file${Number(storage.fileCount || 0) === 1 ? '' : 's'} · ${Number(storage.folderCount || 0)} folder${Number(storage.folderCount || 0) === 1 ? '' : 's'}</span>
        </div>
        <div class="user-actions">
          <button class="btn btn-secondary btn-sm user-login-btn" type="button" data-user-action="login" data-user-id="${escapeHtml(user.id)}" title="${escapeHtml(loginTitle)}" aria-label="${escapeHtml(loginTitle)}" ${user.isSelf ? 'disabled' : ''}>${icon('login')}<span>Login as</span></button>
          <button class="icon-btn" type="button" data-user-action="password" data-user-id="${escapeHtml(user.id)}" title="${escapeHtml(passwordTitle)}" aria-label="${escapeHtml(passwordTitle)}">${icon('key')}</button>
          <button class="icon-btn" type="button" data-user-action="role" data-user-id="${escapeHtml(user.id)}" title="${escapeHtml(roleTitle)}" aria-label="${escapeHtml(roleTitle)}" ${lockRole ? 'disabled' : ''}>${icon('shield')}</button>
          <button class="icon-btn danger" type="button" data-user-action="delete" data-user-id="${escapeHtml(user.id)}" title="${escapeHtml(deleteTitle)}" aria-label="${escapeHtml(deleteTitle)}" ${lockDelete ? 'disabled' : ''}>${icon('trash')}</button>
        </div>
      </div>`;
    }).join('');

    els.usersPage.innerHTML = `
      <div class="dash-head">
        <div>
          <h1>Users &amp; storage</h1>
          <p class="muted">Every account has its own private drive and its own folder on the server.</p>
        </div>
        <div class="dash-actions">
          <button class="icon-btn" type="button" data-users-action="refresh" title="Refresh users" aria-label="Refresh users">${icon('refresh')}</button>
          <button class="btn btn-primary btn-sm" type="button" data-users-action="add">${icon('user-plus')} Add user</button>
        </div>
      </div>

      <div class="dash-stats">
        <article class="stat-card">
          <span class="stat-icon tone-blue">${icon('users')}</span>
          <div class="stat-body">
            <span class="stat-label">Accounts</span>
            <strong class="stat-value">${userCount}</strong>
            <span class="stat-sub">${adminCount} super admin${adminCount === 1 ? '' : 's'}</span>
          </div>
        </article>
        <article class="stat-card">
          <span class="stat-icon tone-green">${icon('hard-drive')}</span>
          <div class="stat-body">
            <span class="stat-label">Storage used</span>
            <strong class="stat-value">${escapeHtml(formatBytes(usedBytes))}</strong>
            <span class="stat-sub">across ${fileCount} file${fileCount === 1 ? '' : 's'}</span>
          </div>
        </article>
        <article class="stat-card">
          <span class="stat-icon tone-amber">${icon('folder')}</span>
          <div class="stat-body">
            <span class="stat-label">Folders</span>
            <strong class="stat-value">${folderCount}</strong>
            <span class="stat-sub">separate per-user drives</span>
          </div>
        </article>
        <article class="stat-card">
          <span class="stat-icon tone-violet">${icon('activity')}</span>
          <div class="stat-body">
            <span class="stat-label">Active sessions</span>
            <strong class="stat-value">${activeSessions}</strong>
            <span class="stat-sub">signed in right now</span>
          </div>
        </article>
      </div>

      ${smsSettingsHtml()}

      <section class="dash-card users-card">
        <header class="dash-card-head">
          <h2>Accounts &amp; private drives</h2>
          <span class="muted">${userCount} account${userCount === 1 ? '' : 's'} · blobs live in <code>users/&lt;id&gt;</code></span>
        </header>
        <div class="user-list">${rows}</div>
      </section>`;
  }

  function findAdminUser(id) {
    return (state.usersData?.users || []).find((user) => String(user.id) === String(id)) || null;
  }

  function openCreateUserModal() {
    const card = showModal(`
      <form novalidate>
        ${modalHead('Add user')}
        <div class="modal-body">
          <p>Create a separate account. The user gets their own private drive and a dedicated folder on the server.</p>
          <label class="field">
            <span>Username</span>
            <input id="newUsername" class="modal-input" type="text" maxlength="64" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="e.g. alice" required>
          </label>
          <label class="field">
            <span>Password</span>
            <div class="password-wrap">
              <input id="newPassword" class="modal-input" type="text" maxlength="200" autocomplete="new-password" spellcheck="false" placeholder="At least 8 characters" required>
              <button type="button" id="newPasswordGen" class="icon-btn" title="Generate strong password" aria-label="Generate strong password">${icon('refresh')}</button>
            </div>
          </label>
          <label class="field">
            <span>Role</span>
            <select id="newRole" class="modal-input">
              <option value="user">User — private drive only</option>
              <option value="super_admin">Super admin — can manage users</option>
            </select>
          </label>
          <p class="modal-note">Share the username and password with the user securely. Passwords can be reset later from this page.</p>
          <p id="modalError" class="form-error modal-error hidden" role="alert"></p>
        </div>
        <div class="modal-foot">
          <button class="btn btn-ghost" type="button" data-close-modal>Cancel</button>
          <button class="btn btn-primary" type="submit" id="modalSubmit">${icon('user-plus')} Create user</button>
        </div>
      </form>`, { label: 'Add user' });
    const form = $('form', card);
    const usernameInput = $('#newUsername', card);
    const passwordInput = $('#newPassword', card);
    const roleSelect = $('#newRole', card);
    const submit = $('#modalSubmit', card);
    wirePasswordGenerator(card, passwordInput, $('#newPasswordGen', card));
    window.setTimeout(() => usernameInput.focus(), 30);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const username = usernameInput.value.trim();
      const password = passwordInput.value;
      const role = roleSelect.value;
      if (!username) {
        setModalError('Enter a username.');
        usernameInput.focus();
        return;
      }
      if (password.length < 8) {
        setModalError('Password must be at least 8 characters.');
        passwordInput.focus();
        passwordInput.select();
        return;
      }
      setModalError('');
      submit.disabled = true;
      try {
        const data = await api(`${API}/admin/users`, { method: 'POST', body: { username, password, role } });
        closeModal();
        toast(`Account “${data.user.username}” created with its own private drive.`, 'success');
        loadUsers();
      } catch (err) {
        setModalError(err.message || 'Could not create the user.');
        submit.disabled = false;
      }
    });
  }

  function openResetPasswordModal(user) {
    const card = showModal(`
      <form novalidate>
        ${modalHead(`Reset password · ${user.username}`)}
        <div class="modal-body">
          <p>Set a new password for <strong>${escapeHtml(user.username)}</strong>. Every active session for this account will be signed out.</p>
          <label class="field">
            <span>New password</span>
            <div class="password-wrap">
              <input id="resetPassword" class="modal-input" type="text" maxlength="200" autocomplete="new-password" spellcheck="false" value="${escapeHtml(generatePassword(16))}" required>
              <button type="button" id="resetPasswordGen" class="icon-btn" title="Generate strong password" aria-label="Generate strong password">${icon('refresh')}</button>
            </div>
          </label>
          <p class="modal-note">${user.isSelf
            ? 'This is your own account: after the change you will be signed out and must sign in with the new password.'
            : 'Copy the password now and share it with the user securely.'}</p>
          <p id="modalError" class="form-error modal-error hidden" role="alert"></p>
        </div>
        <div class="modal-foot">
          <button class="btn btn-ghost" type="button" data-close-modal>Cancel</button>
          <button class="btn btn-primary" type="submit" id="modalSubmit">${icon('key')} Reset password</button>
        </div>
      </form>`, { label: `Reset password for ${user.username}` });
    const form = $('form', card);
    const input = $('#resetPassword', card);
    const submit = $('#modalSubmit', card);
    wirePasswordGenerator(card, input, $('#resetPasswordGen', card));
    window.setTimeout(() => { input.focus(); input.select(); }, 30);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const password = input.value;
      if (password.length < 8) {
        setModalError('Password must be at least 8 characters.');
        input.focus();
        input.select();
        return;
      }
      setModalError('');
      submit.disabled = true;
      try {
        const data = await api(`${API}/admin/users/${encodeURIComponent(user.id)}/password`, {
          method: 'PUT',
          body: { password },
        });
        closeModal();
        const revoked = Number(data.revokedSessions || 0);
        toast(`Password updated for “${user.username}”. ${revoked} session${revoked === 1 ? '' : 's'} signed out.`, 'success');
        if (user.isSelf) {
          state.token = null;
          state.user = null;
          clearSession();
          showLogin('Your password was changed. Sign in with your new password.');
          return;
        }
        loadUsers();
      } catch (err) {
        setModalError(err.message || 'Could not reset the password.');
        submit.disabled = false;
      }
    });
  }

  function openRoleModal(user) {
    const nextRole = user.role === 'super_admin' ? 'user' : 'super_admin';
    const promoting = nextRole === 'super_admin';
    const card = showModal(`
      ${modalHead(promoting ? 'Make super admin' : 'Remove super admin')}
      <div class="modal-body">
        <p>${promoting
          ? `Make <strong>“${escapeHtml(user.username)}”</strong> a super admin? They will be able to add, remove and reset passwords for all accounts.`
          : `Remove the super admin role from <strong>“${escapeHtml(user.username)}”</strong>? They will keep their own drive but can no longer manage other accounts.`}</p>
        <p class="modal-note">Role changes take effect immediately, even for sessions that are already signed in.</p>
        <p id="modalError" class="form-error modal-error hidden" role="alert"></p>
      </div>
      <div class="modal-foot">
        <button class="btn btn-ghost" type="button" data-close-modal>Cancel</button>
        <button class="btn btn-primary" type="button" id="modalSubmit">${icon('shield')} ${promoting ? 'Make super admin' : 'Remove role'}</button>
      </div>`, { label: promoting ? 'Make super admin' : 'Remove super admin' });
    const button = $('#modalSubmit', card);
    window.setTimeout(() => button.focus(), 30);
    button.addEventListener('click', async () => {
      setModalError('');
      button.disabled = true;
      try {
        await api(`${API}/admin/users/${encodeURIComponent(user.id)}`, {
          method: 'PATCH',
          body: { role: nextRole },
        });
        closeModal();
        toast(promoting
          ? `“${user.username}” is now a super admin.`
          : `“${user.username}” is now a regular user.`, 'success');
        loadUsers();
      } catch (err) {
        setModalError(err.message || 'Could not change the role.');
        button.disabled = false;
      }
    });
  }

  function openDeleteUserModal(user) {
    const storage = user.storage || {};
    const card = showModal(`
      ${modalHead('Delete user')}
      <div class="modal-body">
        <p>Delete the account <strong>“${escapeHtml(user.username)}”</strong> and <strong>everything in their drive</strong>?</p>
        <p class="modal-note">This permanently removes ${Number(storage.fileCount || 0)} file${Number(storage.fileCount || 0) === 1 ? '' : 's'}, ${Number(storage.folderCount || 0)} folder${Number(storage.folderCount || 0) === 1 ? '' : 's'} and their server storage folder. It cannot be undone.</p>
        <p id="modalError" class="form-error modal-error hidden" role="alert"></p>
      </div>
      <div class="modal-foot">
        <button class="btn btn-ghost" type="button" data-close-modal>Cancel</button>
        <button class="btn btn-danger" type="button" id="modalSubmit">${icon('trash')} Delete user</button>
      </div>`, { label: 'Delete user' });
    const button = $('#modalSubmit', card);
    window.setTimeout(() => button.focus(), 30);
    button.addEventListener('click', async () => {
      setModalError('');
      button.disabled = true;
      try {
        await api(`${API}/admin/users/${encodeURIComponent(user.id)}`, { method: 'DELETE' });
        closeModal();
        toast(`Deleted user “${user.username}” and their drive.`, 'success');
        loadUsers();
      } catch (err) {
        setModalError(err.message || 'Could not delete the user.');
        button.disabled = false;
      }
    });
  }

  function openImpersonateModal(user) {
    if (user.isSelf) return;
    const targetIsAdmin = user.role === 'super_admin';
    const card = showModal(`
      ${modalHead(`Login as ${user.username}`)}
      <div class="modal-body">
        <p>Sign in to <strong>“${escapeHtml(user.username)}”</strong>’s private drive without their password?</p>
        <p class="modal-note">This creates a temporary session for that account, so you will see exactly what they see. Your super admin session stays active in this tab and a <strong>Return to admin</strong> banner lets you switch back at any time.${targetIsAdmin ? ' This account is also a super admin.' : ''}</p>
        <p id="modalError" class="form-error modal-error hidden" role="alert"></p>
      </div>
      <div class="modal-foot">
        <button class="btn btn-ghost" type="button" data-close-modal>Cancel</button>
        <button class="btn btn-primary" type="button" id="modalSubmit">${icon('login')} Login as ${escapeHtml(user.username)}</button>
      </div>`, { label: `Login as ${user.username}` });
    const button = $('#modalSubmit', card);
    window.setTimeout(() => button.focus(), 30);
    button.addEventListener('click', async () => {
      setModalError('');
      button.disabled = true;
      try {
        const data = await api(`${API}/admin/users/${encodeURIComponent(user.id)}/impersonate`, { method: 'POST' });
        state.impersonation = { adminToken: state.token, adminUser: state.user };
        writeImpersonation(state.impersonation);
        state.token = data.token;
        state.user = data.user;
        writeSession();
        closeModal();
        resetStateForNewSession();
        enterApp();
        toast(`Signed in as ${data.user.username}. Use “Return to admin” to go back.`, 'success');
      } catch (err) {
        setModalError(err.message || 'Could not sign in as this user.');
        button.disabled = false;
      }
    });
  }

  function handleUsersClick(event) {
    const actionBtn = event.target.closest('[data-users-action]');
    if (actionBtn) {
      const action = actionBtn.dataset.usersAction;
      if (action === 'refresh') {
        loadUsers();
        loadSmsSettings();
      }
      if (action === 'sms-refresh') loadSmsSettings();
      if (action === 'sms-remove-token') removeSmsToken();
      if (action === 'add') openCreateUserModal();
      return;
    }
    const userBtn = event.target.closest('[data-user-action]');
    if (userBtn) {
      const user = findAdminUser(userBtn.dataset.userId);
      if (!user) return;
      const action = userBtn.dataset.userAction;
      if (action === 'login') openImpersonateModal(user);
      if (action === 'password') openResetPasswordModal(user);
      if (action === 'role') openRoleModal(user);
      if (action === 'delete') openDeleteUserModal(user);
    }
  }

  // ---------------------------------------------------------------------------
  // Navigation, search, sort, filters
  // ---------------------------------------------------------------------------
  function updateTopbarLabel() {
    const label = $('.topbar-page-label', els.appView);
    if (!label) return;
    const use = $('use', label);
    const text = $('span', label);
    if (use) use.setAttribute('href', state.page === 'users' ? '#i-users' : '#i-dashboard');
    if (text) text.textContent = state.page === 'users' ? 'Users' : 'Dashboard';
  }

  function showPage(page) {
    let next = 'files';
    if (page === 'dashboard') next = 'dashboard';
    else if (page === 'users' && isSuperAdmin()) next = 'users';
    state.page = next;
    els.filesPage.classList.toggle('hidden', next !== 'files');
    els.dashboardPage.classList.toggle('hidden', next !== 'dashboard');
    els.usersPage.classList.toggle('hidden', next !== 'users');
    els.appView.classList.toggle('page-dashboard', next === 'dashboard');
    els.appView.classList.toggle('page-users', next === 'users');
    updateTopbarLabel();
    renderSidebar();
  }

  function goToRootFiles() {
    closeSidebar();
    state.type = 'all';
    state.search = '';
    state.folderId = 'root';
    state.folder = { id: 'root', name: 'My Drive', type: 'folder' };
    state.breadcrumb = [{ id: 'root', name: 'My Drive' }];
    els.searchInput.value = '';
    els.clearSearch.classList.add('hidden');
    showPage('files');
    loadFiles();
  }

  function navigateFolder(folderId) {
    closeSidebar();
    showPage('files');
    state.search = '';
    els.searchInput.value = '';
    els.clearSearch.classList.add('hidden');
    state.folderId = folderId || 'root';
    loadFiles();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function applySearch(value) {
    const query = String(value || '').trim();
    if (query === state.search && state.page === 'files') return;
    state.search = query;
    els.clearSearch.classList.toggle('hidden', !value);
    showPage('files');
    loadFiles();
  }

  function clearSearch() {
    els.searchInput.value = '';
    els.clearSearch.classList.add('hidden');
    if (state.search) {
      state.search = '';
      showPage('files');
      loadFiles();
    }
  }

  function setType(type) {
    state.type = ['all', 'file', 'folder'].includes(type) ? type : 'all';
    closeSidebar();
    showPage('files');
    loadFiles();
  }

  let searchTimer = null;
  function onSearchInput() {
    els.clearSearch.classList.toggle('hidden', !els.searchInput.value);
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => applySearch(els.searchInput.value), 280);
  }

  function findItem(id) {
    return state.items.find((item) => item.id === id) || null;
  }

  // ---------------------------------------------------------------------------
  // Modal helpers
  // ---------------------------------------------------------------------------
  function closeModal() {
    if (state.previewUrl) {
      URL.revokeObjectURL(state.previewUrl);
      state.previewUrl = null;
    }
    if (state.modalKeyHandler) {
      document.removeEventListener('keydown', state.modalKeyHandler);
      state.modalKeyHandler = null;
    }
    state.picker = null;
    els.modalRoot.innerHTML = '';
  }

  function showModal(innerHtml, { size = '', label = 'Dialog' } = {}) {
    closeModal();
    els.modalRoot.innerHTML = `<div class="modal-backdrop" data-modal-backdrop>
      <div class="modal-card ${size}" role="dialog" aria-modal="true" aria-label="${escapeHtml(label)}">${innerHtml}</div>
    </div>`;
    const backdrop = $('[data-modal-backdrop]', els.modalRoot);
    backdrop.addEventListener('mousedown', (event) => {
      if (event.target === backdrop) closeModal();
    });
    $$('[data-close-modal]', els.modalRoot).forEach((btn) => btn.addEventListener('click', closeModal));
    state.modalKeyHandler = (event) => {
      if (event.key === 'Escape' && els.modalRoot.firstChild) {
        event.preventDefault();
        closeModal();
      }
    };
    document.addEventListener('keydown', state.modalKeyHandler);
    return $('.modal-card', els.modalRoot);
  }

  function modalHead(title) {
    return `<div class="modal-head"><h2>${escapeHtml(title)}</h2><button class="icon-btn" type="button" data-close-modal aria-label="Close dialog">${icon('x')}</button></div>`;
  }

  function setModalError(message) {
    const el = $('#modalError', els.modalRoot);
    if (!el) { if (message) toast(message, 'error'); return; }
    el.textContent = message || '';
    el.classList.toggle('hidden', !message);
  }

  function openNameModal({ title, intro = '', initial = '', placeholder = '', confirmLabel = 'Save', note = '', onSubmit }) {
    const card = showModal(`
      <form novalidate>
        ${modalHead(title)}
        <div class="modal-body">
          ${intro ? `<p>${escapeHtml(intro)}</p>` : ''}
          <label class="field">
            <span>Name</span>
            <input id="nameInput" class="modal-input" type="text" maxlength="200" autocomplete="off" spellcheck="false" placeholder="${escapeHtml(placeholder)}" value="${escapeHtml(initial)}" required>
          </label>
          ${note ? `<p class="modal-note">${escapeHtml(note)}</p>` : ''}
          <p id="modalError" class="form-error modal-error hidden" role="alert"></p>
        </div>
        <div class="modal-foot">
          <button class="btn btn-ghost" type="button" data-close-modal>Cancel</button>
          <button class="btn btn-primary" type="submit" id="modalSubmit">${escapeHtml(confirmLabel)}</button>
        </div>
      </form>`, { label: title });
    const form = $('form', card);
    const input = $('#nameInput', card);
    const submit = $('#modalSubmit', card);
    window.setTimeout(() => { input.focus(); input.select(); }, 30);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const value = input.value.trim();
      if (!value) {
        setModalError('Please enter a name.');
        input.focus();
        return;
      }
      setModalError('');
      submit.disabled = true;
      try {
        const close = await onSubmit(value);
        if (close !== false) closeModal();
      } catch (err) {
        setModalError(err.message || 'Something went wrong.');
        input.focus();
        input.select();
      } finally {
        if (document.body.contains(submit)) submit.disabled = false;
      }
    });
  }

  function openProfileModal() {
    const user = state.user || {};
    const card = showModal(`
      <form novalidate>
        ${modalHead('Edit profile')}
        <div class="modal-body">
          <p>Update your username and add a phone number to sign in with SMS codes.</p>
          <label class="field">
            <span>Username</span>
            <input id="profileUsername" class="modal-input" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="64" value="${escapeHtml(user.username || '')}" required>
          </label>
          <label class="field">
            <span>Phone number</span>
            <input id="profilePhone" class="modal-input" type="tel" inputmode="tel" autocomplete="tel" placeholder="+94 70 326 8696" value="${escapeHtml(user.phone ? `+${user.phone}` : '')}">
          </label>
          <p class="modal-note">A phone number lets you sign in with a 6-digit SMS code on the web and the Android app. Leave it empty to remove the number.</p>
          <p id="modalError" class="form-error modal-error hidden" role="alert"></p>
        </div>
        <div class="modal-foot">
          <button class="btn btn-ghost" type="button" data-close-modal>Cancel</button>
          <button class="btn btn-primary" type="submit" id="profileSubmit">Save changes</button>
        </div>
      </form>`, { label: 'Edit profile' });
    const form = $('form', card);
    const usernameInput = $('#profileUsername', card);
    const phoneInput = $('#profilePhone', card);
    const submit = $('#profileSubmit', card);
    window.setTimeout(() => { usernameInput.focus(); usernameInput.select(); }, 30);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const username = usernameInput.value.trim();
      const phone = phoneInput.value.trim();
      if (!username) {
        setModalError('Enter a username.');
        usernameInput.focus();
        return;
      }
      setModalError('');
      submit.disabled = true;
      submit.textContent = 'Saving…';
      try {
        const data = await api(`${API}/auth/me`, {
          method: 'PATCH',
          body: { username, phone: phone || null },
        });
        state.user = { ...(state.user || {}), ...data.user };
        writeSession();
        renderUserIdentity();
        closeModal();
        toast('Profile updated.', 'success');
      } catch (err) {
        setModalError(err.message || 'Could not update your profile.');
        if (err.code === 'phone_taken' || err.code === 'invalid_phone') {
          phoneInput.focus();
          phoneInput.select();
        } else if (err.code === 'username_taken' || err.code === 'invalid_username') {
          usernameInput.focus();
          usernameInput.select();
        }
      } finally {
        if (document.body.contains(submit)) {
          submit.disabled = false;
          submit.textContent = 'Save changes';
        }
      }
    });
  }

  function openNewFolderModal() {
    const isSearch = Boolean(state.search);
    const targetName = isSearch ? state.folder?.name || 'My Drive' : state.folder?.name || 'My Drive';
    openNameModal({
      title: 'New folder',
      intro: `Create a folder inside “${targetName}”.`,
      placeholder: 'Folder name',
      confirmLabel: 'Create folder',
      note: isSearch ? 'You are viewing search results; the folder will be created in the folder you were browsing.' : '',
      onSubmit: async (name) => {
        await api(`${API}/folders`, { method: 'POST', body: { name, parentId: state.folderId } });
        toast(`Folder “${name}” created.`, 'success');
        loadFiles({ silent: true });
        return true;
      },
    });
  }

  function openRenameModal(item) {
    openNameModal({
      title: item.type === 'folder' ? 'Rename folder' : 'Rename file',
      intro: 'Choose a new name. Names must be unique inside a folder.',
      initial: item.name,
      confirmLabel: 'Rename',
      onSubmit: async (name) => {
        if (name === item.name) return true;
        const updated = await api(`${API}/files/${encodeURIComponent(item.id)}`, { method: 'PATCH', body: { name } });
        toast(`Renamed to “${updated.name}”.`, 'success');
        loadFiles({ silent: true });
        return true;
      },
    });
  }

  function openDeleteModal(item) {
    const isFolder = item.type === 'folder';
    const card = showModal(`
      ${modalHead(isFolder ? 'Delete folder' : 'Delete file')}
      <div class="modal-body">
        <p>${isFolder
          ? `Delete the folder <strong>“${escapeHtml(item.name)}”</strong> and <strong>everything inside it</strong>?`
          : `Delete <strong>“${escapeHtml(item.name)}”</strong>?`}</p>
        <p class="modal-note">This permanently removes the item from your SelfCloud server and cannot be undone.</p>
        <p id="modalError" class="form-error modal-error hidden" role="alert"></p>
      </div>
      <div class="modal-foot">
        <button class="btn btn-ghost" type="button" data-close-modal>Cancel</button>
        <button class="btn btn-danger" type="button" id="modalSubmit">${icon('trash')} Delete${isFolder ? ' folder' : ''}</button>
      </div>`, { label: 'Delete item' });
    const button = $('#modalSubmit', card);
    window.setTimeout(() => button.focus(), 30);
    button.addEventListener('click', async () => {
      setModalError('');
      button.disabled = true;
      try {
        const url = `${API}/files/${encodeURIComponent(item.id)}${isFolder ? '?recursive=true' : ''}`;
        await api(url, { method: 'DELETE' });
        closeModal();
        toast(`Deleted “${item.name}”.`, 'success');
        loadFiles({ silent: true });
      } catch (err) {
        setModalError(err.message || 'Could not delete the item.');
        button.disabled = false;
      }
    });
  }

  // ---------------------------------------------------------------------------
  // Public share links (files only)
  // ---------------------------------------------------------------------------
  function copyTextToClipboard(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      return navigator.clipboard.writeText(text).catch(() => legacyCopyText(text));
    }
    return legacyCopyText(text);
  }

  function legacyCopyText(text) {
    return new Promise((resolve, reject) => {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.top = '-1000px';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      try {
        const ok = document.execCommand('copy');
        area.remove();
        if (ok) resolve(); else reject(new Error('copy failed'));
      } catch (err) {
        area.remove();
        reject(err);
      }
    });
  }

  function markItemPublic(item, isPublic) {
    item.isPublic = isPublic;
    const current = findItem(item.id);
    if (current) current.isPublic = isPublic;
    if (!state.loading && !state.error) renderFiles();
  }

  function renderShareIntroModal(item) {
    const card = showModal(`
      ${modalHead('Share file')}
      <div class="modal-body">
        <p>Make <strong>“${escapeHtml(item.name)}”</strong> public to get a link you can send to anyone?</p>
        <p class="modal-note">Anyone with the link can view and download this file without signing in. You can stop sharing at any time and the link stops working immediately.</p>
        <p id="modalError" class="form-error modal-error hidden" role="alert"></p>
      </div>
      <div class="modal-foot">
        <button class="btn btn-ghost" type="button" data-close-modal>Cancel</button>
        <button class="btn btn-primary" type="button" id="shareEnableBtn">${icon('share')} Make public &amp; get link</button>
      </div>`, { label: `Share ${item.name}` });
    const button = $('#shareEnableBtn', card);
    window.setTimeout(() => button.focus(), 30);
    button.addEventListener('click', async () => {
      setModalError('');
      button.disabled = true;
      try {
        const data = await api(`${API}/files/${encodeURIComponent(item.id)}/share`, { method: 'POST' });
        if (!card.isConnected) return;
        markItemPublic(item, true);
        renderSharedLinkModal(item, data);
        toast(`“${item.name}” is now public.`, 'success');
      } catch (err) {
        if (err.code === 'unauthorized') return;
        setModalError(err.message || 'Could not make this file public.');
        button.disabled = false;
      }
    });
  }

  function renderSharedLinkModal(item, data) {
    const url = data.shareUrl || '';
    const sharedMeta = data.sharedAt ? `Shared ${formatDate(data.sharedAt)}` : 'Public link active';
    const card = showModal(`
      ${modalHead('Share file')}
      <div class="modal-body">
        <p><strong>“${escapeHtml(item.name)}”</strong> is public. Anyone with this link can view and download it.</p>
        <label class="field">
          <span>Public link</span>
          <span class="share-link-row">
            <input id="shareLinkInput" class="modal-input" type="url" readonly value="${escapeHtml(url)}" aria-label="Public link">
            <button class="btn btn-primary" type="button" id="shareCopyBtn">${icon('copy')} Copy link</button>
          </span>
        </label>
        <p class="modal-note">${escapeHtml(sharedMeta)}. Stop sharing to turn the link off for everyone.</p>
        <p id="modalError" class="form-error modal-error hidden" role="alert"></p>
      </div>
      <div class="modal-foot">
        <button class="btn btn-ghost" type="button" id="shareStopBtn">${icon('x')} Stop sharing</button>
        <a class="btn btn-secondary" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${icon('external')} Open link</a>
        <button class="btn btn-secondary" type="button" data-close-modal>Done</button>
      </div>`, { label: `Share ${item.name}` });
    const input = $('#shareLinkInput', card);
    const copyBtn = $('#shareCopyBtn', card);
    const stopBtn = $('#shareStopBtn', card);
    window.setTimeout(() => { input.focus(); input.select(); }, 30);

    const flashCopied = () => {
      copyBtn.innerHTML = `${icon('check')} Copied`;
      window.setTimeout(() => {
        if (copyBtn.isConnected) copyBtn.innerHTML = `${icon('copy')} Copy link`;
      }, 1800);
    };

    copyBtn.addEventListener('click', async () => {
      setModalError('');
      input.focus();
      input.select();
      try {
        await copyTextToClipboard(url);
        flashCopied();
        toast('Public link copied.', 'success');
      } catch {
        setModalError('Could not copy automatically. The link is selected — press Ctrl+C to copy it.');
      }
    });

    stopBtn.addEventListener('click', async () => {
      setModalError('');
      stopBtn.disabled = true;
      copyBtn.disabled = true;
      try {
        await api(`${API}/files/${encodeURIComponent(item.id)}/share`, { method: 'DELETE' });
        if (card.isConnected) closeModal();
        markItemPublic(item, false);
        toast(`Stopped sharing “${item.name}”. The link no longer works.`, 'success');
      } catch (err) {
        if (err.code === 'unauthorized') return;
        setModalError(err.message || 'Could not stop sharing.');
        stopBtn.disabled = false;
        copyBtn.disabled = false;
      }
    });
  }

  async function openShareModal(item) {
    if (!item || item.type !== 'file') return;
    const card = showModal(`
      ${modalHead('Share file')}
      <div class="modal-body">
        <p>Checking the public link for <strong>“${escapeHtml(item.name)}”</strong>…</p>
        <p id="modalError" class="form-error modal-error hidden" role="alert"></p>
      </div>
      <div class="modal-foot">
        <button class="btn btn-ghost" type="button" data-close-modal>Close</button>
      </div>`, { label: `Share ${item.name}` });
    try {
      const data = await api(`${API}/files/${encodeURIComponent(item.id)}/share`);
      if (!card.isConnected) return;
      markItemPublic(item, Boolean(data.shared));
      if (data.shared) renderSharedLinkModal(item, data);
      else renderShareIntroModal(item);
    } catch (err) {
      if (err.code === 'unauthorized' || !card.isConnected) return;
      if (err.status === 404 || err.code === 'not_a_file') {
        closeModal();
        toast(err.message || 'This file cannot be shared.', 'error');
        loadFiles({ silent: true });
        return;
      }
      setModalError(err.message || 'Could not load the sharing status.');
    }
  }

  // ---------------------------------------------------------------------------
  // Move picker
  // ---------------------------------------------------------------------------
  function openMoveModal(item) {
    const card = showModal(`
      ${modalHead('Move item')}
      <div class="modal-body">
        <p>Choose a destination folder for <strong>“${escapeHtml(item.name)}”</strong>.</p>
        <div id="pickerCrumbs" class="picker-crumbs"></div>
        <div id="pickerList" class="picker-list"></div>
        <p id="pickerPath" class="picker-path"></p>
        <p id="modalError" class="form-error modal-error hidden" role="alert"></p>
      </div>
      <div class="modal-foot">
        <button class="btn btn-ghost" type="button" data-close-modal>Cancel</button>
        <button class="btn btn-primary" type="button" id="moveHereBtn">${icon('move')} Move here</button>
      </div>`, { label: 'Move item' });
    state.picker = {
      item,
      folderId: 'root',
      breadcrumb: [{ id: 'root', name: 'My Drive' }],
      folders: [],
      loading: true,
      error: null,
    };
    $('#pickerCrumbs', card).addEventListener('click', (event) => {
      const btn = event.target.closest('[data-picker-id]');
      if (btn && state.picker) pickerLoad(btn.dataset.pickerId);
    });
    $('#pickerList', card).addEventListener('click', (event) => {
      const btn = event.target.closest('[data-picker-enter]');
      if (btn && state.picker) pickerLoad(btn.dataset.pickerEnter);
    });
    $('#moveHereBtn', card).addEventListener('click', async () => {
      const picker = state.picker;
      if (!picker || picker.loading || picker.error) return;
      const button = $('#moveHereBtn', card);
      setModalError('');
      button.disabled = true;
      try {
        await api(`${API}/files/${encodeURIComponent(item.id)}/move`, {
          method: 'POST',
          body: { parentId: picker.folderId },
        });
        closeModal();
        toast(`Moved “${item.name}”.`, 'success');
        loadFiles({ silent: true });
      } catch (err) {
        setModalError(err.message || 'Could not move the item.');
        button.disabled = false;
      }
    });
    pickerLoad('root');
  }

  async function pickerLoad(folderId) {
    const picker = state.picker;
    if (!picker) return;
    picker.loading = true;
    picker.error = null;
    renderPicker();
    try {
      const params = new URLSearchParams({ folderId, type: 'folder', sort: 'name', order: 'asc', limit: '500' });
      const data = await api(`${API}/files?${params.toString()}`);
      if (state.picker !== picker) return;
      picker.folderId = data.folder?.id || 'root';
      picker.breadcrumb = data.breadcrumb || [{ id: 'root', name: 'My Drive' }];
      // A folder cannot be moved inside itself, so hide it from the destination list.
      picker.folders = (data.items || []).filter((folder) => !(picker.item.type === 'folder' && folder.id === picker.item.id));
      picker.loading = false;
    } catch (err) {
      if (state.picker !== picker) return;
      picker.loading = false;
      picker.error = err.message || 'Could not load folders.';
      picker.folders = [];
    }
    renderPicker();
  }

  function renderPicker() {
    const picker = state.picker;
    if (!picker) return;
    const crumbsEl = $('#pickerCrumbs', els.modalRoot);
    const listEl = $('#pickerList', els.modalRoot);
    const pathEl = $('#pickerPath', els.modalRoot);
    const moveBtn = $('#moveHereBtn', els.modalRoot);
    if (!crumbsEl || !listEl) return;

    crumbsEl.innerHTML = picker.breadcrumb.map((crumb, index) => {
      const isLast = index === picker.breadcrumb.length - 1;
      return `${index > 0 ? icon('chevron-right', 'crumb-sep') : ''}<button class="crumb ${isLast ? 'current' : ''}" type="button" data-picker-id="${escapeHtml(crumb.id)}">${index === 0 ? icon('home') : ''}<span>${escapeHtml(crumb.name)}</span></button>`;
    }).join('');

    if (picker.loading) {
      listEl.innerHTML = `<div class="picker-empty"><span class="spinner"></span><span>Loading folders…</span></div>`;
    } else if (picker.error) {
      listEl.innerHTML = `<div class="picker-empty">${icon('alert')}<span>${escapeHtml(picker.error)}</span></div>`;
    } else if (!picker.folders.length) {
      listEl.innerHTML = `<div class="picker-empty">${icon('folder')}<span>No subfolders here. You can move the item into this folder.</span></div>`;
    } else {
      listEl.innerHTML = picker.folders.map((folder) => `
        <button class="picker-row" type="button" data-picker-enter="${escapeHtml(folder.id)}" title="Open ${escapeHtml(folder.name)}">
          <span class="file-icon type-folder">${icon('folder')}</span>
          <span>${escapeHtml(folder.name)}</span>
          ${icon('chevron-right', 'icon-chevron')}
        </button>`).join('');
    }
    const pathNames = picker.breadcrumb.map((crumb) => crumb.name).join(' / ');
    pathEl.textContent = `Destination: ${pathNames}`;
    const currentParent = picker.item.parentId || 'root';
    const atCurrentParent = picker.folderId === currentParent;
    moveBtn.disabled = picker.loading || Boolean(picker.error) || atCurrentParent;
    moveBtn.title = atCurrentParent ? 'The item is already in this folder' : '';
  }

  // ---------------------------------------------------------------------------
  // Preview + download
  // ---------------------------------------------------------------------------
  async function downloadItem(item) {
    if (!item || item.type !== 'file') return;
    try {
      const blob = await apiBlob(`${API}/files/${encodeURIComponent(item.id)}/download`);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = item.name;
      link.rel = 'noopener';
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch (err) {
      if (err.code !== 'unauthorized') toast(`Download failed: ${err.message}`, 'error');
    }
  }

  function previewFallbackHtml(message) {
    return `<div class="preview-fallback">${icon('file')}<strong>Preview unavailable</strong><span>${escapeHtml(message)}</span></div>`;
  }

  async function openPreview(item) {
    const kind = previewKind(item);
    if (!kind) {
      downloadItem(item);
      return;
    }
    const card = showModal(`
      ${modalHead(item.name)}
      <div class="preview-body" id="previewBody">
        <div class="preview-loading"><span class="spinner"></span><span>Loading preview…</span></div>
      </div>
      <div class="preview-foot">
        <span class="preview-meta">${escapeHtml(formatBytes(item.size))} · ${escapeHtml(formatDate(item.modifiedAt))}</span>
        <button class="btn btn-secondary btn-sm" type="button" id="previewDownload">${icon('download')} Download</button>
      </div>`, { size: 'preview', label: `Preview ${item.name}` });
    $('#previewDownload', card).addEventListener('click', () => downloadItem(item));

    try {
      const blob = await apiBlob(`${API}/files/${encodeURIComponent(item.id)}/download?inline=1`);
      const body = $('#previewBody', card);
      if (!body || !body.isConnected) return; // modal was closed while loading
      body.innerHTML = '';
      if (kind === 'text') {
        const pre = document.createElement('pre');
        const text = await blob.text();
        pre.textContent = text.length > 300000 ? `${text.slice(0, 300000)}\n\n… preview truncated …` : text;
        body.appendChild(pre);
        return;
      }
      const url = URL.createObjectURL(blob);
      state.previewUrl = url;
      if (kind === 'image') {
        const img = document.createElement('img');
        img.alt = item.name;
        img.src = url;
        img.addEventListener('error', () => {
          body.innerHTML = previewFallbackHtml('This image could not be decoded by your browser.');
        });
        body.appendChild(img);
      } else if (kind === 'pdf') {
        const frame = document.createElement('iframe');
        frame.src = url;
        frame.title = item.name;
        body.appendChild(frame);
      } else if (kind === 'video') {
        const video = document.createElement('video');
        video.controls = true;
        video.src = url;
        video.playsInline = true;
        body.appendChild(video);
      } else if (kind === 'audio') {
        const audio = document.createElement('audio');
        audio.controls = true;
        audio.src = url;
        body.appendChild(audio);
      }
    } catch (err) {
      const body = $('#previewBody', card);
      if (body && body.isConnected && err.code !== 'unauthorized') {
        body.innerHTML = previewFallbackHtml(err.message || 'Could not load the preview.');
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Uploads (XHR for real upload progress)
  // ---------------------------------------------------------------------------
  function abortAllUploads() {
    for (const upload of state.uploads.values()) {
      if (upload.xhr) {
        try { upload.xhr.abort(); } catch { /* ignore */ }
        upload.xhr = null;
      }
    }
  }

  function newUploadId() {
    return `u_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
  }

  async function uploadFiles(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length || !state.token) return;
    const folderId = state.folderId;
    const batch = files.map((file) => {
      const upload = {
        id: newUploadId(),
        file,
        name: file.name || 'file',
        size: file.size || 0,
        mimeType: file.type || apiMimeFromName(file.name || ''),
        loaded: 0,
        status: 'queued',
        error: null,
        xhr: null,
      };
      state.uploads.set(upload.id, upload);
      return upload;
    });
    els.uploadsPanel.classList.remove('hidden');
    renderUploads();

    let succeeded = 0;
    let failed = 0;
    for (const upload of batch) {
      if (!state.token) break;
      const ok = await uploadOne(upload, folderId);
      if (ok) succeeded += 1; else if (upload.status === 'error') failed += 1;
    }
    if (state.token && succeeded > 0) loadFiles({ silent: true });
    if (succeeded || failed) {
      const parts = [];
      if (succeeded) parts.push(`${succeeded} file${succeeded === 1 ? '' : 's'} uploaded`);
      if (failed) parts.push(`${failed} failed`);
      toast(parts.join(', ') + '.', failed ? 'error' : 'success');
    }
  }

  function uploadOne(upload, folderId) {
    return new Promise((resolve) => {
      const xhr = new XMLHttpRequest();
      upload.xhr = xhr;
      upload.status = 'uploading';
      upload.loaded = 0;
      upload.error = null;
      renderUploads();

      const finishWithError = (message) => {
        upload.xhr = null;
        upload.status = 'error';
        upload.error = message;
        renderUploads();
        resolve(false);
      };

      xhr.open('POST', `${API}/files/upload`);
      xhr.setRequestHeader('Authorization', `Bearer ${state.token}`);
      xhr.upload.addEventListener('progress', (event) => {
        if (event.lengthComputable) {
          upload.loaded = Math.min(event.loaded, upload.size || event.total || event.loaded);
          scheduleUploadRender();
        }
      });
      xhr.addEventListener('load', () => {
        upload.xhr = null;
        if (xhr.status >= 200 && xhr.status < 300) {
          upload.loaded = upload.size;
          upload.status = 'done';
          renderUploads();
          resolve(true);
          return;
        }
        let message = `Upload failed (HTTP ${xhr.status}).`;
        let code = '';
        try {
          const data = JSON.parse(xhr.responseText);
          if (data && data.error) { message = data.error.message || message; code = data.error.code || ''; }
        } catch { /* keep generic message */ }
        if (xhr.status === 401) {
          handleSessionLost();
          resolve(false);
          return;
        }
        finishWithError(code === 'file_too_large' ? message : message);
      });
      xhr.addEventListener('error', () => finishWithError('Network error while uploading.'));
      xhr.addEventListener('abort', () => {
        if (upload.status === 'uploading' || upload.status === 'queued') {
          upload.xhr = null;
          upload.status = 'error';
          upload.error = 'Upload cancelled.';
        }
        resolve(false);
      });

      const form = new FormData();
      form.append('file', upload.file, upload.name);
      form.append('folderId', folderId);
      if (upload.file.lastModified) {
        try { form.append('clientModifiedAt', new Date(upload.file.lastModified).toISOString()); } catch { /* ignore */ }
      }
      xhr.send(form);
    });
  }

  function scheduleUploadRender() {
    if (state.uploadRenderQueued) return;
    state.uploadRenderQueued = true;
    window.requestAnimationFrame(() => {
      state.uploadRenderQueued = false;
      renderUploads();
    });
  }

  function uploadStatusLabel(upload) {
    if (upload.status === 'queued') return 'Waiting';
    if (upload.status === 'uploading') {
      const pct = upload.size > 0 ? Math.min(99, Math.floor((upload.loaded / upload.size) * 100)) : 0;
      return `${pct}%`;
    }
    if (upload.status === 'done') return 'Done';
    return 'Failed';
  }

  function renderUploads() {
    const uploads = Array.from(state.uploads.values());
    const active = uploads.filter((u) => u.status === 'queued' || u.status === 'uploading');
    const done = uploads.filter((u) => u.status === 'done').length;
    const failed = uploads.filter((u) => u.status === 'error').length;

    if (active.length) {
      els.uploadsPill.classList.remove('hidden');
      const current = active.find((u) => u.status === 'uploading') || active[0];
      const pct = active.length === 1 && current.size > 0
        ? ` ${Math.min(99, Math.floor((current.loaded / current.size) * 100))}%`
        : ` (${uploads.length - active.length}/${uploads.length})`;
      els.uploadsPillText.textContent = `Uploading${active.length > 1 ? ` ${uploads.length - active.length + 1}/${uploads.length}` : pct || '…'}`;
    } else {
      els.uploadsPill.classList.add('hidden');
    }

    if (!uploads.length) {
      els.uploadsSummary.textContent = '';
      els.uploadsList.innerHTML = '';
      els.uploadsPanel.classList.add('hidden');
      return;
    }

    const summaryParts = [];
    if (active.length) summaryParts.push(`${active.length} in progress`);
    if (done) summaryParts.push(`${done} done`);
    if (failed) summaryParts.push(`${failed} failed`);
    els.uploadsSummary.textContent = summaryParts.join(' · ');

    els.uploadsList.innerHTML = uploads.map((upload) => {
      const item = { type: 'file', name: upload.name, mimeType: upload.mimeType };
      const percent = upload.size > 0 ? Math.round((upload.loaded / upload.size) * 100) : upload.status === 'done' ? 100 : 0;
      const barWidth = upload.status === 'done' ? 100 : upload.status === 'error' ? 100 : percent;
      const subLeft = upload.status === 'error'
        ? `<span class="error-text">${escapeHtml(upload.error || 'Upload failed')}</span>`
        : `<span>${formatBytes(upload.loaded)} / ${formatBytes(upload.size)}</span>`;
      return `<div class="upload-item ${upload.status}">
        ${iconHtml(item)}
        <div class="upload-info">
          <div class="upload-top"><span class="upload-name" title="${escapeHtml(upload.name)}">${escapeHtml(upload.name)}</span><span class="upload-status">${escapeHtml(uploadStatusLabel(upload))}</span></div>
          <div class="progress-track"><div class="progress-bar" style="width:${Math.max(0, Math.min(100, barWidth))}%"></div></div>
          <div class="upload-sub">${subLeft}<span>${upload.status === 'queued' ? 'Queued' : upload.status === 'done' ? 'Synced' : upload.status === 'uploading' ? 'Uploading' : 'Failed'}</span></div>
        </div>
      </div>`;
    }).join('');
  }

  // ---------------------------------------------------------------------------
  // File actions
  // ---------------------------------------------------------------------------
  function handleFileAreaClick(event) {
    const chipBtn = event.target.closest('[data-chip-clear]');
    if (chipBtn) {
      if (chipBtn.dataset.chipClear === 'search') clearSearch();
      if (chipBtn.dataset.chipClear === 'type') setType('all');
      return;
    }
    const emptyBtn = event.target.closest('[data-empty-action]');
    if (emptyBtn) {
      const action = emptyBtn.dataset.emptyAction;
      if (action === 'upload') els.filePicker.click();
      if (action === 'new-folder') openNewFolderModal();
      if (action === 'clear-search') clearSearch();
      if (action === 'retry') loadFiles();
      return;
    }
    const actionBtn = event.target.closest('[data-action]');
    if (actionBtn) {
      const item = findItem(actionBtn.dataset.id);
      if (!item) return;
      const action = actionBtn.dataset.action;
      if (action === 'download') downloadItem(item);
      if (action === 'share') openShareModal(item);
      if (action === 'rename') openRenameModal(item);
      if (action === 'move') openMoveModal(item);
      if (action === 'delete') openDeleteModal(item);
      return;
    }
    const openBtn = event.target.closest('[data-open]');
    if (openBtn) {
      const item = findItem(openBtn.dataset.open);
      if (!item) return;
      if (item.type === 'folder') navigateFolder(item.id);
      else openPreview(item);
    }
  }

  // ---------------------------------------------------------------------------
  // Sidebar (mobile off-canvas)
  // ---------------------------------------------------------------------------
  function openSidebar() {
    els.sidebar.classList.add('open');
    els.sidebarBackdrop.classList.add('open');
  }
  function closeSidebar() {
    els.sidebar.classList.remove('open');
    els.sidebarBackdrop.classList.remove('open');
  }

  // ---------------------------------------------------------------------------
  // Drag & drop uploads
  // ---------------------------------------------------------------------------
  let dragDepth = 0;
  function hasFiles(event) {
    return event.dataTransfer && Array.from(event.dataTransfer.types || []).includes('Files');
  }
  function hideDragOverlay() {
    dragDepth = 0;
    els.dragOverlay.classList.add('hidden');
    els.dropzone.classList.remove('drag-over');
  }

  // ---------------------------------------------------------------------------
  // Event wiring
  // ---------------------------------------------------------------------------
  function bindEvents() {
    els.loginForm.addEventListener('submit', login);
    els.togglePassword.addEventListener('click', () => {
      const show = els.loginPassword.type === 'password';
      els.loginPassword.type = show ? 'text' : 'password';
      els.togglePassword.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
      els.togglePassword.title = show ? 'Hide password' : 'Show password';
      els.loginPassword.focus();
    });
    [els.loginTabPassword, els.loginTabOtp].forEach((tab) => {
      tab.addEventListener('click', () => setLoginMode(tab.dataset.loginMode));
    });
    els.otpSendBtn.addEventListener('click', () => {
      if (!els.otpSendBtn.disabled) requestOtpCode();
    });
    els.otpPhone.addEventListener('input', () => {
      // Editing the number after a code was requested starts a fresh request.
      if (state.login.sent && els.otpPhone.value.trim() !== state.login.phone) {
        resetOtpState();
        setLoginError('');
      }
    });
    els.otpCode.addEventListener('input', () => {
      els.otpCode.value = els.otpCode.value.replace(/\D/g, '').slice(0, 6);
    });

    els.userChip.addEventListener('click', () => {
      closeSidebar();
      openProfileModal();
    });
    els.menuBtn.addEventListener('click', openSidebar);
    els.sidebarClose.addEventListener('click', closeSidebar);
    els.sidebarBackdrop.addEventListener('click', closeSidebar);
    els.logoutBtn.addEventListener('click', logout);
    els.themeToggle.addEventListener('click', toggleTheme);
    els.authThemeToggle.addEventListener('click', toggleTheme);
    els.returnToAdminBtn.addEventListener('click', returnToAdmin);

    $('[data-nav="dashboard"]', els.sidebar).addEventListener('click', () => {
      closeSidebar();
      showPage('dashboard');
      loadDashboard();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    $('[data-nav="drive"]', els.sidebar).addEventListener('click', () => {
      goToRootFiles();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    els.usersNavBtn.addEventListener('click', () => {
      closeSidebar();
      if (!isSuperAdmin()) return;
      showPage('users');
      loadUsers();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    $$('[data-nav="type"]', els.sidebar).forEach((btn) => {
      btn.addEventListener('click', () => setType(btn.dataset.type));
    });
    els.dashboardPage.addEventListener('click', handleDashboardClick);
    els.usersPage.addEventListener('click', handleUsersClick);
    els.usersPage.addEventListener('submit', (event) => {
      if (event.target && event.target.id === 'smsSettingsForm') {
        event.preventDefault();
        saveSmsSettings(event.target);
      }
    });

    [els.newFolderSide, els.newFolderTop].forEach((btn) => btn.addEventListener('click', () => {
      // From the dashboard or users page there is no "current folder" on screen: create in My Drive.
      if (state.page !== 'files') goToRootFiles();
      openNewFolderModal();
    }));
    els.uploadBtn.addEventListener('click', () => els.filePicker.click());
    els.filePicker.addEventListener('change', () => {
      const files = Array.from(els.filePicker.files || []);
      els.filePicker.value = '';
      uploadFiles(files);
    });
    els.refreshBtn.addEventListener('click', () => {
      if (!state.loading) {
        clearThumbCache();
        loadFiles();
        toast('Refreshed.');
      }
    });

    els.searchInput.addEventListener('input', onSearchInput);
    els.searchInput.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        clearSearch();
      }
      if (event.key === 'Enter') {
        event.preventDefault();
        window.clearTimeout(searchTimer);
        applySearch(els.searchInput.value);
      }
    });
    els.clearSearch.addEventListener('click', () => {
      clearSearch();
      els.searchInput.focus();
    });

    els.sortSelect.addEventListener('change', () => {
      state.sort = els.sortSelect.value;
      renderSortControls();
      loadFiles();
    });
    els.orderBtn.addEventListener('click', () => {
      state.order = state.order === 'asc' ? 'desc' : 'asc';
      renderSortControls();
      loadFiles();
    });
    els.viewListBtn.addEventListener('click', () => {
      state.view = 'list';
      safeLocalSet(VIEW_KEY, 'list');
      renderViewToggle();
      renderFiles();
    });
    els.viewGridBtn.addEventListener('click', () => {
      state.view = 'grid';
      safeLocalSet(VIEW_KEY, 'grid');
      renderViewToggle();
      renderFiles();
    });

    els.breadcrumbs.addEventListener('click', (event) => {
      const crumb = event.target.closest('[data-crumb-id]');
      if (crumb) navigateFolder(crumb.dataset.crumbId);
    });
    els.fileArea.addEventListener('click', handleFileAreaClick);

    els.uploadsPill.addEventListener('click', () => els.uploadsPanel.classList.toggle('hidden'));
    els.uploadsClose.addEventListener('click', () => els.uploadsPanel.classList.add('hidden'));
    els.uploadsClear.addEventListener('click', () => {
      for (const [id, upload] of state.uploads) {
        if (upload.status === 'done' || upload.status === 'error') state.uploads.delete(id);
      }
      renderUploads();
    });

    // Drag & drop anywhere in the app view.
    window.addEventListener('dragenter', (event) => {
      if (!state.token || !hasFiles(event)) return;
      event.preventDefault();
      dragDepth += 1;
      const hint = $('span', els.dragOverlay);
      if (hint) {
        hint.textContent = state.page === 'dashboard'
          ? 'They will be added to My Drive.'
          : 'They will be added to the folder you are viewing.';
      }
      els.dragOverlay.classList.remove('hidden');
      els.dropzone.classList.add('drag-over');
    });
    window.addEventListener('dragover', (event) => {
      if (!state.token || !hasFiles(event)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
    });
    window.addEventListener('dragleave', (event) => {
      if (!state.token || !hasFiles(event)) return;
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) hideDragOverlay();
    });
    window.addEventListener('drop', (event) => {
      if (!state.token || !hasFiles(event)) return;
      event.preventDefault();
      hideDragOverlay();
      const files = Array.from(event.dataTransfer.files || []);
      if (!files.length) return;
      if (state.page !== 'files') goToRootFiles();
      uploadFiles(files);
    });

    // "/" focuses search when not already typing.
    document.addEventListener('keydown', (event) => {
      if (event.key !== '/' || !state.token || state.page !== 'files' || els.modalRoot.firstChild) return;
      const tag = (event.target && event.target.tagName) || '';
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) return;
      event.preventDefault();
      els.searchInput.focus();
    });

    // Refresh the listing when connectivity returns.
    window.addEventListener('online', () => {
      if (!state.token) return;
      if (state.page === 'dashboard') loadDashboard();
      else if (state.page === 'users') loadUsers();
      else if (!state.loading) loadFiles({ silent: true });
    });
  }

  async function boot() {
    ids.forEach((id) => { els[id] = document.getElementById(id); });
    applyTheme(readTheme());
    bindEvents();
    renderViewToggle();
    renderSortControls();

    state.impersonation = readImpersonation();
    const saved = readSession();
    if (!saved || !saved.token) {
      state.impersonation = null;
      writeImpersonation(null);
      showLogin();
      return;
    }
    state.token = saved.token;
    state.user = saved.user || null;
    try {
      const me = await api(`${API}/auth/me`);
      state.user = me.user;
      writeSession();
      resetStateForNewSession();
      enterApp();
    } catch (err) {
      if (err.status === 401) {
        state.token = null;
        state.user = null;
        state.impersonation = null;
        writeImpersonation(null);
        clearSession();
        showLogin('Your session expired. Please sign in again.');
      } else {
        // Server temporarily unreachable: keep the session and let the file
        // browser show a retry panel once the server is back.
        resetStateForNewSession();
        enterApp();
      }
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
