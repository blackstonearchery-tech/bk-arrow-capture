/* BK Arrow Capture — Zero-Dependency Supabase Auth, Role Gate & Storage Client
 * Uses existing Blackstone Kinetics credentials (email + password only, NO self-signup).
 * Access is restricted strictly to: owner, moderator, pro_shop.
 */
(function (root) {
  'use strict';

  const SUPABASE_URL = 'https://ayzcmhaailnetjnufcum.supabase.co';
  const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_KI0CVUKJVKix7fvbNhNXzg_xBwCnEeP';
  const SUPABASE_BUCKET = 'arrow-training-raw';
  const SCAN_SPEC_ENDPOINT = 'https://staging--blackstone-kinetics.netlify.app/api/scan-spec';
  const ALLOWED_ROLES = ['owner', 'moderator', 'pro_shop'];
  const SESSION_STORAGE_KEY = 'bk_capture_session_v1';
  const EXPIRY_BUFFER_SECONDS = 90;
  const STEP_FILE_ORDER = ['sheet.jpg', 'rear.jpg', 'shaft_a.jpg', 'shaft_b.jpg', 'tip.jpg'];
  const IMAGE_EXT_RE = /\.(jpe?g|png|webp|gif|heic)$/i;

  function encodeObjectPath(path) {
    return String(path || '')
      .split('/')
      .filter((seg) => seg.length > 0)
      .map((seg) => encodeURIComponent(seg))
      .join('/');
  }

  function normalizePrefix(prefix) {
    return String(prefix || '').replace(/^\/+|\/+$/g, '');
  }

  function isFolderEntry(item) {
    return Boolean(
      item &&
      !item.id &&
      !item.metadata &&
      typeof item.name === 'string' &&
      item.name.length > 0 &&
      item.name !== '.emptyFolderPlaceholder'
    );
  }

  function isFileEntry(item) {
    return Boolean(
      item &&
      (item.id || item.metadata) &&
      typeof item.name === 'string' &&
      item.name.length > 0 &&
      item.name !== '.emptyFolderPlaceholder'
    );
  }

  function resolveSignedUrl(signedURL) {
    if (!signedURL || typeof signedURL !== 'string') return '';
    if (/^https?:\/\//i.test(signedURL)) return signedURL;
    if (signedURL.startsWith('/storage/v1/')) return `${SUPABASE_URL}${signedURL}`;
    return `${SUPABASE_URL}/storage/v1${signedURL.startsWith('/') ? '' : '/'}${signedURL}`;
  }

  function sortSampleFiles(files) {
    if (!Array.isArray(files)) return [];
    return files.slice().sort((a, b) => {
      const nameA = String((a && a.name) || '');
      const nameB = String((b && b.name) || '');
      const idxA = STEP_FILE_ORDER.indexOf(nameA);
      const idxB = STEP_FILE_ORDER.indexOf(nameB);
      if (idxA !== -1 && idxB !== -1) return idxA - idxB;
      if (idxA !== -1) return -1;
      if (idxB !== -1) return 1;
      return nameA.localeCompare(nameB);
    });
  }

  /* Pure helper: evaluates role authorization from PostgREST rows. */
  function evaluateAccess(adminRows, roleRows) {
    const firstRole = Array.isArray(roleRows) && roleRows.length > 0 ? roleRows[0] : null;
    const shopName = firstRole && typeof firstRole.shop_name === 'string'
      ? firstRole.shop_name.trim()
      : '';

    if (Array.isArray(adminRows) && adminRows.length > 0) {
      return { allowed: true, role: 'owner', shopName };
    }

    const role = firstRole && typeof firstRole.role === 'string'
      ? firstRole.role.trim()
      : 'archer';

    if (ALLOWED_ROLES.includes(role)) {
      return { allowed: true, role, shopName };
    }

    return { allowed: false, role: role || 'archer', shopName: '' };
  }

  function formatRoleBadge(role) {
    if (role === 'owner') return 'OWNER';
    if (role === 'moderator') return 'MOD';
    if (role === 'pro_shop') return 'PRO SHOP';
    return String(role || 'ARCHER').replace(/_/g, ' ').toUpperCase();
  }

  function createAuthError(code, message, status) {
    const err = new Error(message);
    err.code = code;
    if (typeof status === 'number') err.status = status;
    return err;
  }

  function isBrowser() {
    return typeof window !== 'undefined' && typeof localStorage !== 'undefined';
  }

  function readStoredSession() {
    if (!isBrowser()) return null;
    try {
      const raw = localStorage.getItem(SESSION_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || !parsed.accessToken || !parsed.user || !parsed.user.id) {
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }

  function writeStoredSession(session) {
    if (!isBrowser()) return;
    try {
      localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
    } catch {
      // Ignore storage quota errors
    }
  }

  function clearStoredSession() {
    if (!isBrowser()) return;
    try {
      localStorage.removeItem(SESSION_STORAGE_KEY);
    } catch {
      // noop
    }
  }

  function isOffline() {
    return typeof navigator !== 'undefined' && navigator.onLine === false;
  }

  function isExpiredOrExpiring(session) {
    if (!session || typeof session.expiresAt !== 'number') return true;
    const nowSec = Math.floor(Date.now() / 1000);
    return session.expiresAt - nowSec <= EXPIRY_BUFFER_SECONDS;
  }

  function normalizeSessionPayload(data, existingAccess) {
    const nowSec = Math.floor(Date.now() / 1000);
    const expiresIn = typeof data.expires_in === 'number' ? data.expires_in : 3600;
    const expiresAt = typeof data.expires_at === 'number' ? data.expires_at : nowSec + expiresIn;
    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token || '',
      expiresAt,
      user: {
        id: data.user && data.user.id ? data.user.id : '',
        email: data.user && data.user.email ? data.user.email : ''
      },
      access: existingAccess || null,
      verifiedAt: existingAccess ? new Date().toISOString() : null
    };
  }

  async function safeFetch(url, options) {
    if (isOffline()) {
      throw createAuthError('OFFLINE', 'No internet connection');
    }
    try {
      return await fetch(url, options);
    } catch {
      throw createAuthError('NETWORK', 'Network request failed');
    }
  }

  async function fetchRoleAccess(userId, accessToken) {
    const headers = {
      apikey: SUPABASE_PUBLISHABLE_KEY,
      Authorization: `Bearer ${accessToken}`
    };

    const [adminRes, roleRes] = await Promise.all([
      safeFetch(
        `${SUPABASE_URL}/rest/v1/app_admins?user_id=eq.${encodeURIComponent(userId)}&select=user_id`,
        { method: 'GET', headers }
      ),
      safeFetch(
        `${SUPABASE_URL}/rest/v1/user_roles?user_id=eq.${encodeURIComponent(userId)}&select=role,shop_name`,
        { method: 'GET', headers }
      )
    ]);

    if (adminRes.status === 401 || roleRes.status === 401) {
      throw createAuthError('UNAUTHENTICATED', 'Session expired. Please sign in again.', 401);
    }
    if (!adminRes.ok || !roleRes.ok) {
      throw createAuthError('ROLE_CHECK_FAILED', 'Could not verify account permissions.');
    }

    const adminRows = await adminRes.json();
    const roleRows = await roleRes.json();
    return evaluateAccess(adminRows, roleRows);
  }

  async function refreshSession(refreshToken) {
    if (!refreshToken) {
      throw createAuthError('UNAUTHENTICATED', 'Session expired. Please sign in again.', 401);
    }

    const res = await safeFetch(`${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
      method: 'POST',
      headers: {
        apikey: SUPABASE_PUBLISHABLE_KEY,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ refresh_token: refreshToken })
    });

    if (!res.ok) {
      if (res.status === 400 || res.status === 401 || res.status === 403) {
        clearStoredSession();
        throw createAuthError('UNAUTHENTICATED', 'Session expired. Please sign in again.', res.status);
      }
      throw createAuthError('NETWORK', 'Unable to refresh session right now.', res.status);
    }

    const data = await res.json();
    const existing = readStoredSession();
    const refreshed = normalizeSessionPayload(data, existing ? existing.access : null);
    if (!refreshed.user.id && existing && existing.user) {
      refreshed.user = existing.user;
    }
    writeStoredSession(refreshed);
    return refreshed;
  }

  async function signInWithPassword(email, password) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPassword = String(password || '');
    if (!cleanEmail || !cleanPassword) {
      throw createAuthError('INVALID_INPUT', 'Enter both email and password.');
    }

    const res = await safeFetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: {
        apikey: SUPABASE_PUBLISHABLE_KEY,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ email: cleanEmail, password: cleanPassword })
    });

    if (!res.ok) {
      let msg = 'Invalid email or password.';
      try {
        const body = await res.json();
        if (body && (body.error_description || body.msg || body.message)) {
          const raw = String(body.error_description || body.msg || body.message);
          if (/invalid login credentials/i.test(raw)) {
            msg = 'Invalid email or password.';
          } else if (/email not confirmed/i.test(raw)) {
            msg = 'Please confirm your email address in Blackstone Kinetics first.';
          } else {
            msg = raw;
          }
        }
      } catch {
        // Keep generic message
      }
      throw createAuthError('INVALID_CREDENTIALS', msg, res.status);
    }

    const data = await res.json();
    const session = normalizeSessionPayload(data, null);
    const access = await fetchRoleAccess(session.user.id, session.accessToken);
    session.access = access;
    session.verifiedAt = new Date().toISOString();

    if (!access.allowed) {
      // Best-effort logout so unauthorized sessions are not kept alive
      try {
        await safeFetch(`${SUPABASE_URL}/auth/v1/logout`, {
          method: 'POST',
          headers: {
            apikey: SUPABASE_PUBLISHABLE_KEY,
            Authorization: `Bearer ${session.accessToken}`
          }
        });
      } catch {
        // Ignore logout errors
      }
      clearStoredSession();
      return {
        status: 'denied',
        user: session.user,
        access
      };
    }

    writeStoredSession(session);
    return {
      status: 'authorized',
      user: session.user,
      access,
      session
    };
  }

  async function getValidSession() {
    const stored = readStoredSession();
    if (!stored) {
      throw createAuthError('UNAUTHENTICATED', 'Please sign in first.', 401);
    }

    if (isOffline()) {
      return stored;
    }

    if (isExpiredOrExpiring(stored)) {
      return await refreshSession(stored.refreshToken);
    }

    return stored;
  }

  async function restoreSession() {
    const stored = readStoredSession();
    if (!stored) return null;

    if (isOffline()) {
      if (stored.access && stored.access.allowed) {
        return {
          status: 'authorized',
          user: stored.user,
          access: stored.access,
          session: stored,
          offline: true
        };
      }
      return null;
    }

    try {
      let session = stored;
      if (isExpiredOrExpiring(stored)) {
        session = await refreshSession(stored.refreshToken);
      }

      let access;
      try {
        access = await fetchRoleAccess(session.user.id, session.accessToken);
      } catch (err) {
        if (err && err.code === 'UNAUTHENTICATED' && session.refreshToken) {
          session = await refreshSession(session.refreshToken);
          access = await fetchRoleAccess(session.user.id, session.accessToken);
        } else {
          throw err;
        }
      }

      if (!access.allowed) {
        clearStoredSession();
        return {
          status: 'denied',
          user: session.user,
          access
        };
      }

      session.access = access;
      session.verifiedAt = new Date().toISOString();
      writeStoredSession(session);
      return {
        status: 'authorized',
        user: session.user,
        access,
        session
      };
    } catch (err) {
      if (err && (err.code === 'OFFLINE' || err.code === 'NETWORK')) {
        if (stored.access && stored.access.allowed) {
          return {
            status: 'authorized',
            user: stored.user,
            access: stored.access,
            session: stored,
            offline: true
          };
        }
      }
      clearStoredSession();
      return null;
    }
  }

  async function signOut() {
    const stored = readStoredSession();
    clearStoredSession();
    if (stored && stored.accessToken && !isOffline()) {
      try {
        await fetch(`${SUPABASE_URL}/auth/v1/logout`, {
          method: 'POST',
          headers: {
            apikey: SUPABASE_PUBLISHABLE_KEY,
            Authorization: `Bearer ${stored.accessToken}`
          }
        });
      } catch {
        // Best-effort remote logout
      }
    }
  }

  async function authRequest(buildRequest) {
    if (isOffline()) {
      throw createAuthError('OFFLINE', 'Device is offline.');
    }

    let session = await getValidSession();
    let res = await buildRequest(session);

    if (res.status === 401 && session.refreshToken) {
      session = await refreshSession(session.refreshToken);
      res = await buildRequest(session);
    }

    if (res.status === 401) {
      throw createAuthError('UNAUTHENTICATED', 'Session expired. Please sign in again.', 401);
    }
    if (res.status === 403) {
      throw createAuthError('FORBIDDEN', 'Account does not have permission for this action.', 403);
    }

    return { res, session };
  }

  async function uploadSingleFile(session, objectPath, file) {
    const body = typeof file.data === 'string'
      ? new Blob([file.data], { type: file.type || 'application/json' })
      : file.data;

    return safeFetch(`${SUPABASE_URL}/storage/v1/object/${SUPABASE_BUCKET}/${encodeObjectPath(objectPath)}`, {
      method: 'POST',
      headers: {
        apikey: SUPABASE_PUBLISHABLE_KEY,
        Authorization: `Bearer ${session.accessToken}`,
        'Content-Type': file.type || 'application/octet-stream',
        'x-upsert': 'true'
      },
      body
    });
  }

  async function uploadSampleFiles(sampleId, files) {
    if (isOffline()) {
      throw createAuthError('OFFLINE', 'Device is offline.');
    }

    let session = await getValidSession();
    let refreshedOnce = false;
    const prefix = `${session.user.id}/${sampleId}`;

    for (const file of files) {
      const objectPath = `${prefix}/${file.name}`;
      let res = await uploadSingleFile(session, objectPath, file);

      if (res.status === 401 && !refreshedOnce && session.refreshToken) {
        refreshedOnce = true;
        session = await refreshSession(session.refreshToken);
        res = await uploadSingleFile(session, objectPath, file);
      }

      if (res.status === 401) {
        throw createAuthError('UNAUTHENTICATED', 'Session expired. Please sign in again.', 401);
      }
      if (res.status === 403) {
        throw createAuthError('FORBIDDEN', 'Account no longer has upload access.', 403);
      }
      if (!res.ok) {
        let detail = `Upload failed for ${file.name} (${res.status})`;
        try {
          const errJson = await res.json();
          if (errJson && errJson.message) detail = errJson.message;
        } catch {
          // Keep status message
        }
        throw createAuthError('UPLOAD_FAILED', detail, res.status);
      }
    }

    return {
      mode: 'supabase',
      bucket: SUPABASE_BUCKET,
      prefix
    };
  }

  async function listStoragePrefix(prefix = '', options = {}) {
    const cleanPrefix = normalizePrefix(prefix);
    const limit = Math.max(1, Math.min(1000, Number(options.limit) || 100));
    const maxItems = Math.max(limit, Number(options.maxItems) || 1000);
    const sortBy = options.sortBy || { column: 'name', order: 'desc' };
    const results = [];
    let offset = 0;

    while (results.length < maxItems) {
      const { res } = await authRequest((session) =>
        safeFetch(`${SUPABASE_URL}/storage/v1/object/list/${SUPABASE_BUCKET}`, {
          method: 'POST',
          headers: {
            apikey: SUPABASE_PUBLISHABLE_KEY,
            Authorization: `Bearer ${session.accessToken}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            prefix: cleanPrefix,
            limit,
            offset,
            sortBy
          })
        })
      );

      if (!res.ok) {
        let detail = `Could not list storage (${res.status})`;
        try {
          const errJson = await res.json();
          if (errJson && errJson.message) detail = errJson.message;
        } catch {
          // Keep status message
        }
        throw createAuthError('LIST_FAILED', detail, res.status);
      }

      const batch = await res.json();
      if (!Array.isArray(batch) || batch.length === 0) break;
      for (const item of batch) {
        results.push(item);
        if (results.length >= maxItems) break;
      }
      if (batch.length < limit) break;
      offset += batch.length;
    }

    return results;
  }

  async function createSignedUrls(paths, expiresIn = 3600) {
    const cleanPaths = Array.isArray(paths)
      ? Array.from(new Set(paths.filter((p) => typeof p === 'string' && p.length > 0)))
      : [];
    if (cleanPaths.length === 0) return {};

    const urlMap = {};
    const chunkSize = 100;

    for (let i = 0; i < cleanPaths.length; i += chunkSize) {
      const chunk = cleanPaths.slice(i, i + chunkSize);
      const { res } = await authRequest((session) =>
        safeFetch(`${SUPABASE_URL}/storage/v1/object/sign/${SUPABASE_BUCKET}`, {
          method: 'POST',
          headers: {
            apikey: SUPABASE_PUBLISHABLE_KEY,
            Authorization: `Bearer ${session.accessToken}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            expiresIn,
            paths: chunk
          })
        })
      );

      if (!res.ok) {
        let detail = `Could not sign URLs (${res.status})`;
        try {
          const errJson = await res.json();
          if (errJson && errJson.message) detail = errJson.message;
        } catch {
          // Keep status message
        }
        throw createAuthError('SIGN_FAILED', detail, res.status);
      }

      const items = await res.json();
      if (Array.isArray(items)) {
        for (const item of items) {
          if (item && item.path && !item.error && item.signedURL) {
            urlMap[item.path] = resolveSignedUrl(item.signedURL);
          }
        }
      }
    }

    return urlMap;
  }

  async function fetchStorageBlob(objectPath) {
    const { res } = await authRequest((session) =>
      safeFetch(
        `${SUPABASE_URL}/storage/v1/object/authenticated/${SUPABASE_BUCKET}/${encodeObjectPath(objectPath)}`,
        {
          method: 'GET',
          headers: {
            apikey: SUPABASE_PUBLISHABLE_KEY,
            Authorization: `Bearer ${session.accessToken}`
          }
        }
      )
    );

    if (!res.ok) {
      throw createAuthError('DOWNLOAD_FAILED', `Could not download ${objectPath} (${res.status})`, res.status);
    }

    return await res.blob();
  }

  async function fetchStorageJson(objectPath) {
    const { res } = await authRequest((session) =>
      safeFetch(
        `${SUPABASE_URL}/storage/v1/object/authenticated/${SUPABASE_BUCKET}/${encodeObjectPath(objectPath)}`,
        {
          method: 'GET',
          headers: {
            apikey: SUPABASE_PUBLISHABLE_KEY,
            Authorization: `Bearer ${session.accessToken}`
          }
        }
      )
    );

    if (res.status === 404 || res.status === 400) return null;
    if (!res.ok) return null;

    try {
      return await res.json();
    } catch {
      return null;
    }
  }

  async function deleteSampleObjects(paths) {
    const cleanPaths = Array.isArray(paths)
      ? Array.from(new Set(paths.filter((p) => typeof p === 'string' && p.length > 0)))
      : [];
    if (cleanPaths.length === 0) return { deleted: [] };

    const deleted = [];
    const chunkSize = 100;

    for (let i = 0; i < cleanPaths.length; i += chunkSize) {
      const chunk = cleanPaths.slice(i, i + chunkSize);
      const { res } = await authRequest((session) =>
        safeFetch(`${SUPABASE_URL}/storage/v1/object/${SUPABASE_BUCKET}`, {
          method: 'DELETE',
          headers: {
            apikey: SUPABASE_PUBLISHABLE_KEY,
            Authorization: `Bearer ${session.accessToken}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ prefixes: chunk })
        })
      );

      if (!res.ok) {
        let detail = `Delete failed (${res.status})`;
        try {
          const errJson = await res.json();
          if (errJson && errJson.message) detail = errJson.message;
        } catch {
          // Keep status message
        }
        throw createAuthError('DELETE_FAILED', detail, res.status);
      }

      for (const p of chunk) deleted.push(p);
    }

    return { deleted };
  }

  async function deleteSampleFolder(userId, sampleId, fallbackPaths = []) {
    const folderPrefix = normalizePrefix(`${userId}/${sampleId}`);
    const discovered = [];
    try {
      const entries = await listStoragePrefix(folderPrefix);
      for (const item of entries) {
        if (isFileEntry(item)) {
          discovered.push(`${folderPrefix}/${item.name}`);
        }
      }
    } catch (err) {
      if (err && (err.code === 'UNAUTHENTICATED' || err.code === 'FORBIDDEN' || err.code === 'OFFLINE')) {
        throw err;
      }
    }

    const allPaths = Array.from(new Set([...discovered, ...(Array.isArray(fallbackPaths) ? fallbackPaths : [])]));
    return deleteSampleObjects(allPaths);
  }

  async function runWithConcurrency(items, limit, worker) {
    const list = Array.isArray(items) ? items : [];
    const results = new Array(list.length);
    const maxWorkers = Math.max(1, Math.min(limit || 5, list.length || 1));
    let nextIndex = 0;

    async function runWorker() {
      while (nextIndex < list.length) {
        const idx = nextIndex++;
        results[idx] = await worker(list[idx], idx);
      }
    }

    const workers = [];
    for (let i = 0; i < maxWorkers; i++) {
      workers.push(runWorker());
    }
    await Promise.all(workers);
    return results;
  }

  async function listCapturedSamples() {
    if (isOffline()) {
      throw createAuthError('OFFLINE', 'Device is offline.');
    }

    const session = await getValidSession();
    const role = session.access && session.access.role ? session.access.role : 'pro_shop';
    const isTeamScope = role === 'owner' || role === 'moderator';

    let userFolders = [];
    if (isTeamScope) {
      const rootEntries = await listStoragePrefix('');
      userFolders = rootEntries.filter(isFolderEntry).map((item) => item.name);
    } else {
      userFolders = [session.user.id];
    }

    const sampleRefsNested = await runWithConcurrency(userFolders, 4, async (userId) => {
      const entries = await listStoragePrefix(userId);
      return entries
        .filter(isFolderEntry)
        .map((item) => ({ userId, sampleId: item.name }));
    });
    const sampleRefs = sampleRefsNested.flat();

    const loadedSamples = await runWithConcurrency(sampleRefs, 6, async (ref) => {
      const prefix = `${ref.userId}/${ref.sampleId}`;
      const entries = await listStoragePrefix(prefix);
      const fileEntries = entries.filter(isFileEntry);
      if (fileEntries.length === 0) return null;

      const files = fileEntries.map((item) => {
        const name = item.name;
        const size = Number((item.metadata && (item.metadata.size || item.metadata.contentLength)) || 0);
        const mimetype = (item.metadata && item.metadata.mimetype) || '';
        return {
          name,
          path: `${prefix}/${name}`,
          size: Number.isFinite(size) ? size : 0,
          mimetype,
          createdAt: item.created_at || null,
          updatedAt: item.updated_at || null,
          isImage: IMAGE_EXT_RE.test(name)
        };
      });

      const imageFiles = sortSampleFiles(files.filter((f) => f.isImage));
      const thumbnailFile = imageFiles[0] || null;
      const manifestFile = files.find((f) => f.name === 'manifest.json') || null;
      const gtFile = files.find((f) => f.name === 'ground_truth.json') || null;

      let manifest = null;
      if (manifestFile) {
        try {
          manifest = await fetchStorageJson(manifestFile.path);
        } catch {
          manifest = null;
        }
      }

      let groundTruth = null;
      if (gtFile) {
        try {
          groundTruth = await fetchStorageJson(gtFile.path);
        } catch {
          groundTruth = null;
        }
      }

      let latestFileTs = 0;
      let latestFileIso = null;
      for (const f of files) {
        const iso = f.updatedAt || f.createdAt;
        if (iso) {
          const parsed = Date.parse(iso);
          if (Number.isFinite(parsed) && parsed > latestFileTs) {
            latestFileTs = parsed;
            latestFileIso = iso;
          }
        }
      }

      const timestamp = (manifest && typeof manifest.capturedAt === 'string' && manifest.capturedAt)
        ? manifest.capturedAt
        : latestFileIso;
      const totalBytes = files.reduce((sum, f) => sum + f.size, 0);

      return {
        key: prefix,
        userId: ref.userId,
        sampleId: ref.sampleId,
        files,
        imageFiles,
        photoCount: imageFiles.length,
        hasManifest: Boolean(manifestFile),
        manifest,
        hasGroundTruth: Boolean(gtFile),
        groundTruth,
        timestamp,
        totalBytes,
        thumbnailPath: thumbnailFile ? thumbnailFile.path : null,
        thumbnailUrl: null
      };
    });

    const samples = loadedSamples.filter(Boolean);
    const thumbPaths = samples.map((s) => s.thumbnailPath).filter(Boolean);
    if (thumbPaths.length > 0) {
      try {
        const signedMap = await createSignedUrls(thumbPaths, 3600);
        for (const s of samples) {
          if (s.thumbnailPath && signedMap[s.thumbnailPath]) {
            s.thumbnailUrl = signedMap[s.thumbnailPath];
          }
        }
      } catch (err) {
        if (err && (err.code === 'UNAUTHENTICATED' || err.code === 'FORBIDDEN')) {
          throw err;
        }
        // Gracefully render cards without thumbnails if signing fails
      }
    }

    samples.sort((a, b) => {
      const ta = a.timestamp ? Date.parse(a.timestamp) : 0;
      const tb = b.timestamp ? Date.parse(b.timestamp) : 0;
      if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) {
        return tb - ta;
      }
      return String(b.sampleId).localeCompare(String(a.sampleId));
    });

    return {
      samples,
      scope: isTeamScope ? 'team' : 'self',
      fetchedAt: new Date().toISOString()
    };
  }

  async function saveSampleJson(userId, sampleId, filename, jsonObj) {
    if (isOffline()) {
      throw createAuthError('OFFLINE', 'Device is offline.');
    }
    const cleanName = String(filename || '').trim();
    if (!userId || !sampleId || !cleanName) {
      throw createAuthError('INVALID_INPUT', 'Missing folder or filename.');
    }
    const objectPath = `${userId}/${sampleId}/${cleanName}`;
    const payload = JSON.stringify(jsonObj, null, 2);
    const { res } = await authRequest((session) =>
      uploadSingleFile(session, objectPath, {
        name: cleanName,
        type: 'application/json',
        data: payload
      })
    );
    if (!res.ok) {
      let detail = `Save failed for ${cleanName} (${res.status})`;
      try {
        const errJson = await res.json();
        if (errJson && errJson.message) detail = errJson.message;
      } catch {
        // Keep status message
      }
      throw createAuthError('UPLOAD_FAILED', detail, res.status);
    }
    return { path: objectPath, bytes: new Blob([payload]).size };
  }

  async function callScanSpec(payload) {
    if (isOffline()) {
      throw createAuthError('OFFLINE', 'Device is offline.');
    }
    const { res } = await authRequest((session) =>
      safeFetch(SCAN_SPEC_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.accessToken}`
        },
        body: JSON.stringify(payload || {})
      })
    );
    let body = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    if (!res.ok) {
      const msg = (body && body.error) ? body.error : `AI scan failed (${res.status})`;
      throw createAuthError('SCAN_FAILED', msg, res.status);
    }
    return body || {};
  }

  async function fetchMasterCatalog() {
    if (isOffline()) {
      throw createAuthError('OFFLINE', 'Device is offline.');
    }
    const { res } = await authRequest((session) =>
      safeFetch(
        `${SUPABASE_URL}/rest/v1/master_catalog?select=id,category,brand,name,weight,spec&limit=1000`,
        {
          method: 'GET',
          headers: {
            apikey: SUPABASE_PUBLISHABLE_KEY,
            Authorization: `Bearer ${session.accessToken}`,
            Accept: 'application/json'
          }
        }
      )
    );
    if (!res.ok) {
      throw createAuthError('CATALOG_FAILED', `Could not load master catalog (${res.status})`, res.status);
    }
    const rows = await res.json();
    return Array.isArray(rows) ? rows : [];
  }

  async function fetchExistingGtCorrections() {
    if (isOffline()) {
      throw createAuthError('OFFLINE', 'Device is offline.');
    }
    const { res } = await authRequest((session) =>
      safeFetch(
        `${SUPABASE_URL}/rest/v1/scan_corrections?source=eq.gt_benchmark&select=sample_id,category,ai_raw_key,user_selected_name&limit=2000`,
        {
          method: 'GET',
          headers: {
            apikey: SUPABASE_PUBLISHABLE_KEY,
            Authorization: `Bearer ${session.accessToken}`,
            Accept: 'application/json'
          }
        }
      )
    );
    if (!res.ok) {
      throw createAuthError('CORRECTIONS_FAILED', `Could not load existing corrections (${res.status})`, res.status);
    }
    const rows = await res.json();
    return Array.isArray(rows) ? rows : [];
  }

  async function insertScanCorrections(rows) {
    if (isOffline()) {
      throw createAuthError('OFFLINE', 'Device is offline.');
    }
    if (!Array.isArray(rows) || rows.length === 0) {
      return { inserted: 0 };
    }
    const { res } = await authRequest((session) =>
      safeFetch(`${SUPABASE_URL}/rest/v1/scan_corrections`, {
        method: 'POST',
        headers: {
          apikey: SUPABASE_PUBLISHABLE_KEY,
          Authorization: `Bearer ${session.accessToken}`,
          'Content-Type': 'application/json',
          Prefer: 'return=minimal'
        },
        body: JSON.stringify(rows)
      })
    );
    if (!res.ok) {
      let detail = `Could not push aliases (${res.status})`;
      try {
        const errJson = await res.json();
        if (errJson && errJson.message) detail = errJson.message;
      } catch {
        // Keep status message
      }
      throw createAuthError('CORRECTIONS_INSERT_FAILED', detail, res.status);
    }
    return { inserted: rows.length };
  }

  async function saveBenchmarkRun(runPayload) {
    if (isOffline()) {
      throw createAuthError('OFFLINE', 'Device is offline.');
    }
    const { res } = await authRequest((session) =>
      safeFetch(`${SUPABASE_URL}/rest/v1/capture_benchmark_runs`, {
        method: 'POST',
        headers: {
          apikey: SUPABASE_PUBLISHABLE_KEY,
          Authorization: `Bearer ${session.accessToken}`,
          'Content-Type': 'application/json',
          Prefer: 'return=representation'
        },
        body: JSON.stringify(runPayload || {})
      })
    );
    if (!res.ok) {
      let detail = `Could not save benchmark run (${res.status})`;
      try {
        const errJson = await res.json();
        if (errJson && errJson.message) detail = errJson.message;
      } catch {
        // Keep status message
      }
      throw createAuthError('BENCHMARK_SAVE_FAILED', detail, res.status);
    }
    const data = await res.json();
    return Array.isArray(data) ? (data[0] || null) : data;
  }

  async function fetchLatestBenchmarkRun() {
    if (isOffline()) {
      throw createAuthError('OFFLINE', 'Device is offline.');
    }
    const { res } = await authRequest((session) =>
      safeFetch(
        `${SUPABASE_URL}/rest/v1/capture_benchmark_runs?order=created_at.desc&limit=1`,
        {
          method: 'GET',
          headers: {
            apikey: SUPABASE_PUBLISHABLE_KEY,
            Authorization: `Bearer ${session.accessToken}`,
            Accept: 'application/json'
          }
        }
      )
    );
    if (!res.ok) {
      throw createAuthError('BENCHMARK_LOAD_FAILED', `Could not load benchmark run (${res.status})`, res.status);
    }
    const rows = await res.json();
    return Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
  }

  const api = {
    SUPABASE_URL,
    SUPABASE_PUBLISHABLE_KEY,
    SUPABASE_BUCKET,
    SCAN_SPEC_ENDPOINT,
    ALLOWED_ROLES,
    STEP_FILE_ORDER,
    encodeObjectPath,
    normalizePrefix,
    isFolderEntry,
    isFileEntry,
    resolveSignedUrl,
    sortSampleFiles,
    evaluateAccess,
    formatRoleBadge,
    signInWithPassword,
    restoreSession,
    getValidSession,
    signOut,
    uploadSampleFiles,
    saveSampleJson,
    callScanSpec,
    fetchMasterCatalog,
    fetchExistingGtCorrections,
    insertScanCorrections,
    saveBenchmarkRun,
    fetchLatestBenchmarkRun,
    listStoragePrefix,
    createSignedUrls,
    fetchStorageBlob,
    fetchStorageJson,
    deleteSampleObjects,
    deleteSampleFolder,
    listCapturedSamples
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.BKAuth = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
