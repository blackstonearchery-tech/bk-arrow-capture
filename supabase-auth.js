/* BK Arrow Capture — Zero-Dependency Supabase Auth, Role Gate & Storage Client
 * Uses existing Blackstone Kinetics credentials (email + password only, NO self-signup).
 * Access is restricted strictly to: owner, moderator, pro_shop.
 */
(function (root) {
  'use strict';

  const SUPABASE_URL = 'https://ayzcmhaailnetjnufcum.supabase.co';
  const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_KI0CVUKJVKix7fvbNhNXzg_xBwCnEeP';
  const SUPABASE_BUCKET = 'arrow-training-raw';
  const ALLOWED_ROLES = ['owner', 'moderator', 'pro_shop'];
  const SESSION_STORAGE_KEY = 'bk_capture_session_v1';
  const EXPIRY_BUFFER_SECONDS = 90;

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

  async function uploadSingleFile(session, objectPath, file) {
    const body = typeof file.data === 'string'
      ? new Blob([file.data], { type: file.type || 'application/json' })
      : file.data;

    return safeFetch(`${SUPABASE_URL}/storage/v1/object/${SUPABASE_BUCKET}/${objectPath}`, {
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

  const api = {
    SUPABASE_URL,
    SUPABASE_PUBLISHABLE_KEY,
    SUPABASE_BUCKET,
    ALLOWED_ROLES,
    evaluateAccess,
    formatRoleBadge,
    signInWithPassword,
    restoreSession,
    getValidSession,
    signOut,
    uploadSampleFiles
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.BKAuth = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
