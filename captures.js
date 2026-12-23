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

  const STANDARD_MANIFEST_KEYS = new Set(['schemaVersion', 'sampleId', 'capturedAt', 'uploadedBy', 'zones']);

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
    extractExtraManifestFields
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
  let isDownloading = false;
  let isDeleting = false;
  let signedUrlCache = new Map(); // sampleKey -> { urls: { [path]: url }, expiresAt: ms }
  let lightboxPhotos = [];
  let lightboxIndex = 0;

  function cacheElements() {
    el = {
      tabCount: document.getElementById('captures-tab-count'),
      scopePill: document.getElementById('captures-scope-pill'),
      summary: document.getElementById('captures-summary'),
      btnRefresh: document.getElementById('btn-captures-refresh'),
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

  function updateHeaderSummary() {
    if (!el) return;
    el.scopePill.textContent = scope === 'team' ? 'All Team' : 'My Uploads';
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

  function bindEvents() {
    el.btnRefresh.addEventListener('click', () => loadSamples());
    el.btnModalClose.addEventListener('click', closeSampleModal);
    el.modal.addEventListener('click', (event) => {
      if (event.target === el.modal) closeSampleModal();
    });
    el.btnDownload.addEventListener('click', handleDownloadSample);
    el.btnDelete.addEventListener('click', handleDeleteSample);

    el.btnLightboxClose.addEventListener('click', closeLightbox);
    el.btnLightboxPrev.addEventListener('click', () => stepLightbox(-1));
    el.btnLightboxNext.addEventListener('click', () => stepLightbox(1));
    el.lightbox.addEventListener('click', (event) => {
      if (event.target === el.lightbox) closeLightbox();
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
