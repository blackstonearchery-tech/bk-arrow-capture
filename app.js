/* BK Arrow Capture — Standalone Mobile PWA
 * Uses existing Blackstone Kinetics Supabase Auth (owner, moderator, pro_shop only).
 * Uploads directly to private bucket `arrow-training-raw` with automatic offline `.zip` fallback.
 * Pure vanilla JS, no build step required.
 */
(function (root) {
  'use strict';

  const APP_BUILD = 'v2.3 · b10';
  const MAX_LONG_EDGE = 1600;
  const JPEG_QUALITY = 0.90;
  const SCHEMA_VERSION = 2;
  const COUNTER_PREFIX = 'bk_capture_counter_';
  const SHOP_STORAGE_KEY = 'bk_capture_shop_name_v1';
  const CONDITIONS = [
    { id: 'clean', label: 'Clean' },
    { id: 'worn', label: 'Worn' },
    { id: 'missing_point', label: 'No Point' }
  ];

  const STEPS = [
    {
      id: 'sheet',
      stepLabel: '1. Sheet',
      trayLabel: 'Sheet',
      filename: 'sheet.jpg',
      hint: 'Cover customer name/phone with scale card — confirm arrow matches sheet.',
      cutout: { aspectRatio: 0.72, maxWidthFrac: 0.80, maxHeightFrac: 0.76, radius: 14 }
    },
    {
      id: 'rear',
      stepLabel: '2. Rear',
      trayLabel: 'Rear',
      filename: 'rear.jpg',
      hint: 'Include nock, vanes, full wrap (to bare carbon) & right-side-up scale.',
      cutout: { aspectRatio: 2.3, maxWidthFrac: 0.92, maxHeightFrac: 0.50, radius: 14 }
    },
    {
      id: 'shaft_a',
      stepLabel: '3. Shaft A',
      trayLabel: 'Shaft A',
      filename: 'shaft_a.jpg',
      hint: 'Center brand/model flat — angle away from overhead glare.',
      cutout: { aspectRatio: 3.8, maxWidthFrac: 0.92, maxHeightFrac: 0.34, radius: 12 }
    },
    {
      id: 'shaft_b',
      stepLabel: '4. Shaft B',
      trayLabel: 'Shaft B',
      filename: 'shaft_b.jpg',
      hint: 'Rotate so spine # (e.g. 300) is centered face-up — keep off edges.',
      cutout: { aspectRatio: 3.8, maxWidthFrac: 0.92, maxHeightFrac: 0.34, radius: 12 }
    },
    {
      id: 'tip',
      stepLabel: '5. Tip',
      trayLabel: 'Tip',
      filename: 'tip.jpg',
      hint: 'Include shaft seam, collar/outsert, installed point & right-side-up scale.',
      cutout: { aspectRatio: 2.1, maxWidthFrac: 0.86, maxHeightFrac: 0.48, radius: 14 }
    }
  ];

  /* Pure geometry helper: single source of truth for SVG cutout mask AND canvas crop. */
  function getCutoutRect(step, stageWidth, stageHeight) {
    const isLandscape = stageWidth > stageHeight;
    const safeTop = stageHeight < 360
      ? Math.min(42, Math.max(32, stageHeight * 0.13))
      : Math.min(58, Math.max(46, stageHeight * 0.12));
    const safeBottom = stageHeight < 360 ? 8 : 14;
    const availW = Math.max(120, stageWidth);
    const availH = Math.max(48, stageHeight - safeTop - safeBottom);

    const cfg = step.cutout;
    const effectiveMaxHeightFrac = isLandscape
      ? Math.min(0.84, cfg.maxHeightFrac * 1.45)
      : cfg.maxHeightFrac;

    let width = availW * cfg.maxWidthFrac;
    let height = width / cfg.aspectRatio;

    const maxH = availH * effectiveMaxHeightFrac;
    if (height > maxH) {
      height = maxH;
      width = height * cfg.aspectRatio;
    }

    const maxW = availW * cfg.maxWidthFrac;
    if (width > maxW) {
      width = maxW;
      height = width / cfg.aspectRatio;
    }

    const x = (stageWidth - width) / 2;
    const y = safeTop + (availH - height) / 2;

    return {
      x: Math.round(x),
      y: Math.round(y),
      width: Math.max(1, Math.round(width)),
      height: Math.max(1, Math.round(height)),
      radius: cfg.radius
    };
  }

  /* Pure math helper: maps a cutout rectangle on an object-fit: cover video stage
   * to source pixel coordinates and target output dimensions (long edge <= maxLongEdge).
   */
  function computeCoverCrop(cutout, stageWidth, stageHeight, videoWidth, videoHeight, maxLongEdge = MAX_LONG_EDGE) {
    const scale = Math.max(stageWidth / videoWidth, stageHeight / videoHeight);
    const renderedW = videoWidth * scale;
    const renderedH = videoHeight * scale;
    const offsetX = (renderedW - stageWidth) / 2;
    const offsetY = (renderedH - stageHeight) / 2;

    let sx = (cutout.x + offsetX) / scale;
    let sy = (cutout.y + offsetY) / scale;
    let sw = cutout.width / scale;
    let sh = cutout.height / scale;

    // Clamp cleanly to source frame bounds
    sx = Math.max(0, Math.min(videoWidth - 1, sx));
    sy = Math.max(0, Math.min(videoHeight - 1, sy));
    sw = Math.max(1, Math.min(videoWidth - sx, sw));
    sh = Math.max(1, Math.min(videoHeight - sy, sh));

    const longEdge = Math.max(sw, sh);
    const outScale = longEdge > maxLongEdge ? maxLongEdge / longEdge : 1;
    const outW = Math.max(1, Math.round(sw * outScale));
    const outH = Math.max(1, Math.round(sh * outScale));

    return {
      sx: Math.round(sx),
      sy: Math.round(sy),
      sw: Math.round(sw),
      sh: Math.round(sh),
      outW,
      outH
    };
  }

  /* Pure math helper: scales an arbitrary decoded image so long edge <= maxLongEdge. */
  function computeResizeDimensions(srcWidth, srcHeight, maxLongEdge = MAX_LONG_EDGE) {
    const longEdge = Math.max(srcWidth, srcHeight);
    const scale = longEdge > maxLongEdge ? maxLongEdge / longEdge : 1;
    return {
      outW: Math.max(1, Math.round(srcWidth * scale)),
      outH: Math.max(1, Math.round(srcHeight * scale))
    };
  }

  /* Export pure helpers for Node verification tests. */
  const pureApi = { APP_BUILD, STEPS, MAX_LONG_EDGE, JPEG_QUALITY, getCutoutRect, computeCoverCrop, computeResizeDimensions };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = pureApi;
  }
  if (root) {
    root.BKCaptureCore = pureApi;
  }

  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return;
  }

  /* -------------------- DOM References -------------------- */
  const el = {
    loadingScreen: document.getElementById('loading-screen'),
    authScreen: document.getElementById('auth-screen'),
    authForm: document.getElementById('auth-form'),
    authEmail: document.getElementById('auth-email'),
    authPassword: document.getElementById('auth-password'),
    authError: document.getElementById('auth-error'),
    btnSignin: document.getElementById('btn-signin'),
    deniedScreen: document.getElementById('denied-screen'),
    deniedEmail: document.getElementById('denied-email'),
    deniedRole: document.getElementById('denied-role'),
    btnDeniedSignout: document.getElementById('btn-denied-signout'),
    appShell: document.getElementById('app-shell'),
    tabCapture: document.getElementById('tab-capture'),
    tabCaptures: document.getElementById('tab-captures'),
    captureView: document.getElementById('capture-view'),
    capturesView: document.getElementById('captures-view'),
    roleBadge: document.getElementById('role-badge'),
    offlineBadge: document.getElementById('offline-badge'),
    btnSignout: document.getElementById('btn-signout'),
    sampleId: document.getElementById('sample-id'),
    progressPill: document.getElementById('progress-pill'),
    stepper: document.getElementById('stepper'),
    btnShopTag: document.getElementById('btn-shop-tag'),
    btnConditionPill: document.getElementById('btn-condition-pill'),
    btnScalePill: document.getElementById('btn-scale-pill'),
    btnDetailsPill: document.getElementById('btn-details-pill'),
    buildBadge: document.getElementById('build-badge'),
    gateBuild: document.getElementById('gate-build'),
    detailsModal: document.getElementById('details-modal'),
    detailsForm: document.getElementById('details-form'),
    btnDetailsClear: document.getElementById('btn-details-clear'),
    btnDetailsCancel: document.getElementById('btn-details-cancel'),
    detailQuickNote: document.getElementById('detail-quick-note'),
    detailShaft: document.getElementById('detail-shaft'),
    detailCut: document.getElementById('detail-cut'),
    detailVane: document.getElementById('detail-vane'),
    detailVaneCount: document.getElementById('detail-vane-count'),
    detailHelical: document.getElementById('detail-helical'),
    detailColors: document.getElementById('detail-colors'),
    detailWrap: document.getElementById('detail-wrap'),
    detailNock: document.getElementById('detail-nock'),
    detailInsert: document.getElementById('detail-insert'),
    detailCollar: document.getElementById('detail-collar'),
    detailPoint: document.getElementById('detail-point'),
    detailWeight: document.getElementById('detail-weight'),
    stage: document.getElementById('stage'),
    video: document.getElementById('camera-video'),
    overlaySvg: document.getElementById('overlay-svg'),
    hintBar: document.getElementById('hint-bar'),
    hintStepTag: document.getElementById('hint-step-tag'),
    hintText: document.getElementById('hint-text'),
    btnZoomPill: document.getElementById('btn-zoom-pill'),
    cameraFallback: document.getElementById('camera-fallback'),
    fallbackTitle: document.getElementById('fallback-title'),
    fallbackDetail: document.getElementById('fallback-detail'),
    btnRetryCamera: document.getElementById('btn-retry-camera'),
    btnFallbackUpload: document.getElementById('btn-fallback-upload'),
    reviewLayer: document.getElementById('review-layer'),
    reviewImg: document.getElementById('review-img'),
    reviewMeta: document.getElementById('review-meta'),
    captureFlash: document.getElementById('capture-flash'),
    cameraControls: document.getElementById('camera-controls'),
    reviewControls: document.getElementById('review-controls'),
    btnGallery: document.getElementById('btn-gallery'),
    btnShutter: document.getElementById('btn-shutter'),
    btnSkip: document.getElementById('btn-skip'),
    btnRetake: document.getElementById('btn-retake'),
    btnNext: document.getElementById('btn-next'),
    thumbTray: document.getElementById('thumb-tray'),
    btnSave: document.getElementById('btn-save'),
    btnSaveLabel: document.getElementById('btn-save-label'),
    fileInput: document.getElementById('file-input'),
    confirmBackdrop: document.getElementById('confirm-backdrop'),
    confirmTitle: document.getElementById('confirm-title'),
    confirmBody: document.getElementById('confirm-body'),
    btnConfirmCancel: document.getElementById('btn-confirm-cancel'),
    btnConfirmSave: document.getElementById('btn-confirm-save'),
    shopModal: document.getElementById('shop-modal'),
    shopForm: document.getElementById('shop-form'),
    shopNameInput: document.getElementById('shop-name-input'),
    btnShopCancel: document.getElementById('btn-shop-cancel'),
    toast: document.getElementById('toast')
  };

  /* -------------------- App State -------------------- */
  let authState = null; // { user: { id, email }, access: { allowed, role, shopName } }
  let pendingConfirmCallback = null;
  let activeView = 'capture'; // 'capture' | 'captures'
  let currentIndex = 0;
  let mode = 'camera'; // 'camera' | 'review'
  let stream = null;
  let cameraRequestSeq = 0;
  let cameraZoomSteps = [];
  let cameraZoomIndex = 0;
  let overlaySyncRaf = 0;
  let overlaySyncTimer = null;
  let isSaving = false;
  let toastTimer = null;
  let sessionShopName = readStoredShopName();
  let arrowConditionIdx = 0;
  let arrowHasScale = true;
  let manualDetails = null;
  let slots = createEmptySlots();

  function createEmptySlots() {
    return STEPS.map(() => ({
      status: 'empty', // 'empty' | 'captured' | 'skipped'
      blob: null,
      url: null,
      width: 0,
      height: 0,
      cameraWidth: 0,
      cameraHeight: 0,
      source: null, // 'camera' | 'gallery'
      capturedAt: null
    }));
  }

  function readStoredShopName() {
    try {
      return String(localStorage.getItem(SHOP_STORAGE_KEY) || '').trim();
    } catch {
      return '';
    }
  }

  function writeStoredShopName(name) {
    try {
      const clean = String(name || '').trim();
      if (clean) localStorage.setItem(SHOP_STORAGE_KEY, clean);
      else localStorage.removeItem(SHOP_STORAGE_KEY);
    } catch {
      // Ignore storage quota errors
    }
  }

  function renderMetaStrip() {
    if (!el.btnShopTag || !el.btnConditionPill || !el.btnScalePill) return;
    const effectiveShop = sessionShopName.trim() || (authState && authState.access && authState.access.shopName) || '';
    el.btnShopTag.textContent = effectiveShop ? `Shop: ${effectiveShop}` : 'Shop: Set…';
    el.btnShopTag.classList.toggle('is-on', Boolean(effectiveShop));

    const cond = CONDITIONS[arrowConditionIdx] || CONDITIONS[0];
    el.btnConditionPill.textContent = cond.label;
    el.btnConditionPill.classList.toggle('is-warn', cond.id !== 'clean');

    el.btnScalePill.textContent = arrowHasScale ? 'Scale ✓' : 'No Scale';
    el.btnScalePill.classList.toggle('is-on', arrowHasScale);
    el.btnScalePill.classList.toggle('is-warn', !arrowHasScale);

    if (el.btnDetailsPill) {
      const hasDetails = Boolean(manualDetails && Object.keys(manualDetails).length > 0);
      el.btnDetailsPill.textContent = hasDetails ? 'Details ✓' : '+ Details';
      el.btnDetailsPill.classList.toggle('is-on', hasDetails);
    }
  }

  function populateDetailsForm() {
    const d = manualDetails || {};
    el.detailQuickNote.value = d.quickNote || '';
    el.detailShaft.value = d.shaft || '';
    el.detailCut.value = d.cutLength || '';
    el.detailVane.value = d.vane || '';
    el.detailVaneCount.value = d.vaneCount || '';
    el.detailHelical.value = d.helical || '';
    el.detailColors.value = d.colors || '';
    el.detailWrap.value = d.wrap || '';
    el.detailNock.value = d.nock || '';
    el.detailInsert.value = d.insert || '';
    el.detailCollar.value = d.collar || '';
    el.detailPoint.value = d.point || '';
    el.detailWeight.value = d.totalWeight || '';
  }

  function openDetailsModal() {
    populateDetailsForm();
    el.detailsModal.hidden = false;
  }

  function closeDetailsModal() {
    el.detailsModal.hidden = true;
  }

  function handleDetailsFormSubmit(event) {
    event.preventDefault();
    const raw = {
      quickNote: el.detailQuickNote.value.trim(),
      shaft: el.detailShaft.value.trim(),
      cutLength: el.detailCut.value.trim(),
      vane: el.detailVane.value.trim(),
      vaneCount: el.detailVaneCount.value.trim(),
      helical: el.detailHelical.value.trim(),
      colors: el.detailColors.value.trim(),
      wrap: el.detailWrap.value.trim(),
      nock: el.detailNock.value.trim(),
      insert: el.detailInsert.value.trim(),
      collar: el.detailCollar.value.trim(),
      point: el.detailPoint.value.trim(),
      totalWeight: el.detailWeight.value.trim()
    };
    const cleaned = {};
    for (const [k, v] of Object.entries(raw)) {
      if (v) cleaned[k] = v;
    }
    manualDetails = Object.keys(cleaned).length > 0 ? cleaned : null;
    closeDetailsModal();
    renderMetaStrip();
    showToast(manualDetails ? 'Arrow details saved for this capture' : 'No arrow details entered');
  }

  function handleDetailsClear() {
    manualDetails = null;
    populateDetailsForm();
    renderMetaStrip();
    closeDetailsModal();
    showToast('Arrow details cleared');
  }

  function openShopModal() {
    const effectiveShop = sessionShopName.trim() || (authState && authState.access && authState.access.shopName) || '';
    el.shopNameInput.value = effectiveShop;
    el.shopModal.hidden = false;
    setTimeout(() => {
      try {
        el.shopNameInput.focus();
        el.shopNameInput.select();
      } catch {
        // noop
      }
    }, 30);
  }

  function closeShopModal() {
    el.shopModal.hidden = true;
  }

  function handleShopFormSubmit(event) {
    event.preventDefault();
    sessionShopName = String(el.shopNameInput.value || '').trim().slice(0, 64);
    writeStoredShopName(sessionShopName);
    closeShopModal();
    renderMetaStrip();
    showToast(sessionShopName ? `Session shop set: ${sessionShopName}` : 'Session shop cleared');
  }

  /* -------------------- Sample Counter & ID -------------------- */
  function getTodayKey() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}${m}${d}`;
  }

  function readDailyCounter() {
    const key = COUNTER_PREFIX + getTodayKey();
    try {
      const val = parseInt(localStorage.getItem(key) || '1', 10);
      return Number.isFinite(val) && val > 0 ? val : 1;
    } catch {
      return 1;
    }
  }

  function incrementDailyCounter() {
    const key = COUNTER_PREFIX + getTodayKey();
    const next = readDailyCounter() + 1;
    try {
      localStorage.setItem(key, String(next));
    } catch {
      // Ignore storage quota errors in restricted browsing modes
    }
    return next;
  }

  function getCurrentSampleId() {
    const dateKey = getTodayKey();
    const seq = String(readDailyCounter()).padStart(3, '0');
    return `SHOP-${dateKey}-${seq}`;
  }

  /* -------------------- Toast -------------------- */
  function showToast(message, isError = false, duration = 2600) {
    if (toastTimer) clearTimeout(toastTimer);
    el.toast.textContent = message;
    el.toast.classList.toggle('is-error', isError);
    el.toast.hidden = false;
    toastTimer = setTimeout(() => {
      el.toast.hidden = true;
    }, duration);
  }

  /* -------------------- Camera Lifecycle -------------------- */
  function resetZoomControls() {
    cameraZoomSteps = [];
    cameraZoomIndex = 0;
    if (el.btnZoomPill) {
      el.btnZoomPill.hidden = true;
      el.btnZoomPill.textContent = '1×';
    }
  }

  function setupZoomControls(mediaStream) {
    resetZoomControls();
    if (!mediaStream || !el.btnZoomPill) return;
    try {
      const track = mediaStream.getVideoTracks()[0];
      const caps = track && typeof track.getCapabilities === 'function' ? track.getCapabilities() : null;
      if (!caps || !caps.zoom || !Number.isFinite(caps.zoom.max)) return;
      const minZ = Number.isFinite(caps.zoom.min) ? caps.zoom.min : 1;
      const maxZ = caps.zoom.max;
      if (maxZ <= Math.max(1, minZ)) return;

      const presets = [1, 1.5, 2]
        .filter((z) => z >= minZ && z <= maxZ)
        .map((z) => Number(z.toFixed(1)));
      if (!presets.length) {
        presets.push(Number(Math.max(1, minZ).toFixed(1)));
      }
      if (presets.length === 1 && maxZ >= presets[0] + 0.3) {
        presets.push(Number(Math.min(maxZ, 2).toFixed(1)));
      }
      if (presets.length < 2) return;

      cameraZoomSteps = presets;
      cameraZoomIndex = 0;
      el.btnZoomPill.textContent = `${cameraZoomSteps[0]}×`;
      el.btnZoomPill.hidden = false;
    } catch {
      resetZoomControls();
    }
  }

  async function handleZoomCycle() {
    if (!stream || cameraZoomSteps.length < 2) return;
    const track = stream.getVideoTracks()[0];
    if (!track || typeof track.applyConstraints !== 'function') return;
    const nextIdx = (cameraZoomIndex + 1) % cameraZoomSteps.length;
    const nextZoom = cameraZoomSteps[nextIdx];
    try {
      await track.applyConstraints({ advanced: [{ zoom: nextZoom }] });
      cameraZoomIndex = nextIdx;
      el.btnZoomPill.textContent = `${nextZoom}×`;
    } catch {
      showToast('Zoom not supported on this lens', true, 1800);
    }
  }

  function stopCamera() {
    cameraRequestSeq += 1;
    resetZoomControls();
    if (stream) {
      stream.getTracks().forEach((track) => {
        try { track.stop(); } catch { /* noop */ }
      });
      stream = null;
    }
    if (el.video.srcObject) {
      el.video.srcObject = null;
    }
  }

  function showCameraFallback(title, detail) {
    el.fallbackTitle.textContent = title;
    el.fallbackDetail.textContent = detail;
    el.cameraFallback.hidden = false;
    el.btnShutter.disabled = true;
  }

  function hideCameraFallback() {
    el.cameraFallback.hidden = true;
    el.btnShutter.disabled = false;
  }

  function showScreen(screen) {
    el.loadingScreen.hidden = screen !== 'loading';
    el.authScreen.hidden = screen !== 'auth';
    el.deniedScreen.hidden = screen !== 'denied';
    el.appShell.hidden = screen !== 'app';
  }

  function updateOfflineBadge() {
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    el.offlineBadge.hidden = !offline;
    if (window.BKCaptures) {
      window.BKCaptures.updateOfflineState(offline);
    }
  }

  function showConfirmDialog({ title, body, confirmLabel, danger = false, onConfirm }) {
    pendingConfirmCallback = typeof onConfirm === 'function' ? onConfirm : null;
    el.confirmTitle.textContent = title;
    el.confirmBody.textContent = body;
    el.btnConfirmSave.textContent = confirmLabel || 'Confirm';
    el.btnConfirmSave.classList.toggle('btn-danger', Boolean(danger));
    el.btnConfirmSave.classList.toggle('btn-primary', !danger);
    el.confirmBackdrop.hidden = false;
  }

  function closeConfirmDialog() {
    pendingConfirmCallback = null;
    el.confirmBackdrop.hidden = true;
  }

  function scheduleOverlaySync() {
    if (!authState || activeView !== 'capture' || mode !== 'camera') return;
    if (overlaySyncRaf) cancelAnimationFrame(overlaySyncRaf);
    overlaySyncRaf = requestAnimationFrame(() => {
      overlaySyncRaf = 0;
      renderOverlay();
    });
    if (overlaySyncTimer) clearTimeout(overlaySyncTimer);
    overlaySyncTimer = setTimeout(() => {
      overlaySyncTimer = null;
      if (authState && activeView === 'capture' && mode === 'camera') {
        renderOverlay();
      }
    }, 120);
  }

  function switchView(view) {
    const nextView = view === 'captures' ? 'captures' : 'capture';
    activeView = nextView;

    const isCaptures = nextView === 'captures';
    el.tabCapture.classList.toggle('is-active', !isCaptures);
    el.tabCapture.setAttribute('aria-selected', String(!isCaptures));
    el.tabCaptures.classList.toggle('is-active', isCaptures);
    el.tabCaptures.setAttribute('aria-selected', String(isCaptures));

    el.captureView.hidden = isCaptures;
    el.capturesView.hidden = !isCaptures;
    el.appShell.classList.toggle('is-captures-view', isCaptures);
    el.progressPill.hidden = isCaptures;

    if (isCaptures) {
      stopCamera();
      if (window.BKCaptures) window.BKCaptures.onTabOpened();
    } else {
      renderUI();
      scheduleOverlaySync();
      if (mode === 'camera') startCamera();
    }
  }

  async function handleAuthError(err) {
    stopCamera();
    const refreshed = await window.BKAuth.restoreSession();
    if (refreshed && refreshed.status === 'denied') {
      showDeniedScreen(refreshed.user, refreshed.access);
    } else {
      authState = null;
      showAuthError((err && err.message) ? err.message : 'Please sign in again.');
      showScreen('auth');
    }
  }

  function showAuthError(message) {
    el.authError.textContent = message;
    el.authError.hidden = !message;
  }

  function showDeniedScreen(user, access) {
    stopCamera();
    authState = null;
    el.deniedEmail.textContent = (user && user.email) ? user.email : 'Unknown account';
    el.deniedRole.textContent = window.BKAuth
      ? window.BKAuth.formatRoleBadge(access && access.role)
      : 'RESTRICTED';
    showScreen('denied');
  }

  function enterAuthorizedApp(result) {
    authState = {
      user: result.user,
      access: result.access
    };
    if (!sessionShopName && result.access && result.access.shopName) {
      sessionShopName = result.access.shopName.trim();
    }
    el.roleBadge.textContent = window.BKAuth.formatRoleBadge(result.access.role);
    updateOfflineBadge();
    renderMetaStrip();
    showScreen('app');
    switchView('capture');
  }

  async function handleSignInSubmit(event) {
    event.preventDefault();
    showAuthError('');

    const email = el.authEmail.value.trim();
    const password = el.authPassword.value;
    if (!email || !password) {
      showAuthError('Enter both email and password.');
      return;
    }

    el.btnSignin.disabled = true;
    el.btnSignin.textContent = 'Signing In…';

    try {
      const result = await window.BKAuth.signInWithPassword(email, password);
      el.authPassword.value = '';
      if (result.status === 'denied') {
        showDeniedScreen(result.user, result.access);
      } else {
        enterAuthorizedApp(result);
      }
    } catch (err) {
      showAuthError(err && err.message ? err.message : 'Unable to sign in.');
    } finally {
      el.btnSignin.disabled = false;
      el.btnSignin.textContent = 'Sign In';
    }
  }

  async function performSignOut() {
    stopCamera();
    slots.forEach(revokeSlotUrl);
    slots = createEmptySlots();
    currentIndex = 0;
    mode = 'camera';
    activeView = 'capture';
    arrowConditionIdx = 0;
    arrowHasScale = true;
    manualDetails = null;
    authState = null;
    closeDetailsModal();
    closeShopModal();
    closeConfirmDialog();
    el.tabCapture.classList.add('is-active');
    el.tabCapture.setAttribute('aria-selected', 'true');
    el.tabCaptures.classList.remove('is-active');
    el.tabCaptures.setAttribute('aria-selected', 'false');
    el.captureView.hidden = false;
    el.capturesView.hidden = true;
    el.appShell.classList.remove('is-captures-view');
    el.progressPill.hidden = false;
    if (window.BKCaptures) window.BKCaptures.reset();
    if (window.BKAuth) {
      await window.BKAuth.signOut();
    }
    showAuthError('');
    showScreen('auth');
  }

  function handleSignOutClick() {
    const stats = getStats();
    if (stats.captured > 0) {
      showConfirmDialog({
        title: 'Sign out and discard photos?',
        body: `You have ${stats.captured} unsaved photo${stats.captured === 1 ? '' : 's'} for this arrow. Sign out anyway?`,
        confirmLabel: 'Sign Out',
        danger: true,
        onConfirm: () => performSignOut()
      });
      return;
    }
    performSignOut();
  }

  async function startCamera() {
    if (!authState || activeView !== 'capture' || mode !== 'camera' || document.hidden) return;
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      showCameraFallback(
        'Camera not available',
        'Open over HTTPS or use the Gallery / Camera picker below.'
      );
      return;
    }

    stopCamera();
    const requestId = ++cameraRequestSeq;
    const constraintsList = [
      { video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } }, audio: false },
      { video: { facingMode: { ideal: 'environment' }, width: { ideal: 2560 }, height: { ideal: 1440 } }, audio: false },
      { video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false },
      { video: { facingMode: 'environment' }, audio: false },
      { video: true, audio: false }
    ];

    let acquired = null;
    let lastError = null;
    for (const constraints of constraintsList) {
      try {
        acquired = await navigator.mediaDevices.getUserMedia(constraints);
        break;
      } catch (err) {
        lastError = err;
      }
    }

    if (requestId !== cameraRequestSeq || document.hidden || activeView !== 'capture' || mode !== 'camera') {
      if (acquired) {
        acquired.getTracks().forEach((t) => {
          try { t.stop(); } catch { /* noop */ }
        });
      }
      return;
    }

    if (!acquired) {
      const denied = lastError && (lastError.name === 'NotAllowedError' || lastError.name === 'PermissionDeniedError');
      showCameraFallback(
        denied ? 'Camera permission denied' : 'Unable to start camera',
        denied
          ? 'Allow camera access in browser settings or use Gallery below.'
          : 'Check that no other app is using the camera, or use Gallery below.'
      );
      return;
    }

    stream = acquired;
    el.video.srcObject = stream;
    try {
      await el.video.play();
    } catch {
      // Autoplay policies may resolve on first user gesture
    }
    setupZoomControls(stream);
    hideCameraFallback();
  }

  /* -------------------- SVG Cutout Mask & Step Guides -------------------- */
  function buildStepGuideSvg(stepId, r) {
    const cx = r.x + r.width / 2;
    const cy = r.y + r.height / 2;
    const stroke = 'rgba(57, 255, 20, 0.55)';
    const strokeSoft = 'rgba(57, 255, 20, 0.34)';

    if (stepId === 'sheet') {
      const redH = Math.round(r.height * 0.14);
      const redY = r.y + Math.round(r.height * 0.04);
      const redX = r.x + Math.round(r.width * 0.06);
      const redW = Math.round(r.width * 0.88);
      return `
        <rect x="${redX}" y="${redY}" width="${redW}" height="${redH}" rx="4"
              fill="rgba(57,255,20,0.06)" stroke="${strokeSoft}" stroke-width="1.2" stroke-dasharray="5 4"/>
        <text x="${cx}" y="${redY + redH / 2 + 3.5}" text-anchor="middle"
              fill="rgba(230,237,243,0.48)" font-size="10" font-family="system-ui, sans-serif" font-weight="600">
          COVER NAME / PHONE
        </text>
        <line x1="${r.x + 14}" y1="${r.y + r.height * 0.32}" x2="${r.x + r.width - 14}" y2="${r.y + r.height * 0.32}" stroke="${strokeSoft}" stroke-width="1" stroke-dasharray="3 5"/>
        <line x1="${r.x + 14}" y1="${r.y + r.height * 0.56}" x2="${r.x + r.width - 14}" y2="${r.y + r.height * 0.56}" stroke="${strokeSoft}" stroke-width="1" stroke-dasharray="3 5"/>
        <line x1="${r.x + 14}" y1="${r.y + r.height * 0.80}" x2="${r.x + r.width - 14}" y2="${r.y + r.height * 0.80}" stroke="${strokeSoft}" stroke-width="1" stroke-dasharray="3 5"/>
      `;
    }

    if (stepId === 'rear') {
      const left = r.x + r.width * 0.08;
      const right = r.x + r.width * 0.92;
      const shaftHalf = Math.min(8, r.height * 0.085);
      const nockX = left + r.width * 0.07;
      const vaneStart = left + r.width * 0.16;
      const vaneEnd = left + r.width * 0.52;
      const wrapEnd = left + r.width * 0.68;
      const vaneH = r.height * 0.28;
      return `
        <path d="M ${left} ${cy - shaftHalf * 0.9} L ${nockX} ${cy - shaftHalf} L ${right} ${cy - shaftHalf}
                 M ${left} ${cy + shaftHalf * 0.9} L ${nockX} ${cy + shaftHalf} L ${right} ${cy + shaftHalf}"
              fill="none" stroke="${strokeSoft}" stroke-width="1.4" stroke-dasharray="5 4"/>
        <path d="M ${left + 2} ${cy - shaftHalf * 1.1} L ${left + 2} ${cy + shaftHalf * 1.1}"
              stroke="${stroke}" stroke-width="1.6"/>
        <path d="M ${vaneStart} ${cy - shaftHalf} L ${vaneStart + 18} ${cy - shaftHalf - vaneH} L ${vaneEnd - 12} ${cy - shaftHalf - vaneH * 0.85} L ${vaneEnd} ${cy - shaftHalf}"
              fill="rgba(57,255,20,0.06)" stroke="${stroke}" stroke-width="1.3" stroke-dasharray="4 3"/>
        <path d="M ${vaneStart} ${cy + shaftHalf} L ${vaneStart + 18} ${cy + shaftHalf + vaneH} L ${vaneEnd - 12} ${cy + shaftHalf + vaneH * 0.85} L ${vaneEnd} ${cy + shaftHalf}"
              fill="rgba(57,255,20,0.06)" stroke="${stroke}" stroke-width="1.3" stroke-dasharray="4 3"/>
        <line x1="${wrapEnd}" y1="${cy - shaftHalf - 4}" x2="${wrapEnd}" y2="${cy + shaftHalf + 4}" stroke="${strokeSoft}" stroke-width="1.2" stroke-dasharray="3 3"/>
      `;
    }

    if (stepId === 'shaft_a') {
      const shaftHalf = Math.min(18, r.height * 0.28);
      return `
        <line x1="${r.x + 12}" y1="${cy - shaftHalf}" x2="${r.x + r.width - 12}" y2="${cy - shaftHalf}" stroke="${stroke}" stroke-width="1.2" stroke-dasharray="6 4"/>
        <line x1="${r.x + 12}" y1="${cy + shaftHalf}" x2="${r.x + r.width - 12}" y2="${cy + shaftHalf}" stroke="${stroke}" stroke-width="1.2" stroke-dasharray="6 4"/>
        <line x1="${cx}" y1="${r.y + 8}" x2="${cx}" y2="${r.y + r.height - 8}" stroke="${strokeSoft}" stroke-width="1" stroke-dasharray="3 4"/>
      `;
    }

    if (stepId === 'shaft_b') {
      const shaftHalf = Math.min(18, r.height * 0.28);
      const rotR = Math.min(16, r.height * 0.24);
      const rotX = r.x + r.width - 28;
      return `
        <line x1="${r.x + 12}" y1="${cy - shaftHalf}" x2="${r.x + r.width - 52}" y2="${cy - shaftHalf}" stroke="${stroke}" stroke-width="1.2" stroke-dasharray="6 4"/>
        <line x1="${r.x + 12}" y1="${cy + shaftHalf}" x2="${r.x + r.width - 52}" y2="${cy + shaftHalf}" stroke="${stroke}" stroke-width="1.2" stroke-dasharray="6 4"/>
        <path d="M ${rotX - rotR} ${cy} A ${rotR} ${rotR} 0 1 1 ${rotX + rotR * 0.4} ${cy - rotR * 0.9}"
              fill="none" stroke="${stroke}" stroke-width="1.4" stroke-linecap="round"/>
        <polyline points="${rotX + rotR * 0.1},${cy - rotR * 1.15} ${rotX + rotR * 0.52},${cy - rotR * 0.85} ${rotX + rotR * 0.18},${cy - rotR * 0.55}"
                  fill="none" stroke="${stroke}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
      `;
    }

    // stepId === 'tip'
    const left = r.x + r.width * 0.08;
    const collarX = r.x + r.width * 0.34;
    const insertX = r.x + r.width * 0.56;
    const tipX = r.x + r.width * 0.90;
    const shaftHalf = Math.min(16, r.height * 0.16);
    const collarHalf = shaftHalf * 1.28;
    return `
      <path d="M ${left} ${cy - shaftHalf} L ${collarX} ${cy - shaftHalf}
               M ${left} ${cy + shaftHalf} L ${collarX} ${cy + shaftHalf}"
            fill="none" stroke="${strokeSoft}" stroke-width="1.4" stroke-dasharray="5 4"/>
      <rect x="${collarX}" y="${cy - collarHalf}" width="${insertX - collarX}" height="${collarHalf * 2}" rx="3"
            fill="rgba(57,255,20,0.06)" stroke="${stroke}" stroke-width="1.3" stroke-dasharray="4 3"/>
      <path d="M ${insertX} ${cy - shaftHalf * 1.08} L ${tipX} ${cy} L ${insertX} ${cy + shaftHalf * 1.08} Z"
            fill="rgba(57,255,20,0.06)" stroke="${stroke}" stroke-width="1.4" stroke-dasharray="5 3"/>
    `;
  }

  function renderOverlay() {
    const rect = el.stage.getBoundingClientRect();
    const w = Math.round(rect.width);
    const h = Math.round(rect.height);
    if (w < 10 || h < 10) return;

    const step = STEPS[currentIndex];
    const r = getCutoutRect(step, w, h);
    const arm = 18;

    el.overlaySvg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    el.overlaySvg.innerHTML = `
      <defs>
        <mask id="cutout-mask">
          <rect x="0" y="0" width="${w}" height="${h}" fill="#ffffff"/>
          <rect x="${r.x}" y="${r.y}" width="${r.width}" height="${r.height}" rx="${r.radius}" ry="${r.radius}" fill="#000000"/>
        </mask>
      </defs>
      <rect x="0" y="0" width="${w}" height="${h}" fill="rgba(13, 17, 23, 0.72)" mask="url(#cutout-mask)"/>
      <rect x="${r.x}" y="${r.y}" width="${r.width}" height="${r.height}" rx="${r.radius}" ry="${r.radius}"
            fill="none" stroke="rgba(57, 255, 20, 0.85)" stroke-width="1.75" stroke-dasharray="8 6"/>
      ${buildStepGuideSvg(step.id, r)}
      <path d="M ${r.x} ${r.y + arm} L ${r.x} ${r.y + r.radius} Q ${r.x} ${r.y} ${r.x + r.radius} ${r.y} L ${r.x + arm} ${r.y}
               M ${r.x + r.width - arm} ${r.y} L ${r.x + r.width - r.radius} ${r.y} Q ${r.x + r.width} ${r.y} ${r.x + r.width} ${r.y + r.radius} L ${r.x + r.width} ${r.y + arm}
               M ${r.x} ${r.y + r.height - arm} L ${r.x} ${r.y + r.height - r.radius} Q ${r.x} ${r.y + r.height} ${r.x + r.radius} ${r.y + r.height} L ${r.x + arm} ${r.y + r.height}
               M ${r.x + r.width - arm} ${r.y + r.height} L ${r.x + r.width - r.radius} ${r.y + r.height} Q ${r.x + r.width} ${r.y + r.height} ${r.x + r.width} ${r.y + r.height - r.radius} L ${r.x + r.width} ${r.y + r.height - arm}"
            fill="none" stroke="#39FF14" stroke-width="2.8" stroke-linecap="round"/>
    `;
  }

  /* -------------------- Capture & Image Encoding -------------------- */
  function triggerFlash() {
    el.captureFlash.classList.remove('is-flashing');
    void el.captureFlash.offsetWidth;
    el.captureFlash.classList.add('is-flashing');
  }

  function canvasToJpegBlob(canvas) {
    return new Promise((resolve, reject) => {
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error('JPEG encoding failed'))),
        'image/jpeg',
        JPEG_QUALITY
      );
    });
  }

  function revokeSlotUrl(slot) {
    if (slot && slot.url) {
      URL.revokeObjectURL(slot.url);
      slot.url = null;
    }
  }

  function setCapturedSlot(index, blob, width, height, source, cameraWidth = 0, cameraHeight = 0) {
    const slot = slots[index];
    revokeSlotUrl(slot);
    slot.status = 'captured';
    slot.blob = blob;
    slot.url = URL.createObjectURL(blob);
    slot.width = width;
    slot.height = height;
    slot.cameraWidth = cameraWidth;
    slot.cameraHeight = cameraHeight;
    slot.source = source;
    slot.capturedAt = new Date().toISOString();
  }

  async function handleShutterCapture() {
    if (mode !== 'camera' || !stream || !el.video.videoWidth || !el.video.videoHeight) {
      showToast('Camera not ready yet', true);
      return;
    }

    const stageRect = el.stage.getBoundingClientRect();
    const cutout = getCutoutRect(STEPS[currentIndex], stageRect.width, stageRect.height);
    const crop = computeCoverCrop(
      cutout,
      stageRect.width,
      stageRect.height,
      el.video.videoWidth,
      el.video.videoHeight,
      MAX_LONG_EDGE
    );

    const canvas = document.createElement('canvas');
    canvas.width = crop.outW;
    canvas.height = crop.outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      showToast('Canvas unavailable', true);
      return;
    }

    ctx.drawImage(
      el.video,
      crop.sx,
      crop.sy,
      crop.sw,
      crop.sh,
      0,
      0,
      crop.outW,
      crop.outH
    );

    triggerFlash();
    try {
      const blob = await canvasToJpegBlob(canvas);
      setCapturedSlot(
        currentIndex,
        blob,
        crop.outW,
        crop.outH,
        'camera',
        el.video.videoWidth,
        el.video.videoHeight
      );
      mode = 'review';
      renderUI();
    } catch {
      showToast('Could not encode photo', true);
    }
  }

  async function decodeImageFile(file) {
    if (typeof createImageBitmap === 'function') {
      try {
        return await createImageBitmap(file, { imageOrientation: 'from-image' });
      } catch {
        // Fall back to Image element
      }
    }
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('Failed to decode image'));
      };
      img.src = url;
    });
  }

  async function handleFileSelected(event) {
    const file = event.target.files && event.target.files[0];
    event.target.value = '';
    if (!file) return;

    try {
      const drawable = await decodeImageFile(file);
      const srcW = drawable.width || drawable.naturalWidth;
      const srcH = drawable.height || drawable.naturalHeight;
      const { outW, outH } = computeResizeDimensions(srcW, srcH, MAX_LONG_EDGE);

      const canvas = document.createElement('canvas');
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(drawable, 0, 0, outW, outH);

      if (typeof drawable.close === 'function') {
        drawable.close();
      }

      const blob = await canvasToJpegBlob(canvas);
      setCapturedSlot(currentIndex, blob, outW, outH, 'gallery');
      mode = 'review';
      renderUI();
    } catch {
      showToast('Could not load selected image', true);
    }
  }

  /* -------------------- Navigation & UI Rendering -------------------- */
  function findNextUnresolvedIndex(fromIndex) {
    for (let offset = 1; offset <= STEPS.length; offset++) {
      const idx = (fromIndex + offset) % STEPS.length;
      if (slots[idx].status === 'empty') return idx;
    }
    return -1;
  }

  function goToStep(index) {
    currentIndex = Math.max(0, Math.min(STEPS.length - 1, index));
    if (slots[currentIndex].status === 'captured') {
      mode = 'review';
    } else {
      mode = 'camera';
      if (!stream) startCamera();
    }
    renderUI();
  }

  function handleRetake() {
    mode = 'camera';
    renderUI();
    if (!stream) startCamera();
  }

  function handleSkip() {
    const skippedIndex = currentIndex;
    const slot = slots[currentIndex];
    if (slot.status !== 'captured') {
      slot.status = 'skipped';
    }
    const nextIdx = findNextUnresolvedIndex(currentIndex);
    if (nextIdx !== -1) {
      goToStep(nextIdx);
      if (skippedIndex === 0) {
        showToast('Sheet skipped — tap + Details anytime to log arrow specs.', false, 3200);
      }
    } else {
      renderUI();
      showToast('All steps reviewed — ready to save');
    }
  }

  function handleNext() {
    const nextIdx = findNextUnresolvedIndex(currentIndex);
    if (nextIdx !== -1) {
      goToStep(nextIdx);
      return;
    }
    const seqIdx = currentIndex + 1;
    if (seqIdx < STEPS.length) {
      goToStep(seqIdx);
    } else {
      showToast('All 5 steps captured — tap Save & Next Arrow');
    }
  }

  function getStats() {
    let captured = 0;
    let skipped = 0;
    let empty = 0;
    for (const s of slots) {
      if (s.status === 'captured') captured++;
      else if (s.status === 'skipped') skipped++;
      else empty++;
    }
    return { captured, skipped, empty, resolved: captured + skipped };
  }

  function renderStepper() {
    const frag = document.createDocumentFragment();
    STEPS.forEach((step, idx) => {
      const slot = slots[idx];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'step-chip';
      if (idx === currentIndex) btn.classList.add('is-active');
      if (slot.status === 'captured') btn.classList.add('is-captured');
      if (slot.status === 'skipped') btn.classList.add('is-skipped');
      btn.setAttribute('aria-current', idx === currentIndex ? 'step' : 'false');
      btn.textContent = step.stepLabel;
      btn.addEventListener('click', () => goToStep(idx));
      frag.appendChild(btn);

      if (idx < STEPS.length - 1) {
        const arrow = document.createElement('span');
        arrow.className = 'step-arrow';
        arrow.setAttribute('aria-hidden', 'true');
        arrow.textContent = '→';
        frag.appendChild(arrow);
      }
    });
    el.stepper.innerHTML = '';
    el.stepper.appendChild(frag);
  }

  function renderThumbTray() {
    const frag = document.createDocumentFragment();
    STEPS.forEach((step, idx) => {
      const slot = slots[idx];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'thumb-slot';
      if (idx === currentIndex) btn.classList.add('is-active');
      if (slot.status === 'captured') btn.classList.add('is-captured');
      if (slot.status === 'skipped') btn.classList.add('is-skipped');
      btn.setAttribute('aria-label', `${step.stepLabel} (${slot.status})`);

      if (slot.status === 'captured' && slot.url) {
        const img = document.createElement('img');
        img.src = slot.url;
        img.alt = step.trayLabel;
        btn.appendChild(img);

        const badge = document.createElement('span');
        badge.className = 'thumb-badge';
        badge.textContent = '✓';
        btn.appendChild(badge);
      } else if (slot.status === 'skipped') {
        const badge = document.createElement('span');
        badge.className = 'thumb-badge is-skipped';
        badge.textContent = '–';
        btn.appendChild(badge);
      }

      const label = document.createElement('span');
      label.className = 'thumb-label';
      label.textContent = step.trayLabel;
      btn.appendChild(label);

      btn.addEventListener('click', () => goToStep(idx));
      frag.appendChild(btn);
    });
    el.thumbTray.innerHTML = '';
    el.thumbTray.appendChild(frag);
  }

  function renderSaveButton(stats) {
    el.btnSave.classList.remove('is-ready', 'is-partial');
    if (isSaving) {
      el.btnSave.disabled = true;
      el.btnSaveLabel.textContent = 'Packaging Sample…';
      return;
    }

    if (stats.captured === 0) {
      el.btnSave.disabled = true;
      el.btnSaveLabel.textContent = 'Save & Next Arrow';
      return;
    }

    el.btnSave.disabled = false;
    if (stats.captured === STEPS.length) {
      el.btnSave.classList.add('is-ready');
      el.btnSaveLabel.textContent = 'Save & Next Arrow (5/5)';
    } else if (stats.resolved === STEPS.length) {
      el.btnSave.classList.add('is-ready');
      el.btnSaveLabel.textContent = `Save & Next Arrow (${stats.captured}/5)`;
    } else {
      el.btnSave.classList.add('is-partial');
      el.btnSaveLabel.textContent = `Save & Next Arrow (${stats.captured}/5)`;
    }
  }

  function renderUI() {
    const step = STEPS[currentIndex];
    const slot = slots[currentIndex];
    const stats = getStats();

    el.sampleId.textContent = getCurrentSampleId();
    el.progressPill.textContent = `${stats.captured} / ${STEPS.length}`;
    el.progressPill.classList.toggle('is-complete', stats.captured === STEPS.length);

    el.hintStepTag.textContent = step.stepLabel;
    el.hintText.textContent = step.hint;

    const showingReview = mode === 'review' && slot.status === 'captured' && !!slot.url;
    el.reviewLayer.hidden = !showingReview;
    el.cameraControls.hidden = showingReview;
    el.reviewControls.hidden = !showingReview;
    el.overlaySvg.style.visibility = showingReview ? 'hidden' : 'visible';
    if (el.btnZoomPill) {
      el.btnZoomPill.hidden = showingReview || cameraZoomSteps.length < 2;
    }

    if (showingReview) {
      const isLowRes = Math.max(slot.width, slot.height) < 700;
      el.reviewImg.src = slot.url;
      el.reviewMeta.textContent = isLowRes
        ? `${slot.width} × ${slot.height} px · Low res`
        : `${slot.width} × ${slot.height} px`;
      el.reviewMeta.classList.toggle('is-low-res', isLowRes);
    } else {
      el.reviewMeta.classList.remove('is-low-res');
      renderOverlay();
    }

    renderMetaStrip();
    renderStepper();
    renderThumbTray();
    renderSaveButton(stats);
  }

  /* -------------------- Packaging & Upload Adapter -------------------- */
  function buildManifest(sampleId, capturedAt) {
    const effectiveShop = sessionShopName.trim() || (authState && authState.access && authState.access.shopName) || '';
    const cond = CONDITIONS[arrowConditionIdx] || CONDITIONS[0];
    const hasSheet = slots[0].status === 'captured' && Boolean(slots[0].blob);
    const hasManualDetails = Boolean(manualDetails && Object.keys(manualDetails).length > 0);
    const groundTruthSource = hasSheet && hasManualDetails
      ? 'sheet+manual'
      : hasSheet
        ? 'sheet'
        : hasManualDetails
          ? 'manual'
          : 'photos_only';
    const manifest = {
      schemaVersion: SCHEMA_VERSION,
      sampleId,
      appBuild: APP_BUILD,
      capturedAt,
      uploadedBy: authState ? {
        userId: authState.user.id,
        role: authState.access.role,
        shopName: effectiveShop
      } : null,
      condition: cond.id,
      hasScale: arrowHasScale,
      groundTruthSource,
      hasManualDetails,
      zones: STEPS.map((step, idx) => {
        const slot = slots[idx];
        if (slot.status === 'captured' && slot.blob) {
          const zone = {
            step: step.id,
            filename: step.filename,
            status: 'captured',
            width: slot.width,
            height: slot.height,
            bytes: slot.blob.size,
            source: slot.source,
            capturedAt: slot.capturedAt
          };
          if (slot.source === 'camera' && slot.cameraWidth && slot.cameraHeight) {
            zone.sourceFrame = `${slot.cameraWidth}x${slot.cameraHeight}`;
          }
          return zone;
        }
        return {
          step: step.id,
          filename: step.filename,
          status: slot.status === 'skipped' ? 'skipped' : 'missing'
        };
      })
    };
    if (effectiveShop) {
      manifest.shopName = effectiveShop;
    }
    if (hasManualDetails) {
      manifest.manualDetails = manualDetails;
    }
    return manifest;
  }

  function triggerBlobDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  async function downloadZipFallback(sampleId, files) {
    if (!window.BKZip || typeof window.BKZip.createZipBlob !== 'function') {
      throw new Error('ZIP library not loaded');
    }
    const zipBlob = await window.BKZip.createZipBlob(files);
    triggerBlobDownload(zipBlob, `${sampleId}.zip`);
    return { mode: 'zip', filename: `${sampleId}.zip`, bytes: zipBlob.size };
  }

  /**
   * Uploads completed sample files to private Supabase Storage bucket `arrow-training-raw`.
   * Automatically falls back to local `.zip` download when offline or network is unavailable.
   */
  async function uploadSample(sampleId, files) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return downloadZipFallback(sampleId, files);
    }

    try {
      return await window.BKAuth.uploadSampleFiles(sampleId, files);
    } catch (err) {
      if (err && (err.code === 'OFFLINE' || err.code === 'NETWORK')) {
        return downloadZipFallback(sampleId, files);
      }
      throw err;
    }
  }

  function resetForNextArrow(toastMessage, isWarning = false) {
    slots.forEach(revokeSlotUrl);
    slots = createEmptySlots();
    currentIndex = 0;
    mode = 'camera';
    arrowConditionIdx = 0;
    arrowHasScale = true;
    manualDetails = null;
    incrementDailyCounter();
    renderUI();
    if (!stream) startCamera();
    showToast(toastMessage, isWarning);
  }

  async function executeSave() {
    if (isSaving) return;
    isSaving = true;
    renderSaveButton(getStats());

    const sampleId = getCurrentSampleId();
    const capturedAt = new Date().toISOString();
    const files = [];

    STEPS.forEach((step, idx) => {
      const slot = slots[idx];
      if (slot.status === 'captured' && slot.blob) {
        files.push({ name: step.filename, type: 'image/jpeg', data: slot.blob });
      }
    });

    const manifest = buildManifest(sampleId, capturedAt);
    files.push({
      name: 'manifest.json',
      type: 'application/json',
      data: JSON.stringify(manifest, null, 2)
    });

    try {
      const outcome = await uploadSample(sampleId, files);
      isSaving = false;
      if (outcome && outcome.mode === 'supabase') {
        if (window.BKCaptures) window.BKCaptures.markStale();
        resetForNextArrow(`Uploaded ${sampleId} to cloud — ready for next arrow`);
      } else {
        resetForNextArrow(`Offline — downloaded ${sampleId}.zip`, true);
      }
    } catch (err) {
      isSaving = false;
      if (err && (err.code === 'UNAUTHENTICATED' || err.code === 'FORBIDDEN')) {
        await handleAuthError(err);
        return;
      }
      renderUI();
      showToast(err && err.message ? err.message : 'Save failed', true, 3600);
    }
  }

  function handleSaveClick() {
    const stats = getStats();
    if (stats.captured === 0 || isSaving) return;

    if (stats.empty > 0) {
      showConfirmDialog({
        title: `Save with ${stats.empty} missing step${stats.empty === 1 ? '' : 's'}?`,
        body: `${stats.captured} of ${STEPS.length} photos captured. You can save anyway now or cancel to capture the remaining step${stats.empty === 1 ? '' : 's'}.`,
        confirmLabel: 'Save Anyway',
        danger: false,
        onConfirm: () => executeSave()
      });
      return;
    }

    executeSave();
  }

  /* -------------------- Event Wiring -------------------- */
  function bindEvents() {
    el.authForm.addEventListener('submit', handleSignInSubmit);
    el.btnSignout.addEventListener('click', handleSignOutClick);
    el.btnDeniedSignout.addEventListener('click', performSignOut);

    el.tabCapture.addEventListener('click', () => switchView('capture'));
    el.tabCaptures.addEventListener('click', () => switchView('captures'));

    el.btnShutter.addEventListener('click', handleShutterCapture);
    el.btnGallery.addEventListener('click', () => el.fileInput.click());
    el.btnFallbackUpload.addEventListener('click', () => el.fileInput.click());
    el.btnRetryCamera.addEventListener('click', () => startCamera());
    el.btnSkip.addEventListener('click', handleSkip);
    el.btnRetake.addEventListener('click', handleRetake);
    el.btnNext.addEventListener('click', handleNext);
    el.btnSave.addEventListener('click', handleSaveClick);
    el.fileInput.addEventListener('change', handleFileSelected);

    el.btnShopTag.addEventListener('click', openShopModal);
    el.btnConditionPill.addEventListener('click', () => {
      arrowConditionIdx = (arrowConditionIdx + 1) % CONDITIONS.length;
      renderMetaStrip();
    });
    el.btnScalePill.addEventListener('click', () => {
      arrowHasScale = !arrowHasScale;
      renderMetaStrip();
    });
    el.btnDetailsPill.addEventListener('click', openDetailsModal);
    el.detailsForm.addEventListener('submit', handleDetailsFormSubmit);
    el.btnDetailsClear.addEventListener('click', handleDetailsClear);
    el.btnDetailsCancel.addEventListener('click', closeDetailsModal);
    el.detailsModal.addEventListener('click', (event) => {
      if (event.target === el.detailsModal) closeDetailsModal();
    });
    el.btnZoomPill.addEventListener('click', handleZoomCycle);

    el.shopForm.addEventListener('submit', handleShopFormSubmit);
    el.btnShopCancel.addEventListener('click', closeShopModal);
    el.shopModal.addEventListener('click', (event) => {
      if (event.target === el.shopModal) closeShopModal();
    });

    el.btnConfirmCancel.addEventListener('click', closeConfirmDialog);
    el.confirmBackdrop.addEventListener('click', (event) => {
      if (event.target === el.confirmBackdrop) closeConfirmDialog();
    });
    el.btnConfirmSave.addEventListener('click', () => {
      const cb = pendingConfirmCallback;
      closeConfirmDialog();
      if (cb) cb();
    });

    window.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      if (!el.detailsModal.hidden) {
        closeDetailsModal();
        return;
      }
      if (!el.shopModal.hidden) {
        closeShopModal();
        return;
      }
      if (!el.confirmBackdrop.hidden) {
        closeConfirmDialog();
        return;
      }
      if (window.BKCaptures && window.BKCaptures.handleEscape()) {
        return;
      }
    });

    window.addEventListener('online', updateOfflineBadge);
    window.addEventListener('offline', updateOfflineBadge);
    window.addEventListener('resize', scheduleOverlaySync);
    window.addEventListener('orientationchange', scheduleOverlaySync);
    if (window.screen && window.screen.orientation && typeof window.screen.orientation.addEventListener === 'function') {
      window.screen.orientation.addEventListener('change', scheduleOverlaySync);
    }
    el.video.addEventListener('loadedmetadata', scheduleOverlaySync);
    el.video.addEventListener('resize', scheduleOverlaySync);

    window.addEventListener('pagehide', stopCamera);
    window.addEventListener('beforeunload', stopCamera);
    window.addEventListener('pageshow', (event) => {
      if (event.persisted && authState && activeView === 'capture' && mode === 'camera' && !document.hidden) {
        startCamera();
      }
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        stopCamera();
      } else if (authState && activeView === 'capture' && mode === 'camera') {
        startCamera();
      }
    });

    if (typeof ResizeObserver === 'function') {
      const ro = new ResizeObserver(scheduleOverlaySync);
      ro.observe(el.stage);
    }
  }

  function registerServiceWorker() {
    if ('serviceWorker' in navigator) {
      let hadController = Boolean(navigator.serviceWorker.controller);
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (hadController) {
          showToast(`Updated to ${APP_BUILD}`, false, 3000);
        }
        hadController = true;
      });
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js').catch(() => {
          // Non-fatal in non-HTTPS local previews
        });
      });
    }
  }

  async function init() {
    if (el.buildBadge) el.buildBadge.textContent = APP_BUILD;
    if (el.gateBuild) el.gateBuild.textContent = `Build ${APP_BUILD}`;
    bindEvents();
    if (window.BKCaptures) {
      window.BKCaptures.init({
        getAuthState: () => authState,
        showToast,
        showConfirm: showConfirmDialog,
        handleAuthError,
        onSwitchToCapture: () => switchView('capture')
      });
    }
    registerServiceWorker();
    updateOfflineBadge();
    showScreen('loading');

    const result = await window.BKAuth.restoreSession();
    if (result && result.status === 'authorized') {
      enterAuthorizedApp(result);
    } else if (result && result.status === 'denied') {
      showDeniedScreen(result.user, result.access);
    } else {
      showScreen('auth');
    }
  }

  init();
})(typeof globalThis !== 'undefined' ? globalThis : this);
