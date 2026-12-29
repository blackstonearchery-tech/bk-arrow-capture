/* BK Arrow Capture — Built-in Captures Dashboard
 * Role-scoped cloud browser for private bucket `arrow-training-raw`.
 * Zero external dependencies, zero innerHTML with untrusted data.
 */
(function (root) {
  'use strict';

  const STEP_LABELS = {
    'sheet.jpg': 'Sheet',
    'rear.jpg': 'Rear',
    'shaft_a.jpg': 'Shaft A',
    'shaft_b.jpg': 'Shaft B',
    'tip.jpg': 'Tip'
  };

  const STANDARD_ZONES = [
    { step: 'sheet', label: 'Sheet', filename: 'sheet.jpg' },
    { step: 'rear', label: 'Rear', filename: 'rear.jpg' },
    { step: 'shaft_a', label: 'Shaft A', filename: 'shaft_a.jpg' },
    { step: 'shaft_b', label: 'Shaft B', filename: 'shaft_b.jpg' },
    { step: 'tip', label: 'Tip', filename: 'tip.jpg' }
  ];

  const STANDARD_MANIFEST_KEYS = new Set(['schemaVersion', 'sampleId', 'capturedAt', 'uploadedBy', 'zones', 'manualDetails']);

  function isKnownVal(v) {
    if (v === null || v === undefined) return false;
    const s = String(v).trim();
    return Boolean(s && !/^(unknown|null|n\/a)$/i.test(s));
  }

  function mapSheetResponseToGtFields(resp, existing = {}) {
    const a = resp && Array.isArray(resp.arrows) && resp.arrows.length > 0 ? resp.arrows[0] : null;
    if (!a) return { ...existing };
    const colors = [a.cockVaneColor, a.henVaneColor].filter(isKnownVal);
    const uniqueColors = Array.from(new Set(colors)).join(' / ');
    return {
      shaft: isKnownVal(a.shaftModel) ? String(a.shaftModel) : (existing.shaft || ''),
      spine: isKnownVal(a.spine) ? String(a.spine) : (existing.spine || ''),
      cutLength: isKnownVal(a.cutLengthRaw) ? String(a.cutLengthRaw) : (a.cutLength != null ? String(a.cutLength) : (existing.cutLength || '')),
      totalWeight: a.statedTotalWeight != null ? String(a.statedTotalWeight) : (existing.totalWeight || ''),
      vane: isKnownVal(a.vaneModel) ? String(a.vaneModel) : (existing.vane || ''),
      vaneCount: a.vaneCount === 3 || a.vaneCount === 4 ? String(a.vaneCount) : (existing.vaneCount || ''),
      helical: ['Right', 'Left', 'Straight'].includes(a.vaneHelical) ? a.vaneHelical : (existing.helical || ''),
      colors: uniqueColors || (existing.colors || ''),
      wrap: isKnownVal(a.wrapModel) ? String(a.wrapModel) : (existing.wrap || ''),
      nock: isKnownVal(a.nockModel) ? String(a.nockModel) : (existing.nock || ''),
      insert: isKnownVal(a.insertModel) ? String(a.insertModel) : (existing.insert || ''),
      insertGr: a.insertGrains != null ? String(a.insertGrains) : (existing.insertGr || ''),
      collar: isKnownVal(a.collarModel) ? String(a.collarModel) : (existing.collar || ''),
      collarGr: a.collarGrains != null ? String(a.collarGrains) : (existing.collarGr || ''),
      point: isKnownVal(a.pointModel) ? String(a.pointModel) : (existing.point || ''),
      pointGr: a.pointGrains != null ? String(a.pointGrains) : (existing.pointGr || ''),
      notes: isKnownVal(a.notes) ? String(a.notes) : (existing.notes || '')
    };
  }

  function map3ZoneResponseToGtFields(resp, existing = {}) {
    const scan = resp && resp.scan ? resp.scan : null;
    if (!scan) return { ...existing };
    const sh = scan.shaft || {};
    const fl = scan.fletching || {};
    const nk = scan.nock || {};
    const fe = scan.front_end || {};
    const shaftName = [sh.brand, sh.model].filter(isKnownVal).join(' ').trim();
    const vaneName = [fl.vane_brand, fl.vane_model].filter(isKnownVal).join(' ').trim();
    const colors = Array.isArray(fl.colors) ? fl.colors.filter(isKnownVal).join(' / ') : '';
    const helicalRaw = String(fl.configuration || '').toLowerCase();
    const helical = helicalRaw.includes('right') ? 'Right' : helicalRaw.includes('left') ? 'Left' : helicalRaw.includes('straight') ? 'Straight' : '';
    const nockDesc = [nk.lighted === true ? 'Lighted' : '', nk.color, nk.style].filter(isKnownVal).join(' ').trim();
    const pointDesc = [fe.point_type, isKnownVal(fe.point_brand_guess) ? `(${fe.point_brand_guess}?)` : ''].filter(isKnownVal).join(' ').trim();
    const wrapDesc = fl.has_wrap === true ? (isKnownVal(fl.wrap_color) ? String(fl.wrap_color) : 'Yes') : (fl.has_wrap === false ? 'None' : '');
    return {
      shaft: shaftName || (existing.shaft || ''),
      spine: isKnownVal(sh.spine) ? String(sh.spine) : (existing.spine || ''),
      cutLength: existing.cutLength || '',
      totalWeight: existing.totalWeight || '',
      vane: vaneName || (existing.vane || ''),
      vaneCount: fl.vane_count === 3 || fl.vane_count === 4 ? String(fl.vane_count) : (existing.vaneCount || ''),
      helical: helical || (existing.helical || ''),
      colors: colors || (existing.colors || ''),
      wrap: wrapDesc || (existing.wrap || ''),
      nock: nockDesc || (existing.nock || ''),
      insert: isKnownVal(fe.component_type) ? String(fe.component_type) : (existing.insert || ''),
      insertGr: existing.insertGr || '',
      collar: fe.collar_visible === false ? 'None' : (existing.collar || ''),
      collarGr: existing.collarGr || '',
      point: pointDesc || (existing.point || ''),
      pointGr: existing.pointGr || '',
      notes: isKnownVal(fe.notes) ? String(fe.notes) : (existing.notes || '')
    };
  }

  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const res = String(reader.result || '');
        const idx = res.indexOf(',');
        resolve(idx >= 0 ? res.slice(idx + 1) : res);
      };
      reader.onerror = () => reject(new Error('Could not read photo data.'));
      reader.readAsDataURL(blob);
    });
  }

  function formatBytes(bytes) {
    const n = Number(bytes) || 0;
    if (n <= 0) return '0 B';
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
    return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  }

  function formatTimestamp(iso, full = false) {
    if (!iso) return 'Unknown time';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    try {
      if (full) {
        return new Intl.DateTimeFormat(undefined, {
          year: 'numeric',
          month: 'short',
          day: 'numeric',
          hour: 'numeric',
          minute: '2-digit',
          second: '2-digit'
        }).format(d);
      }
      return new Intl.DateTimeFormat(undefined, {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit'
      }).format(d);
    } catch {
      return d.toLocaleString();
    }
  }

  function shortId(id) {
    const s = String(id || '');
    if (s.length <= 12) return s;
    return `${s.slice(0, 8)}…`;
  }

  function stepLabelForFilename(filename) {
    if (STEP_LABELS[filename]) return STEP_LABELS[filename];
    return String(filename || '').replace(/\.[^.]+$/, '') || 'Photo';
  }

  function findManifestZone(manifest, filename) {
    if (!manifest || !Array.isArray(manifest.zones)) return null;
    return manifest.zones.find((z) => z && z.filename === filename) || null;
  }

  function extractExtraManifestFields(manifest) {
    if (!manifest || typeof manifest !== 'object') return [];
    const extras = [];
    for (const key of Object.keys(manifest)) {
      if (STANDARD_MANIFEST_KEYS.has(key)) continue;
      const val = manifest[key];
      if (val === null || val === undefined || val === '') continue;
      if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
        extras.push({ label: key, value: String(val) });
      }
    }
    return extras;
  }

  const pureApi = {
    formatBytes,
    formatTimestamp,
    shortId,
    stepLabelForFilename,
    findManifestZone,
    extractExtraManifestFields,
    mapSheetResponseToGtFields,
    map3ZoneResponseToGtFields
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = pureApi;
  }

  if (typeof document === 'undefined' || typeof window === 'undefined') {
    if (root) root.BKCaptures = pureApi;
    return;
  }

  let deps = null;
  let el = null;

  let samples = [];
  let loaded = false;
  let stale = true;
  let loading = false;
  let scope = 'self';
  let activeSample = null;
  let lastAiResult = null;
  let isMappingAi = false;
  let isSavingGt = false;
  let isDownloading = false;
  let isDeleting = false;
  let signedUrlCache = new Map(); // sampleKey -> { urls: { [path]: url }, expiresAt: ms }
  let lightboxPhotos = [];
  let lightboxIndex = 0;
  let benchmarkRunning = false;
  let benchmarkCancelled = false;
  let lastBenchmarkData = null;
  let wakeLockSentinel = null;
  let wakeLockActive = false;

  async function acquireWakeLock() {
    if (typeof navigator === 'undefined' || !navigator.wakeLock || typeof navigator.wakeLock.request !== 'function') {
      wakeLockActive = false;
      return false;
    }
    try {
      if (wakeLockSentinel) return true;
      const sentinel = await navigator.wakeLock.request('screen');
      wakeLockSentinel = sentinel;
      wakeLockActive = true;
      sentinel.addEventListener('release', () => {
        if (wakeLockSentinel === sentinel) {
          wakeLockSentinel = null;
          wakeLockActive = false;
        }
      });
      return true;
    } catch {
      wakeLockActive = false;
      return false;
    }
  }

  async function releaseWakeLock() {
    const s = wakeLockSentinel;
    wakeLockSentinel = null;
    wakeLockActive = false;
    if (s && typeof s.release === 'function') {
      try {
        await s.release();
      } catch {
        // noop
      }
    }
  }

  function cacheElements() {
    el = {
      tabCount: document.getElementById('captures-tab-count'),
      scopePill: document.getElementById('captures-scope-pill'),
      summary: document.getElementById('captures-summary'),
      btnOpenBenchmark: document.getElementById('btn-open-benchmark'),
      btnRefresh: document.getElementById('btn-captures-refresh'),
      benchmarkModal: document.getElementById('benchmark-modal'),
      benchmarkSubtitle: document.getElementById('benchmark-subtitle'),
      btnBenchmarkClose: document.getElementById('btn-benchmark-close'),
      chkBenchmarkPush: document.getElementById('chk-benchmark-push'),
      btnBenchmarkRun: document.getElementById('btn-benchmark-run'),
      btnBenchmarkFresh: document.getElementById('btn-benchmark-fresh'),
      btnBenchmarkLoadLast: document.getElementById('btn-benchmark-load-last'),
      btnBenchmarkCancel: document.getElementById('btn-benchmark-cancel'),
      btnBenchmarkDownload: document.getElementById('btn-benchmark-download'),
      benchmarkProgress: document.getElementById('benchmark-progress'),
      benchmarkProgressFill: document.getElementById('benchmark-progress-fill'),
      benchmarkProgressText: document.getElementById('benchmark-progress-text'),
      benchmarkChecklist: document.getElementById('benchmark-checklist'),
      benchmarkResults: document.getElementById('benchmark-results'),
      offlineBanner: document.getElementById('captures-offline-banner'),
      state: document.getElementById('captures-state'),
      grid: document.getElementById('captures-grid'),
      modal: document.getElementById('sample-modal'),
      modalTitle: document.getElementById('sample-modal-title'),
      modalSubtitle: document.getElementById('sample-modal-subtitle'),
      btnModalClose: document.getElementById('btn-sample-modal-close'),
      btnDownload: document.getElementById('btn-sample-download'),
      btnDelete: document.getElementById('btn-sample-delete'),
      modalMeta: document.getElementById('sample-modal-meta'),
      modalPhotosLoading: document.getElementById('sample-modal-photos-loading'),
      modalPhotos: document.getElementById('sample-modal-photos'),
      manifestDetails: document.getElementById('sample-manifest-details'),
      manifestPre: document.getElementById('sample-manifest-pre'),
      gtStatusPill: document.getElementById('gt-status-pill'),
      btnGtMapSheet: document.getElementById('btn-gt-map-sheet'),
      btnGtMapPhotos: document.getElementById('btn-gt-map-photos'),
      gtAiBanner: document.getElementById('gt-ai-banner'),
      gtForm: document.getElementById('gt-form'),
      btnGtSave: document.getElementById('btn-gt-save'),
      gtShaft: document.getElementById('gt-shaft'),
      gtSpine: document.getElementById('gt-spine'),
      gtCut: document.getElementById('gt-cut'),
      gtTotalWt: document.getElementById('gt-total-wt'),
      gtVane: document.getElementById('gt-vane'),
      gtVaneCount: document.getElementById('gt-vane-count'),
      gtHelical: document.getElementById('gt-helical'),
      gtColors: document.getElementById('gt-colors'),
      gtWrap: document.getElementById('gt-wrap'),
      gtNock: document.getElementById('gt-nock'),
      gtInsert: document.getElementById('gt-insert'),
      gtInsertGr: document.getElementById('gt-insert-gr'),
      gtCollar: document.getElementById('gt-collar'),
      gtCollarGr: document.getElementById('gt-collar-gr'),
      gtPoint: document.getElementById('gt-point'),
      gtPointGr: document.getElementById('gt-point-gr'),
      gtNotes: document.getElementById('gt-notes'),
      lightbox: document.getElementById('photo-lightbox'),
      lightboxCaption: document.getElementById('lightbox-caption'),
      lightboxOpenLink: document.getElementById('lightbox-open-link'),
      btnLightboxClose: document.getElementById('btn-lightbox-close'),
      btnLightboxPrev: document.getElementById('btn-lightbox-prev'),
      btnLightboxNext: document.getElementById('btn-lightbox-next'),
      lightboxImg: document.getElementById('lightbox-img'),
      lightboxMeta: document.getElementById('lightbox-meta')
    };
  }

  function isDeviceOffline() {
    return typeof navigator !== 'undefined' && navigator.onLine === false;
  }

  function makeSvgPlaceholder() {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '28');
    svg.setAttribute('height', '28');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.6');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');

    const rect = document.createElementNS(ns, 'rect');
    rect.setAttribute('x', '3');
    rect.setAttribute('y', '3');
    rect.setAttribute('width', '18');
    rect.setAttribute('height', '18');
    rect.setAttribute('rx', '3');
    svg.appendChild(rect);

    const circle = document.createElementNS(ns, 'circle');
    circle.setAttribute('cx', '8.5');
    circle.setAttribute('cy', '8.5');
    circle.setAttribute('r', '1.5');
    svg.appendChild(circle);

    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', 'm21 15-5-5L5 21');
    svg.appendChild(path);

    return svg;
  }

  function isAdminRole() {
    const auth = deps && deps.getAuthState ? deps.getAuthState() : null;
    const role = auth && auth.access && auth.access.role ? auth.access.role : '';
    return role === 'owner' || role === 'moderator';
  }

  function updateHeaderSummary() {
    if (!el) return;
    el.scopePill.textContent = scope === 'team' ? 'All Team' : 'My Uploads';
    if (el.btnOpenBenchmark) {
      el.btnOpenBenchmark.hidden = !isAdminRole();
    }
    const count = samples.length;
    el.summary.textContent = `${count} sample${count === 1 ? '' : 's'}`;
    if (loaded && count > 0) {
      el.tabCount.textContent = String(count);
      el.tabCount.hidden = false;
    } else if (loaded) {
      el.tabCount.hidden = true;
    }
  }

  function showStateMessage(title, detail, actionLabel, onAction) {
    el.state.textContent = '';
    el.grid.hidden = samples.length === 0;

    const card = document.createElement('div');
    card.className = 'captures-state-card';

    const h = document.createElement('p');
    h.className = 'captures-state-title';
    h.textContent = title;
    card.appendChild(h);

    if (detail) {
      const p = document.createElement('p');
      p.className = 'captures-state-detail';
      p.textContent = detail;
      card.appendChild(p);
    }

    if (actionLabel && typeof onAction === 'function') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-secondary';
      btn.textContent = actionLabel;
      btn.addEventListener('click', onAction);
      card.appendChild(btn);
    }

    el.state.appendChild(card);
    el.state.hidden = false;
  }

  function hideStateMessage() {
    el.state.hidden = true;
    el.state.textContent = '';
    el.grid.hidden = false;
  }

  function buildUploaderText(sample) {
    const auth = deps && deps.getAuthState ? deps.getAuthState() : null;
    const isSelf = Boolean(auth && auth.user && auth.user.id === sample.userId);
    const uploadedBy = sample.manifest && sample.manifest.uploadedBy ? sample.manifest.uploadedBy : null;
    const shopName = uploadedBy && typeof uploadedBy.shopName === 'string' ? uploadedBy.shopName.trim() : '';
    const role = uploadedBy && typeof uploadedBy.role === 'string' ? uploadedBy.role : '';
    return { isSelf, shopName, role };
  }

  function renderCards() {
    el.grid.textContent = '';
    updateHeaderSummary();

    if (samples.length === 0) {
      if (isDeviceOffline()) {
        showStateMessage(
          "You're offline",
          'Reconnect to view cloud captures.',
          'Retry',
          () => loadSamples()
        );
      } else {
        showStateMessage(
          'No captures yet',
          scope === 'team'
            ? 'Captured arrow samples uploaded by the team will appear here.'
            : 'Samples you capture and upload will appear here.',
          'Go to Capture',
          () => deps && deps.onSwitchToCapture && deps.onSwitchToCapture()
        );
      }
      return;
    }

    hideStateMessage();
    const frag = document.createDocumentFragment();

    for (const sample of samples) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'capture-card';
      card.setAttribute('aria-label', `Inspect ${sample.sampleId}`);
      card.addEventListener('click', () => openSampleModal(sample));

      const thumbWrap = document.createElement('div');
      thumbWrap.className = 'capture-card-thumb';

      if (sample.thumbnailUrl) {
        const img = document.createElement('img');
        img.src = sample.thumbnailUrl;
        img.alt = sample.sampleId;
        img.loading = 'lazy';
        img.decoding = 'async';
        img.addEventListener('error', () => {
          thumbWrap.classList.add('is-placeholder');
          if (img.parentNode === thumbWrap) thumbWrap.removeChild(img);
          thumbWrap.insertBefore(makeSvgPlaceholder(), thumbWrap.firstChild);
        });
        thumbWrap.appendChild(img);
      } else {
        thumbWrap.classList.add('is-placeholder');
        thumbWrap.appendChild(makeSvgPlaceholder());
      }

      const countBadge = document.createElement('span');
      countBadge.className = 'capture-card-count';
      countBadge.textContent = `${sample.photoCount} photo${sample.photoCount === 1 ? '' : 's'}`;
      thumbWrap.appendChild(countBadge);
      if (sample.hasGroundTruth) {
        const gtBadge = document.createElement('span');
        gtBadge.className = 'capture-card-gt';
        gtBadge.textContent = 'GT ✓';
        thumbWrap.appendChild(gtBadge);
      }
      card.appendChild(thumbWrap);

      const body = document.createElement('div');
      body.className = 'capture-card-body';

      const idEl = document.createElement('div');
      idEl.className = 'capture-card-id';
      idEl.textContent = sample.sampleId;
      body.appendChild(idEl);

      const metaRow = document.createElement('div');
      metaRow.className = 'capture-card-meta';
      const timeSpan = document.createElement('span');
      timeSpan.textContent = formatTimestamp(sample.timestamp);
      const sizeSpan = document.createElement('span');
      sizeSpan.textContent = formatBytes(sample.totalBytes);
      metaRow.appendChild(timeSpan);
      metaRow.appendChild(sizeSpan);
      body.appendChild(metaRow);

      const uploaderRow = document.createElement('div');
      uploaderRow.className = 'capture-card-uploader';
      const { isSelf, shopName, role } = buildUploaderText(sample);

      if (role && window.BKAuth) {
        const roleTag = document.createElement('span');
        roleTag.className = 'mini-role-badge';
        roleTag.textContent = window.BKAuth.formatRoleBadge(role);
        uploaderRow.appendChild(roleTag);
      }

      const labelSpan = document.createElement('span');
      labelSpan.className = 'capture-card-folder';
      labelSpan.title = sample.userId;
      const folderText = shopName || shortId(sample.userId);
      labelSpan.textContent = isSelf ? `${folderText} (You)` : folderText;
      uploaderRow.appendChild(labelSpan);
      body.appendChild(uploaderRow);

      if (sample.manifest && Array.isArray(sample.manifest.zones)) {
        const zonesRow = document.createElement('div');
        zonesRow.className = 'capture-card-zones';
        for (const zDef of STANDARD_ZONES) {
          const z = sample.manifest.zones.find((item) => item && (item.step === zDef.step || item.filename === zDef.filename));
          const pill = document.createElement('span');
          const status = z && z.status ? z.status : 'missing';
          pill.className = `zone-pill is-${status === 'captured' ? 'captured' : status === 'skipped' ? 'skipped' : 'missing'}`;
          pill.textContent = zDef.label;
          zonesRow.appendChild(pill);
        }
        body.appendChild(zonesRow);
      }

      card.appendChild(body);
      frag.appendChild(card);
    }

    el.grid.appendChild(frag);
  }

  function updateOfflineState(offline) {
    if (!el) return;
    const isOff = typeof offline === 'boolean' ? offline : isDeviceOffline();
    el.offlineBanner.hidden = !isOff || !loaded;
    el.btnRefresh.disabled = isOff || loading;

    if (isOff && !loaded) {
      el.grid.textContent = '';
      showStateMessage(
        "You're offline",
        'Reconnect to view cloud captures.',
        'Retry',
        () => loadSamples()
      );
    }
  }

  async function loadSamples() {
    if (loading) return;
    if (isDeviceOffline()) {
      updateOfflineState(true);
      if (loaded && deps && deps.showToast) {
        deps.showToast('Offline — reconnect to refresh', true);
      }
      return;
    }

    loading = true;
    el.btnRefresh.disabled = true;
    el.btnRefresh.classList.add('is-loading');

    if (!loaded) {
      el.grid.textContent = '';
      showStateMessage('Loading captures…', 'Fetching samples from Supabase Storage.');
    }

    try {
      const result = await window.BKAuth.listCapturedSamples();
      samples = Array.isArray(result && result.samples) ? result.samples : [];
      scope = result && result.scope ? result.scope : 'self';
      loaded = true;
      stale = false;
      renderCards();
      updateOfflineState(false);
    } catch (err) {
      if (err && (err.code === 'UNAUTHENTICATED' || err.code === 'FORBIDDEN')) {
        if (deps && deps.handleAuthError) await deps.handleAuthError(err);
        return;
      }
      if (err && err.code === 'OFFLINE') {
        updateOfflineState(true);
        if (loaded && deps && deps.showToast) {
          deps.showToast('Offline — reconnect to refresh', true);
        }
        return;
      }
      const msg = (err && err.message) ? err.message : 'Could not load captures.';
      if (!loaded) {
        showStateMessage('Could not load captures', msg, 'Retry', () => loadSamples());
      } else if (deps && deps.showToast) {
        deps.showToast(msg, true, 3400);
      }
    } finally {
      loading = false;
      el.btnRefresh.classList.remove('is-loading');
      el.btnRefresh.disabled = isDeviceOffline();
    }
  }

  function addMetaItem(container, label, value, monospace = false) {
    const item = document.createElement('div');
    item.className = 'meta-item';

    const k = document.createElement('span');
    k.className = 'meta-label';
    k.textContent = label;
    item.appendChild(k);

    const v = document.createElement('span');
    v.className = monospace ? 'meta-value is-mono' : 'meta-value';
    v.textContent = value;
    item.appendChild(v);

    container.appendChild(item);
  }

  function getCachedSignedUrls(sampleKey) {
    const entry = signedUrlCache.get(sampleKey);
    if (!entry) return null;
    if (Date.now() >= entry.expiresAt - 60000) {
      signedUrlCache.delete(sampleKey);
      return null;
    }
    return entry.urls;
  }

  function setCachedSignedUrls(sampleKey, urls, expiresInSec = 3600) {
    signedUrlCache.set(sampleKey, {
      urls,
      expiresAt: Date.now() + expiresInSec * 1000
    });
  }

  function renderModalPhotos(sample, urlMap) {
    el.modalPhotos.textContent = '';
    lightboxPhotos = [];

    if (!sample.imageFiles || sample.imageFiles.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'modal-photos-empty';
      empty.textContent = 'No photos in this sample.';
      el.modalPhotos.appendChild(empty);
      return;
    }

    const frag = document.createDocumentFragment();
    sample.imageFiles.forEach((file) => {
      const url = (urlMap && urlMap[file.path]) || (file.path === sample.thumbnailPath ? sample.thumbnailUrl : '') || '';
      const zone = findManifestZone(sample.manifest, file.name);
      const stepLabel = stepLabelForFilename(file.name);
      const dimText = zone && zone.width && zone.height ? `${zone.width}×${zone.height}` : '';
      const sourceText = zone && zone.source ? zone.source : '';
      const metaParts = [dimText, formatBytes(file.size), sourceText].filter(Boolean);
      const metaLine = metaParts.join(' · ');

      const photoIdx = lightboxPhotos.length;
      if (url) {
        lightboxPhotos.push({
          url,
          caption: `${stepLabel} · ${file.name}`,
          meta: metaLine,
          filename: file.name
        });
      }

      const tile = document.createElement('button');
      tile.type = 'button';
      tile.className = 'modal-photo-tile';
      tile.disabled = !url;
      tile.setAttribute('aria-label', `View ${stepLabel} full size`);
      if (url) {
        tile.addEventListener('click', () => openLightbox(photoIdx));
      }

      const imgWrap = document.createElement('div');
      imgWrap.className = 'modal-photo-frame';
      if (url) {
        const img = document.createElement('img');
        img.src = url;
        img.alt = `${sample.sampleId} ${stepLabel}`;
        img.loading = 'lazy';
        img.decoding = 'async';
        imgWrap.appendChild(img);
      } else {
        imgWrap.classList.add('is-placeholder');
        imgWrap.appendChild(makeSvgPlaceholder());
      }
      tile.appendChild(imgWrap);

      const cap = document.createElement('div');
      cap.className = 'modal-photo-caption';
      const titleSpan = document.createElement('span');
      titleSpan.className = 'modal-photo-title';
      titleSpan.textContent = stepLabel;
      cap.appendChild(titleSpan);

      if (metaLine) {
        const infoSpan = document.createElement('span');
        infoSpan.className = 'modal-photo-meta';
        infoSpan.textContent = metaLine;
        cap.appendChild(infoSpan);
      }
      tile.appendChild(cap);

      frag.appendChild(tile);
    });

    el.modalPhotos.appendChild(frag);
  }

  function readGtFormFields() {
    return {
      shaft: el.gtShaft.value.trim(),
      spine: el.gtSpine.value.trim(),
      cutLength: el.gtCut.value.trim(),
      totalWeight: el.gtTotalWt.value.trim(),
      vane: el.gtVane.value.trim(),
      vaneCount: el.gtVaneCount.value.trim(),
      helical: el.gtHelical.value.trim(),
      colors: el.gtColors.value.trim(),
      wrap: el.gtWrap.value.trim(),
      nock: el.gtNock.value.trim(),
      insert: el.gtInsert.value.trim(),
      insertGr: el.gtInsertGr.value.trim(),
      collar: el.gtCollar.value.trim(),
      collarGr: el.gtCollarGr.value.trim(),
      point: el.gtPoint.value.trim(),
      pointGr: el.gtPointGr.value.trim(),
      notes: el.gtNotes.value.trim()
    };
  }

  function writeGtFormFields(f = {}) {
    el.gtShaft.value = f.shaft || '';
    el.gtSpine.value = f.spine || '';
    el.gtCut.value = f.cutLength || '';
    el.gtTotalWt.value = f.totalWeight || '';
    el.gtVane.value = f.vane || '';
    el.gtVaneCount.value = f.vaneCount || '';
    el.gtHelical.value = f.helical || '';
    el.gtColors.value = f.colors || '';
    el.gtWrap.value = f.wrap || '';
    el.gtNock.value = f.nock || '';
    el.gtInsert.value = f.insert || '';
    el.gtInsertGr.value = f.insertGr || '';
    el.gtCollar.value = f.collar || '';
    el.gtCollarGr.value = f.collarGr || '';
    el.gtPoint.value = f.point || '';
    el.gtPointGr.value = f.pointGr || '';
    el.gtNotes.value = f.notes || '';
  }

  function showGtBanner(message, isWarn = false) {
    if (!el.gtAiBanner) return;
    el.gtAiBanner.textContent = message || '';
    el.gtAiBanner.classList.toggle('is-warn', Boolean(isWarn));
    el.gtAiBanner.hidden = !message;
  }

  function syncGtSectionForSample(sample) {
    lastAiResult = null;
    const isValid = Boolean(sample && sample.hasGroundTruth && sample.groundTruth);
    el.gtStatusPill.textContent = isValid ? 'Validated ✓' : 'Unvalidated';
    el.gtStatusPill.classList.toggle('is-valid', isValid);

    const hasSheetFile = Boolean(sample.imageFiles && sample.imageFiles.some((f) => f.name === 'sheet.jpg'));
    const hasZoneFile = Boolean(sample.imageFiles && sample.imageFiles.some((f) => ['rear.jpg', 'shaft_a.jpg', 'shaft_b.jpg', 'tip.jpg'].includes(f.name)));
    el.btnGtMapSheet.hidden = !hasSheetFile;
    el.btnGtMapPhotos.hidden = !hasZoneFile;
    el.btnGtMapSheet.disabled = isMappingAi || isDeviceOffline();
    el.btnGtMapPhotos.disabled = isMappingAi || isDeviceOffline();
    el.btnGtSave.disabled = isSavingGt || isDeviceOffline();

    const md = sample.manifest && sample.manifest.manualDetails ? sample.manifest.manualDetails : null;
    if (isValid && sample.groundTruth.verified) {
      writeGtFormFields(sample.groundTruth.verified);
      showGtBanner(`Validated ${formatTimestamp(sample.groundTruth.validatedAt, true)} (${sample.groundTruth.source || 'manual'}).`);
    } else if (md) {
      writeGtFormFields({
        shaft: md.shaft || '',
        cutLength: md.cutLength || '',
        totalWeight: md.totalWeight || '',
        vane: md.vane || '',
        vaneCount: md.vaneCount || '',
        helical: md.helical || '',
        colors: md.colors || '',
        wrap: md.wrap || '',
        nock: md.nock || '',
        insert: md.insert || '',
        collar: md.collar || '',
        point: md.point || '',
        notes: md.quickNote || ''
      });
      showGtBanner('Pre-filled from optional manual details captured on-site.');
    } else {
      writeGtFormFields({});
      showGtBanner('');
    }
  }

  async function handleMapFromSheet() {
    if (!activeSample || isMappingAi) return;
    if (isDeviceOffline()) {
      if (deps && deps.showToast) deps.showToast('Offline — reconnect to run AI mapping', true);
      return;
    }
    const sheetFile = (activeSample.imageFiles || []).find((f) => f.name === 'sheet.jpg');
    if (!sheetFile) return;

    const sample = activeSample;
    isMappingAi = true;
    el.btnGtMapSheet.disabled = true;
    el.btnGtMapPhotos.disabled = true;
    el.btnGtMapSheet.textContent = 'Mapping…';
    showGtBanner('Running AI build-sheet OCR…');

    try {
      const blob = await window.BKAuth.fetchStorageBlob(sheetFile.path);
      const imageBase64 = await blobToBase64(blob);
      const hint = sample.manifest && sample.manifest.manualDetails && sample.manifest.manualDetails.quickNote
        ? sample.manifest.manualDetails.quickNote
        : '';
      const resp = await window.BKAuth.callScanSpec({
        mode: 'arrow',
        imageBase64,
        mimeType: 'image/jpeg',
        hint
      });
      if (!activeSample || activeSample.key !== sample.key) return;
      lastAiResult = { mode: 'arrow', model: resp.model || '', response: resp };
      const mapped = mapSheetResponseToGtFields(resp, readGtFormFields());
      writeGtFormFields(mapped);
      const warns = Array.isArray(resp.warnings) && resp.warnings.length ? ` Warnings: ${resp.warnings.join(' · ')}` : '';
      const conf = resp.confidence ? `Confidence: ${resp.confidence}.` : '';
      const arrowCount = Array.isArray(resp.arrows) ? resp.arrows.length : 0;
      if (arrowCount > 0) {
        showGtBanner(`AI mapped build sheet (${resp.model || 'gemini'}). ${conf} Review fields below & tap Save.${warns}`);
      } else {
        showGtBanner(`AI did not detect structured arrow fields on sheet.${warns}`, true);
      }
    } catch (err) {
      if (err && (err.code === 'UNAUTHENTICATED' || err.code === 'FORBIDDEN')) {
        closeSampleModal();
        if (deps && deps.handleAuthError) await deps.handleAuthError(err);
        return;
      }
      showGtBanner((err && err.message) ? err.message : 'AI sheet mapping failed.', true);
    } finally {
      isMappingAi = false;
      el.btnGtMapSheet.textContent = '✨ Map from Sheet';
      el.btnGtMapSheet.disabled = isDeviceOffline();
      el.btnGtMapPhotos.disabled = isDeviceOffline();
    }
  }

  async function handleMapFromPhotos() {
    if (!activeSample || isMappingAi) return;
    if (isDeviceOffline()) {
      if (deps && deps.showToast) deps.showToast('Offline — reconnect to run AI mapping', true);
      return;
    }
    const zoneMap = [
      { filename: 'rear.jpg', zone: 'rear' },
      { filename: 'shaft_a.jpg', zone: 'shaft_a' },
      { filename: 'shaft_b.jpg', zone: 'shaft_b' },
      { filename: 'tip.jpg', zone: 'front' }
    ];
    const available = zoneMap
      .map((zm) => ({ zone: zm.zone, file: (activeSample.imageFiles || []).find((f) => f.name === zm.filename) }))
      .filter((x) => Boolean(x.file));
    if (!available.length) return;

    const sample = activeSample;
    isMappingAi = true;
    el.btnGtMapSheet.disabled = true;
    el.btnGtMapPhotos.disabled = true;
    el.btnGtMapPhotos.textContent = 'Scanning…';
    showGtBanner(`Scanning ${available.length} arrow photo${available.length === 1 ? '' : 's'}…`);

    try {
      const zones = [];
      for (const item of available) {
        const blob = await window.BKAuth.fetchStorageBlob(item.file.path);
        const imageBase64 = await blobToBase64(blob);
        zones.push({ zone: item.zone, mimeType: 'image/jpeg', imageBase64 });
      }
      const hint = sample.manifest && sample.manifest.manualDetails && sample.manifest.manualDetails.quickNote
        ? sample.manifest.manualDetails.quickNote
        : '';
      const resp = await window.BKAuth.callScanSpec({
        mode: 'arrow_3zone',
        zones,
        hint
      });
      if (!activeSample || activeSample.key !== sample.key) return;
      lastAiResult = { mode: 'arrow_3zone', model: resp.model || '', response: resp };
      const mapped = map3ZoneResponseToGtFields(resp, readGtFormFields());
      writeGtFormFields(mapped);
      const warns = Array.isArray(resp.warnings) && resp.warnings.length ? ` Warnings: ${resp.warnings.join(' · ')}` : '';
      showGtBanner(`AI scanned ${zones.length} zone photo${zones.length === 1 ? '' : 's'} (${resp.model || 'gemini'}). Review & tap Save.${warns}`);
    } catch (err) {
      if (err && (err.code === 'UNAUTHENTICATED' || err.code === 'FORBIDDEN')) {
        closeSampleModal();
        if (deps && deps.handleAuthError) await deps.handleAuthError(err);
        return;
      }
      showGtBanner((err && err.message) ? err.message : 'AI photo scan failed.', true);
    } finally {
      isMappingAi = false;
      el.btnGtMapPhotos.textContent = '✨ Map from Photos';
      el.btnGtMapSheet.disabled = isDeviceOffline();
      el.btnGtMapPhotos.disabled = isDeviceOffline();
    }
  }

  async function handleGtSave(event) {
    event.preventDefault();
    if (!activeSample || isSavingGt) return;
    if (isDeviceOffline()) {
      if (deps && deps.showToast) deps.showToast('Offline — reconnect to save ground truth', true);
      return;
    }
    const sample = activeSample;
    const auth = deps && deps.getAuthState ? deps.getAuthState() : null;
    const verified = readGtFormFields();
    const gtPayload = {
      schemaVersion: 1,
      sampleId: sample.sampleId,
      validatedAt: new Date().toISOString(),
      validatedBy: auth && auth.user ? auth.user.id : null,
      source: lastAiResult
        ? lastAiResult.mode
        : (sample.manifest && sample.manifest.groundTruthSource ? sample.manifest.groundTruthSource : 'manual'),
      verified,
      aiMapping: lastAiResult || (sample.groundTruth && sample.groundTruth.aiMapping ? sample.groundTruth.aiMapping : null)
    };

    isSavingGt = true;
    el.btnGtSave.disabled = true;
    el.btnGtSave.textContent = 'Saving…';

    try {
      const saved = await window.BKAuth.saveSampleJson(
        sample.userId,
        sample.sampleId,
        'ground_truth.json',
        gtPayload
      );
      sample.hasGroundTruth = true;
      sample.groundTruth = gtPayload;
      if (!sample.files.some((f) => f.name === 'ground_truth.json')) {
        sample.files.push({
          name: 'ground_truth.json',
          path: saved.path,
          size: saved.bytes || 0,
          mimetype: 'application/json',
          createdAt: gtPayload.validatedAt,
          updatedAt: gtPayload.validatedAt,
          isImage: false
        });
      }
      el.gtStatusPill.textContent = 'Validated ✓';
      el.gtStatusPill.classList.add('is-valid');
      showGtBanner(`Validated ${formatTimestamp(gtPayload.validatedAt, true)} (${gtPayload.source}).`);
      renderCards();
      if (deps && deps.showToast) deps.showToast('Saved validated ground_truth.json');
    } catch (err) {
      if (err && (err.code === 'UNAUTHENTICATED' || err.code === 'FORBIDDEN')) {
        closeSampleModal();
        if (deps && deps.handleAuthError) await deps.handleAuthError(err);
        return;
      }
      showGtBanner((err && err.message) ? err.message : 'Could not save ground_truth.json.', true);
    } finally {
      isSavingGt = false;
      el.btnGtSave.textContent = 'Save Validated Ground Truth';
      el.btnGtSave.disabled = isDeviceOffline();
    }
  }

  async function openSampleModal(sample) {
    activeSample = sample;
    el.modalTitle.textContent = sample.sampleId;

    const { isSelf, shopName, role } = buildUploaderText(sample);
    const subtitleParts = [formatTimestamp(sample.timestamp, true)];
    if (shopName) subtitleParts.push(shopName);
    if (role && window.BKAuth) subtitleParts.push(window.BKAuth.formatRoleBadge(role));
    el.modalSubtitle.textContent = subtitleParts.join(' · ');

    el.modalMeta.textContent = '';
    addMetaItem(el.modalMeta, 'Folder / User ID', isSelf ? `${sample.userId} (You)` : sample.userId, true);
    addMetaItem(el.modalMeta, 'Photos', `${sample.photoCount} photo${sample.photoCount === 1 ? '' : 's'} · ${formatBytes(sample.totalBytes)}`);

    if (sample.manifest) {
      if (sample.manifest.schemaVersion !== undefined) {
        addMetaItem(el.modalMeta, 'Schema', `v${sample.manifest.schemaVersion}`);
      }
      if (shopName) {
        addMetaItem(el.modalMeta, 'Shop', shopName);
      }
      if (role && window.BKAuth) {
        addMetaItem(el.modalMeta, 'Role', window.BKAuth.formatRoleBadge(role));
      }
      const extras = extractExtraManifestFields(sample.manifest);
      for (const extra of extras) {
        addMetaItem(el.modalMeta, extra.label, extra.value);
      }
      el.manifestDetails.hidden = false;
      el.manifestDetails.open = false;
      el.manifestPre.textContent = JSON.stringify(sample.manifest, null, 2);
    } else {
      el.manifestDetails.hidden = true;
      el.manifestPre.textContent = '';
    }

    el.btnDownload.disabled = isDownloading || isDeviceOffline();
    el.btnDownload.textContent = 'Download .zip';
    el.btnDelete.disabled = isDeleting || isDeviceOffline();
    syncGtSectionForSample(sample);
    el.modal.hidden = false;

    const cached = getCachedSignedUrls(sample.key);
    if (cached) {
      el.modalPhotosLoading.hidden = true;
      renderModalPhotos(sample, cached);
      return;
    }

    if (isDeviceOffline()) {
      el.modalPhotosLoading.hidden = false;
      el.modalPhotosLoading.textContent = 'Offline — reconnect to load full-size photos.';
      renderModalPhotos(sample, null);
      return;
    }

    el.modalPhotosLoading.hidden = false;
    el.modalPhotosLoading.textContent = 'Loading full-size photos…';
    renderModalPhotos(sample, null);

    try {
      const paths = sample.imageFiles.map((f) => f.path);
      const urlMap = await window.BKAuth.createSignedUrls(paths, 3600);
      setCachedSignedUrls(sample.key, urlMap, 3600);
      if (activeSample && activeSample.key === sample.key) {
        el.modalPhotosLoading.hidden = true;
        renderModalPhotos(sample, urlMap);
      }
    } catch (err) {
      if (err && (err.code === 'UNAUTHENTICATED' || err.code === 'FORBIDDEN')) {
        closeSampleModal();
        if (deps && deps.handleAuthError) await deps.handleAuthError(err);
        return;
      }
      if (activeSample && activeSample.key === sample.key) {
        el.modalPhotosLoading.hidden = false;
        el.modalPhotosLoading.textContent = (err && err.message) ? err.message : 'Could not load signed photo URLs.';
      }
    }
  }

  function closeSampleModal() {
    activeSample = null;
    el.modal.hidden = true;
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

  async function handleDownloadSample() {
    if (!activeSample || isDownloading) return;
    if (isDeviceOffline()) {
      if (deps && deps.showToast) deps.showToast('Offline — reconnect to download sample', true);
      return;
    }

    const sample = activeSample;
    isDownloading = true;
    el.btnDownload.disabled = true;

    try {
      const entries = [];
      const total = sample.files.length;
      for (let i = 0; i < total; i++) {
        const file = sample.files[i];
        el.btnDownload.textContent = `Downloading ${i + 1}/${total}…`;
        const blob = await window.BKAuth.fetchStorageBlob(file.path);
        entries.push({ name: file.name, data: blob });
      }
      const zipBlob = await window.BKZip.createZipBlob(entries);
      triggerBlobDownload(zipBlob, `${sample.sampleId}.zip`);
      if (deps && deps.showToast) deps.showToast(`Downloaded ${sample.sampleId}.zip`);
    } catch (err) {
      if (err && (err.code === 'UNAUTHENTICATED' || err.code === 'FORBIDDEN')) {
        closeSampleModal();
        if (deps && deps.handleAuthError) await deps.handleAuthError(err);
        return;
      }
      if (deps && deps.showToast) {
        deps.showToast((err && err.message) ? err.message : 'Download failed', true, 3400);
      }
    } finally {
      isDownloading = false;
      if (activeSample && activeSample.key === sample.key) {
        el.btnDownload.disabled = isDeviceOffline();
        el.btnDownload.textContent = 'Download .zip';
      }
    }
  }

  function handleDeleteSample() {
    if (!activeSample || isDeleting) return;
    if (isDeviceOffline()) {
      if (deps && deps.showToast) deps.showToast('Offline — reconnect to delete sample', true);
      return;
    }

    const sample = activeSample;
    const fileCount = sample.files.length;

    deps.showConfirm({
      title: `Delete ${sample.sampleId}?`,
      body: `This permanently removes ${fileCount} file${fileCount === 1 ? '' : 's'} from cloud storage. This cannot be undone.`,
      confirmLabel: 'Delete Sample',
      danger: true,
      onConfirm: async () => {
        isDeleting = true;
        el.btnDelete.disabled = true;
        el.btnDelete.textContent = 'Deleting…';
        try {
          await window.BKAuth.deleteSampleFolder(
            sample.userId,
            sample.sampleId,
            sample.files.map((f) => f.path)
          );
          samples = samples.filter((s) => s.key !== sample.key);
          signedUrlCache.delete(sample.key);
          closeSampleModal();
          renderCards();
          if (deps && deps.showToast) deps.showToast(`Deleted ${sample.sampleId}`);
        } catch (err) {
          if (err && (err.code === 'UNAUTHENTICATED' || err.code === 'FORBIDDEN')) {
            closeSampleModal();
            if (deps && deps.handleAuthError) await deps.handleAuthError(err);
            return;
          }
          if (deps && deps.showToast) {
            deps.showToast((err && err.message) ? err.message : 'Delete failed', true, 3600);
          }
        } finally {
          isDeleting = false;
          el.btnDelete.textContent = 'Delete';
          el.btnDelete.disabled = isDeviceOffline();
        }
      }
    });
  }

  function renderLightbox() {
    const item = lightboxPhotos[lightboxIndex];
    if (!item) return;
    el.lightboxImg.src = item.url;
    el.lightboxImg.alt = item.caption;
    el.lightboxCaption.textContent = `${item.caption} (${lightboxIndex + 1}/${lightboxPhotos.length})`;
    el.lightboxMeta.textContent = item.meta || '';
    el.lightboxOpenLink.href = item.url;

    const multi = lightboxPhotos.length > 1;
    el.btnLightboxPrev.hidden = !multi;
    el.btnLightboxNext.hidden = !multi;
  }

  function openLightbox(index) {
    if (!lightboxPhotos.length) return;
    lightboxIndex = Math.max(0, Math.min(lightboxPhotos.length - 1, index));
    renderLightbox();
    el.lightbox.hidden = false;
  }

  function closeLightbox() {
    el.lightbox.hidden = true;
    el.lightboxImg.removeAttribute('src');
  }

  function stepLightbox(delta) {
    if (lightboxPhotos.length <= 1) return;
    lightboxIndex = (lightboxIndex + delta + lightboxPhotos.length) % lightboxPhotos.length;
    renderLightbox();
  }

  const BENCHMARK_CHECKPOINT_KEY = 'bk_benchmark_checkpoint_v1';

  function readBenchmarkCheckpoint() {
    try {
      const raw = localStorage.getItem(BENCHMARK_CHECKPOINT_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.sampleResults)) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  function writeBenchmarkCheckpoint(cp) {
    try {
      if (!cp) localStorage.removeItem(BENCHMARK_CHECKPOINT_KEY);
      else localStorage.setItem(BENCHMARK_CHECKPOINT_KEY, JSON.stringify(cp));
    } catch {
      // Ignore storage quota errors
    }
  }

  async function resizeBlobToBase64(blob, maxEdge = 1024, quality = 0.82) {
    let drawable = null;
    try {
      if (typeof createImageBitmap === 'function') {
        try {
          drawable = await createImageBitmap(blob, { imageOrientation: 'from-image' });
        } catch {
          drawable = null;
        }
      }
      if (!drawable) {
        drawable = await new Promise((resolve, reject) => {
          const url = URL.createObjectURL(blob);
          const img = new Image();
          img.onload = () => {
            URL.revokeObjectURL(url);
            resolve(img);
          };
          img.onerror = () => {
            URL.revokeObjectURL(url);
            reject(new Error('Image decode failed'));
          };
          img.src = url;
        });
      }
      const srcW = drawable.width || drawable.naturalWidth;
      const srcH = drawable.height || drawable.naturalHeight;
      const longEdge = Math.max(srcW, srcH);
      const scale = longEdge > maxEdge ? maxEdge / longEdge : 1;
      const outW = Math.max(1, Math.round(srcW * scale));
      const outH = Math.max(1, Math.round(srcH * scale));
      const canvas = document.createElement('canvas');
      canvas.width = outW;
      canvas.height = outH;
      canvas.getContext('2d').drawImage(drawable, 0, 0, outW, outH);
      const dataUrl = canvas.toDataURL('image/jpeg', quality);
      const idx = dataUrl.indexOf(',');
      return idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl;
    } catch {
      return await blobToBase64(blob);
    } finally {
      if (drawable && typeof drawable.close === 'function') {
        try { drawable.close(); } catch { /* noop */ }
      }
    }
  }

  function isRetryableError(err) {
    if (!err) return false;
    if (err.code === 'NETWORK') return true;
    const s = Number(err.status);
    return s === 502 || s === 503 || s === 504 || s === 524;
  }

  function renderBenchmarkChecklist(targets, statusMap) {
    if (!el || !el.benchmarkChecklist) return;
    el.benchmarkChecklist.textContent = '';
    if (!Array.isArray(targets) || targets.length === 0) {
      el.benchmarkChecklist.hidden = true;
      return;
    }
    const frag = document.createDocumentFragment();
    for (const sample of targets) {
      const st = (statusMap && statusMap[sample.sampleId]) || { state: 'pending' };
      const pill = document.createElement('div');
      pill.className = `bm-check-pill is-${st.state}`;
      const icon = st.state === 'done' ? '✓' : st.state === 'running' ? '⏳' : st.state === 'failed' ? '✗' : '○';
      const short = String(sample.sampleId || '').replace(/^SHOP-\d{8}-/, '#');
      pill.textContent = `${icon} ${short}`;
      pill.title = st.error ? `${sample.sampleId}: ${st.error}` : `${sample.sampleId} (${st.state})`;
      frag.appendChild(pill);
    }
    el.benchmarkChecklist.appendChild(frag);
    el.benchmarkChecklist.hidden = false;
  }

  function getValidatedSamples() {
    return samples.filter((s) => s && s.hasGroundTruth && s.groundTruth && s.groundTruth.verified);
  }

  function updateBenchmarkSubtitle() {
    if (!el || !el.benchmarkSubtitle) return;
    const validated = getValidatedSamples();
    const cp = readBenchmarkCheckpoint();
    const doneSet = new Set((cp && Array.isArray(cp.sampleResults) ? cp.sampleResults : []).map((r) => r.sampleId));
    const remaining = validated.filter((s) => !doneSet.has(s.sampleId)).length;
    const hasPartial = Boolean(cp && doneSet.size > 0 && remaining > 0);

    el.benchmarkSubtitle.textContent = hasPartial
      ? `${doneSet.size}/${validated.length} done · ${remaining} remaining (checkpoint saved)`
      : `${validated.length} validated sample${validated.length === 1 ? '' : 's'} ready`;

    el.btnBenchmarkRun.textContent = hasPartial ? `Resume / Retry Failed (${remaining} left)` : 'Run Benchmark';
    el.btnBenchmarkRun.disabled = benchmarkRunning || validated.length === 0 || isDeviceOffline();
    if (el.btnBenchmarkFresh) {
      el.btnBenchmarkFresh.hidden = !hasPartial || benchmarkRunning;
      el.btnBenchmarkFresh.disabled = benchmarkRunning || isDeviceOffline();
    }
    el.btnBenchmarkLoadLast.disabled = benchmarkRunning || isDeviceOffline();
  }

  function openBenchmarkModal() {
    if (!isAdminRole()) return;
    updateBenchmarkSubtitle();
    const cp = readBenchmarkCheckpoint();
    const validated = getValidatedSamples();
    if (cp && Array.isArray(cp.sampleResults) && cp.sampleResults.length > 0) {
      const statusMap = {};
      cp.sampleResults.forEach((r) => { statusMap[r.sampleId] = { state: 'done' }; });
      if (cp.failedMap && typeof cp.failedMap === 'object') {
        Object.entries(cp.failedMap).forEach(([id, err]) => {
          if (!statusMap[id]) statusMap[id] = { state: 'failed', error: String(err || '') };
        });
      }
      renderBenchmarkChecklist(validated, statusMap);
    }
    el.benchmarkModal.hidden = false;
  }

  function closeBenchmarkModal() {
    if (benchmarkRunning) {
      benchmarkCancelled = true;
    }
    el.benchmarkModal.hidden = true;
  }

  function renderBenchmarkResults(data) {
    if (!el || !el.benchmarkResults) return;
    el.benchmarkResults.textContent = '';
    if (!data || !data.summary) {
      el.benchmarkResults.hidden = true;
      el.btnBenchmarkDownload.hidden = true;
      return;
    }

    lastBenchmarkData = data;
    el.btnBenchmarkDownload.hidden = false;
    el.benchmarkResults.hidden = false;

    const s = data.summary;
    const pushedCount = Number(data.pushed_aliases_count ?? data.pushedAliasesCount ?? 0);

    // 1. KPI Grid
    const kpiGrid = document.createElement('div');
    kpiGrid.className = 'bm-kpi-grid';
    const addKpi = (label, val, sub, cls = '') => {
      const card = document.createElement('div');
      card.className = `bm-kpi-card${cls ? ' ' + cls : ''}`;
      const l = document.createElement('span');
      l.className = 'bm-kpi-label';
      l.textContent = label;
      const v = document.createElement('span');
      v.className = 'bm-kpi-val';
      v.textContent = val;
      const sb = document.createElement('span');
      sb.className = 'bm-kpi-sub';
      sb.textContent = sub;
      card.appendChild(l);
      card.appendChild(v);
      card.appendChild(sb);
      kpiGrid.appendChild(card);
    };

    addKpi(
      'Overall Accuracy',
      s.overallAccuracyPct !== null && s.overallAccuracyPct !== undefined ? `${s.overallAccuracyPct}%` : '—',
      `${s.totalPassed || 0}/${s.totalPresent || 0} present fields`,
      'is-accent'
    );
    addKpi('Samples', String(s.sampleCount || 0), `${s.totalPartial || 0} partial · ${s.totalFailed || 0} fail`);
    addKpi(
      'Hallucinations',
      String(s.totalHallucinated || 0),
      `${s.totalNotPresent || 0} blank GT fields`,
      (s.totalHallucinated || 0) > 0 ? 'is-warn' : ''
    );
    addKpi('Aliases Pushed', String(pushedCount), 'Verified GT → live DB');
    el.benchmarkResults.appendChild(kpiGrid);

    // 2. Per-Field Breakdown
    if (s.perField && window.BKBenchmark) {
      const sec = document.createElement('div');
      sec.className = 'bm-section';
      const title = document.createElement('h3');
      title.className = 'bm-section-title';
      title.textContent = 'Field Accuracy (Blank GT Excluded)';
      sec.appendChild(title);

      const grid = document.createElement('div');
      grid.className = 'bm-field-grid';
      for (const f of window.BKBenchmark.BENCH_FIELDS) {
        const st = s.perField[f];
        if (!st) continue;
        const row = document.createElement('div');
        row.className = 'bm-field-row';
        const top = document.createElement('div');
        top.className = 'bm-field-top';
        const name = document.createElement('span');
        name.className = 'bm-field-name';
        name.textContent = st.label || f;
        const pct = document.createElement('span');
        pct.className = 'bm-field-pct';
        if (st.accuracyPct === null || st.accuracyPct === undefined) {
          pct.textContent = '—';
          pct.classList.add('is-na');
        } else {
          pct.textContent = `${st.accuracyPct}%`;
          if (st.accuracyPct < 50) pct.classList.add('is-low');
          else if (st.accuracyPct < 80) pct.classList.add('is-mid');
        }
        top.appendChild(name);
        top.appendChild(pct);

        const sub = document.createElement('span');
        sub.className = 'bm-field-sub';
        const parts = [`${st.passed}/${st.present} pass`];
        if (st.partial > 0) parts.push(`${st.partial} part`);
        if (st.hallucinated > 0) parts.push(`${st.hallucinated} halluc.`);
        sub.textContent = parts.join(' · ');

        row.appendChild(top);
        row.appendChild(sub);
        grid.appendChild(row);
      }
      sec.appendChild(grid);
      el.benchmarkResults.appendChild(sec);
    }

    // 3. Missing Catalog Parts
    if (Array.isArray(s.missingCatalogParts) && s.missingCatalogParts.length > 0) {
      const sec = document.createElement('div');
      sec.className = 'bm-section';
      const title = document.createElement('h3');
      title.className = 'bm-section-title';
      title.textContent = `Missing Catalog Parts (${s.missingCatalogParts.length})`;
      sec.appendChild(title);

      const ul = document.createElement('ul');
      ul.className = 'bm-list';
      for (const mp of s.missingCatalogParts) {
        const li = document.createElement('li');
        li.textContent = `[${mp.category}] ${mp.name} (${(mp.sampleIds || []).join(', ')})`;
        ul.appendChild(li);
      }
      sec.appendChild(ul);
      el.benchmarkResults.appendChild(sec);
    }

    // 4. Per-Arrow Cards
    const sampleResults = Array.isArray(data.results) ? data.results : [];
    if (sampleResults.length > 0 && window.BKBenchmark) {
      const sec = document.createElement('div');
      sec.className = 'bm-section';
      const title = document.createElement('h3');
      title.className = 'bm-section-title';
      title.textContent = `Per-Arrow Results (${sampleResults.length})`;
      sec.appendChild(title);

      const list = document.createElement('div');
      list.className = 'bm-sample-list';
      for (const r of sampleResults) {
        const details = document.createElement('details');
        details.className = 'bm-sample-card';

        let passN = 0;
        let presN = 0;
        let halN = 0;
        for (const f of window.BKBenchmark.BENCH_FIELDS) {
          const fr = r.fields && r.fields[f];
          if (!fr) continue;
          if (fr.status === 'not_present') {
            if (fr.hallucinated) halN++;
          } else {
            presN++;
            if (fr.status === 'pass') passN++;
          }
        }

        const sum = document.createElement('summary');
        const idSpan = document.createElement('span');
        idSpan.textContent = r.sampleId;
        const scoreSpan = document.createElement('span');
        scoreSpan.textContent = `${passN}/${presN} pass${halN > 0 ? ` · ${halN} halluc.` : ''}`;
        sum.appendChild(idSpan);
        sum.appendChild(scoreSpan);
        details.appendChild(sum);

        const body = document.createElement('div');
        body.className = 'bm-sample-body';
        for (const f of window.BKBenchmark.BENCH_FIELDS) {
          const fr = r.fields && r.fields[f];
          if (!fr) continue;
          if (fr.status === 'not_present' && !fr.hallucinated) continue;
          const row = document.createElement('div');
          row.className = 'bm-diff-row';
          if (fr.status === 'not_present' && fr.hallucinated) row.classList.add('is-hallucinated');
          else row.classList.add(`is-${fr.status}`);

          const fName = document.createElement('strong');
          fName.textContent = window.BKBenchmark.FIELD_LABELS[f] || f;
          const gtEl = document.createElement('span');
          gtEl.textContent = fr.status === 'not_present' ? 'GT: (blank)' : `GT: ${fr.gt}`;
          const aiEl = document.createElement('span');
          aiEl.textContent = fr.status === 'not_present'
            ? `AI halluc.: ${fr.ai}`
            : `AI: ${fr.ai || '—'}`;
          row.appendChild(fName);
          row.appendChild(gtEl);
          row.appendChild(aiEl);
          body.appendChild(row);
        }
        details.appendChild(body);
        list.appendChild(details);
      }
      sec.appendChild(list);
      el.benchmarkResults.appendChild(sec);
    }
  }

  async function handleRunBenchmark(forceFresh = false) {
    if (benchmarkRunning || !isAdminRole() || !window.BKBenchmark) return;
    if (isDeviceOffline()) {
      if (deps && deps.showToast) deps.showToast('Offline — reconnect to run benchmark', true);
      return;
    }

    const targets = getValidatedSamples();
    if (targets.length === 0) {
      if (deps && deps.showToast) deps.showToast('No validated samples found', true);
      return;
    }

    if (forceFresh) {
      writeBenchmarkCheckpoint(null);
    }
    const existingCp = forceFresh ? null : readBenchmarkCheckpoint();
    const resultsById = new Map();
    if (existingCp && Array.isArray(existingCp.sampleResults)) {
      existingCp.sampleResults.forEach((r) => {
        if (r && r.sampleId) resultsById.set(r.sampleId, r);
      });
    }
    const failedMap = {};
    const statusMap = {};
    targets.forEach((t) => {
      statusMap[t.sampleId] = resultsById.has(t.sampleId) ? { state: 'done' } : { state: 'pending' };
    });

    benchmarkRunning = true;
    benchmarkCancelled = false;
    await acquireWakeLock();
    el.btnBenchmarkRun.disabled = true;
    if (el.btnBenchmarkFresh) el.btnBenchmarkFresh.hidden = true;
    el.btnBenchmarkLoadLast.disabled = true;
    el.btnBenchmarkCancel.hidden = false;
    el.benchmarkProgress.hidden = false;
    el.benchmarkProgressFill.style.width = `${Math.round((resultsById.size / targets.length) * 100)}%`;
    el.benchmarkProgressText.textContent = 'Loading master catalog…';
    renderBenchmarkChecklist(targets, statusMap);

    const persistCp = () => {
      writeBenchmarkCheckpoint({
        updatedAt: new Date().toISOString(),
        sampleResults: Array.from(resultsById.values()),
        failedMap
      });
    };

    try {
      const catalogPool = await window.BKAuth.fetchMasterCatalog();
      const zoneMap = [
        { filename: 'rear.jpg', zone: 'rear' },
        { filename: 'shaft_a.jpg', zone: 'shaft_a' },
        { filename: 'shaft_b.jpg', zone: 'shaft_b' },
        { filename: 'tip.jpg', zone: 'front' }
      ];

      let authError = null;
      for (let i = 0; i < targets.length; i++) {
        if (benchmarkCancelled) break;
        const sample = targets[i];
        if (resultsById.has(sample.sampleId)) continue;

        statusMap[sample.sampleId] = { state: 'running' };
        renderBenchmarkChecklist(targets, statusMap);
        el.benchmarkProgressFill.style.width = `${Math.round((resultsById.size / targets.length) * 100)}%`;
        el.benchmarkProgressText.textContent = `Scanning ${resultsById.size + 1} / ${targets.length}: ${sample.sampleId}${wakeLockActive ? ' · Screen awake' : ''}`;

        // Strictly NEVER include sheet.jpg
        const available = zoneMap
          .map((zm) => ({ zone: zm.zone, file: (sample.imageFiles || []).find((f) => f.name === zm.filename) }))
          .filter((x) => Boolean(x.file));
        if (!available.length) {
          statusMap[sample.sampleId] = { state: 'failed', error: 'No zone photos' };
          failedMap[sample.sampleId] = 'No zone photos';
          persistCp();
          renderBenchmarkChecklist(targets, statusMap);
          continue;
        }

        let succeeded = false;
        let lastErr = null;
        for (let attempt = 0; attempt < 2 && !succeeded && !benchmarkCancelled; attempt++) {
          try {
            if (attempt > 0) {
              el.benchmarkProgressText.textContent = `Retrying ${sample.sampleId} (attempt 2/2)…`;
              await new Promise((r) => setTimeout(r, 1500));
            }
            const zones = [];
            for (const item of available) {
              const blob = await window.BKAuth.fetchStorageBlob(item.file.path);
              const imageBase64 = await resizeBlobToBase64(blob, 1024, 0.82);
              zones.push({ zone: item.zone, mimeType: 'image/jpeg', imageBase64 });
            }
            const aiResp = await window.BKAuth.callScanSpec({
              mode: 'arrow_3zone',
              zones
            });
            const evalResult = window.BKBenchmark.evaluateSample(sample, aiResp, catalogPool);
            resultsById.set(sample.sampleId, evalResult);
            delete failedMap[sample.sampleId];
            statusMap[sample.sampleId] = { state: 'done' };
            succeeded = true;
            persistCp();
            renderBenchmarkChecklist(targets, statusMap);
          } catch (err) {
            if (err && (err.code === 'UNAUTHENTICATED' || err.code === 'FORBIDDEN')) {
              authError = err;
              break;
            }
            lastErr = err;
            if (attempt === 0 && isRetryableError(err)) continue;
            break;
          }
        }

        if (authError) throw authError;
        if (!succeeded && !benchmarkCancelled) {
          const msg = (lastErr && lastErr.message) ? lastErr.message : 'Scan failed';
          failedMap[sample.sampleId] = msg;
          statusMap[sample.sampleId] = { state: 'failed', error: msg };
          persistCp();
          renderBenchmarkChecklist(targets, statusMap);
        }
      }

      const sampleResults = targets
        .map((t) => resultsById.get(t.sampleId))
        .filter(Boolean);
      const failedCount = targets.length - sampleResults.length;
      const summary = window.BKBenchmark.summarizeBenchmark(sampleResults);

      const allCandidateAliases = [];
      sampleResults.forEach((r) => {
        if (Array.isArray(r.candidateAliases)) {
          r.candidateAliases.forEach((a) => allCandidateAliases.push(a));
        }
      });

      const auth = deps && deps.getAuthState ? deps.getAuthState() : null;
      const userId = auth && auth.user ? auth.user.id : null;
      const appBuild = (window.BKCaptureCore && window.BKCaptureCore.APP_BUILD) || '';

      if (failedCount === 0 && !benchmarkCancelled && sampleResults.length > 0) {
        el.benchmarkProgressFill.style.width = '100%';
        let pushedCount = 0;
        if (el.chkBenchmarkPush.checked && allCandidateAliases.length > 0) {
          el.benchmarkProgressText.textContent = 'Pushing verified aliases to scan_learned_aliases…';
          const existing = await window.BKAuth.fetchExistingGtCorrections();
          const freshRows = window.BKBenchmark.filterNewCorrectionRows(allCandidateAliases, existing);
          if (userId && freshRows.length > 0) {
            const insertRows = freshRows.map((r) => ({ ...r, user_id: userId }));
            const res = await window.BKAuth.insertScanCorrections(insertRows);
            pushedCount = res.inserted || 0;
          }
        }
        const runPayload = {
          run_by: userId,
          app_build: appBuild,
          sample_count: sampleResults.length,
          pushed_aliases_count: pushedCount,
          summary,
          results: sampleResults
        };
        if (userId) {
          el.benchmarkProgressText.textContent = 'Saving benchmark run to Supabase…';
          const saved = await window.BKAuth.saveBenchmarkRun(runPayload);
          renderBenchmarkResults(saved || runPayload);
        } else {
          renderBenchmarkResults(runPayload);
        }
        writeBenchmarkCheckpoint(null);
        el.benchmarkProgressText.textContent = `Done — ${sampleResults.length}/${targets.length} scored · ${pushedCount} new verified alias${pushedCount === 1 ? '' : 'es'} pushed.`;
        if (deps && deps.showToast) {
          deps.showToast(`Benchmark complete: ${summary.overallAccuracyPct ?? '—'}% (${pushedCount} aliases pushed)`);
        }
      } else {
        el.benchmarkProgressFill.style.width = `${Math.round((sampleResults.length / targets.length) * 100)}%`;
        renderBenchmarkResults({
          app_build: appBuild,
          sample_count: sampleResults.length,
          pushed_aliases_count: 0,
          summary,
          results: sampleResults
        });
        el.benchmarkProgressText.textContent = benchmarkCancelled
          ? `Paused — ${sampleResults.length}/${targets.length} saved locally. Tap Resume to finish.`
          : `${sampleResults.length}/${targets.length} done · ${failedCount} failed. Tap Resume / Retry Failed.`;
        if (deps && deps.showToast) {
          deps.showToast(`${sampleResults.length}/${targets.length} done — progress saved`, true, 3200);
        }
      }
    } catch (err) {
      if (err && (err.code === 'UNAUTHENTICATED' || err.code === 'FORBIDDEN')) {
        closeBenchmarkModal();
        if (deps && deps.handleAuthError) await deps.handleAuthError(err);
        return;
      }
      el.benchmarkProgressText.textContent = (err && err.message) ? err.message : 'Benchmark failed.';
      if (deps && deps.showToast) {
        deps.showToast((err && err.message) ? err.message : 'Benchmark failed', true, 3600);
      }
    } finally {
      await releaseWakeLock();
      benchmarkRunning = false;
      benchmarkCancelled = false;
      el.btnBenchmarkCancel.hidden = true;
      updateBenchmarkSubtitle();
    }
  }

  async function handleLoadLastBenchmark() {
    if (benchmarkRunning || !isAdminRole()) return;
    if (isDeviceOffline()) {
      if (deps && deps.showToast) deps.showToast('Offline — reconnect to load last run', true);
      return;
    }
    el.btnBenchmarkLoadLast.disabled = true;
    el.benchmarkProgress.hidden = false;
    el.benchmarkProgressFill.style.width = '100%';
    el.benchmarkProgressText.textContent = 'Loading latest saved run…';
    try {
      const latest = await window.BKAuth.fetchLatestBenchmarkRun();
      if (!latest) {
        el.benchmarkProgressText.textContent = 'No saved benchmark runs yet.';
        return;
      }
      renderBenchmarkResults(latest);
      el.benchmarkProgressText.textContent = `Loaded run from ${formatTimestamp(latest.created_at, true)} (${latest.sample_count} samples).`;
    } catch (err) {
      el.benchmarkProgressText.textContent = (err && err.message) ? err.message : 'Could not load last run.';
    } finally {
      updateBenchmarkSubtitle();
    }
  }

  function handleDownloadBenchmarkJson() {
    if (!lastBenchmarkData) return;
    const blob = new Blob([JSON.stringify(lastBenchmarkData, null, 2)], { type: 'application/json' });
    const stamp = new Date().toISOString().slice(0, 10);
    triggerBlobDownload(blob, `bk-benchmark-${stamp}.json`);
  }

  function bindEvents() {
    el.btnRefresh.addEventListener('click', () => loadSamples());
    if (el.btnOpenBenchmark) el.btnOpenBenchmark.addEventListener('click', openBenchmarkModal);
    if (el.btnBenchmarkClose) el.btnBenchmarkClose.addEventListener('click', closeBenchmarkModal);
    if (el.benchmarkModal) {
      el.benchmarkModal.addEventListener('click', (event) => {
        if (event.target === el.benchmarkModal) closeBenchmarkModal();
      });
    }
    if (el.btnBenchmarkRun) el.btnBenchmarkRun.addEventListener('click', () => handleRunBenchmark(false));
    if (el.btnBenchmarkFresh) el.btnBenchmarkFresh.addEventListener('click', () => handleRunBenchmark(true));
    if (el.btnBenchmarkLoadLast) el.btnBenchmarkLoadLast.addEventListener('click', handleLoadLastBenchmark);
    if (el.btnBenchmarkCancel) {
      el.btnBenchmarkCancel.addEventListener('click', () => {
        benchmarkCancelled = true;
        el.benchmarkProgressText.textContent = 'Stopping after current sample…';
      });
    }
    if (el.btnBenchmarkDownload) el.btnBenchmarkDownload.addEventListener('click', handleDownloadBenchmarkJson);
    el.btnModalClose.addEventListener('click', closeSampleModal);
    el.modal.addEventListener('click', (event) => {
      if (event.target === el.modal) closeSampleModal();
    });
    el.btnDownload.addEventListener('click', handleDownloadSample);
    el.btnDelete.addEventListener('click', handleDeleteSample);
    el.btnGtMapSheet.addEventListener('click', handleMapFromSheet);
    el.btnGtMapPhotos.addEventListener('click', handleMapFromPhotos);
    el.gtForm.addEventListener('submit', handleGtSave);

    el.btnLightboxClose.addEventListener('click', closeLightbox);
    el.btnLightboxPrev.addEventListener('click', () => stepLightbox(-1));
    el.btnLightboxNext.addEventListener('click', () => stepLightbox(1));
    el.lightbox.addEventListener('click', (event) => {
      if (event.target === el.lightbox) closeLightbox();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && benchmarkRunning) {
        acquireWakeLock();
      }
    });
  }

  function init(options) {
    deps = options || {};
    cacheElements();
    bindEvents();
    updateOfflineState(isDeviceOffline());
  }

  function onTabOpened() {
    updateOfflineState(isDeviceOffline());
    if (isDeviceOffline()) {
      if (!loaded) return;
      return;
    }
    if (!loaded || stale) {
      loadSamples();
    }
  }

  function markStale() {
    stale = true;
  }

  function reset() {
    samples = [];
    loaded = false;
    stale = true;
    loading = false;
    scope = 'self';
    activeSample = null;
    signedUrlCache.clear();
    lightboxPhotos = [];
    lightboxIndex = 0;
    if (el) {
      el.grid.textContent = '';
      el.tabCount.hidden = true;
      el.modal.hidden = true;
      el.lightbox.hidden = true;
      el.offlineBanner.hidden = true;
      hideStateMessage();
    }
  }

  function handleEscape() {
    if (!el) return false;
    if (!el.lightbox.hidden) {
      closeLightbox();
      return true;
    }
    if (el.benchmarkModal && !el.benchmarkModal.hidden) {
      closeBenchmarkModal();
      return true;
    }
    if (!el.modal.hidden) {
      closeSampleModal();
      return true;
    }
    return false;
  }

  const api = {
    ...pureApi,
    init,
    onTabOpened,
    loadSamples,
    markStale,
    reset,
    updateOfflineState,
    handleEscape
  };

  if (root) {
    root.BKCaptures = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
