// ============================================================================
// lib/apiClient.js
// ----------------------------------------------------------------------------
// Centralized HTTP client for talking to the Express backend. Every admin page
// should route mutations and sensitive reads through this client instead of
// calling Supabase directly — the backend is the single source of truth for
// validation, RBAC, MFA, audit logging, and business rules.
// ============================================================================

import { supabase } from './supabase';

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:4000/api').replace(/\/+$/, '');

if (!import.meta.env.VITE_API_BASE_URL && import.meta.env.PROD) {
  console.error(
    '[apiClient] VITE_API_BASE_URL is not set in the production build — ' +
      'every request will target localhost. Configure it in the Vercel project env.'
  );
}

const SESSION_STORAGE_KEY = 'swadyum_admin_session';
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

/** Custom error type carrying the backend's status code + validation details. */
export class ApiError extends Error {
  constructor(message, status, details) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = details;
  }
}

/** Reads the persisted session object ({access_token, refresh_token, expires_at, user, persisted_until}) or null. */
export function getStoredSession() {
  try {
    const raw = localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.persisted_until && Date.now() > parsed.persisted_until) {
      localStorage.removeItem(SESSION_STORAGE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

/** Persists the session returned by POST /auth/login or /auth/mfa/verify-login for 30 days. */
export function storeSession(session) {
  if (!session) return;
  localStorage.setItem(
    SESSION_STORAGE_KEY,
    JSON.stringify({
      ...session,
      persisted_until: Date.now() + THIRTY_DAYS_MS,
    })
  );
}

/** Clears the persisted session (used on logout / 401). */
export function clearStoredSession() {
  localStorage.removeItem(SESSION_STORAGE_KEY);
}

async function getAccessToken() {
  try {
    const { data } = await supabase.auth.getSession();
    if (data?.session?.access_token) {
      return data.session.access_token;
    }
  } catch {
    // fallback to stored session
  }
  return getStoredSession()?.access_token || null;
}

let sessionRefreshHandler = null;
let refreshInFlight = null;

export function setSessionRefreshHandler(fn) {
  sessionRefreshHandler = typeof fn === 'function' ? fn : null;
}

async function tryRefreshSession() {
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      try {
        const { data, error } = await supabase.auth.refreshSession();
        if (!error && data?.session?.access_token) {
          storeSession({
            access_token: data.session.access_token,
            refresh_token: data.session.refresh_token,
            expires_at: data.session.expires_at,
            user: data.session.user,
          });
          return true;
        }
      } catch {
        // fall through to custom handler
      }
      if (sessionRefreshHandler) {
        return Boolean(await Promise.resolve(sessionRefreshHandler()).catch(() => false));
      }
      return false;
    })().finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
}

function buildQueryString(params) {
  if (!params) return '';
  const usp = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value === undefined || value === null || value === '') return;
    usp.append(key, value);
  });
  const qs = usp.toString();
  return qs ? `?${qs}` : '';
}

/**
 * Low-level request function used by all verb helpers below.
 * @param {string} method HTTP method
 * @param {string} path route path starting with '/' (e.g. '/categories')
 * @param {object} [options]
 * @param {object} [options.body] JSON-serializable body (ignored for GET/DELETE)
 * @param {object} [options.params] query params object
 * @param {FormData} [options.formData] multipart body — takes precedence over body
 * @param {boolean} [options.skipAuthRedirect] skip silent refresh / /login redirect on 401
 * @param {boolean} [options.omitAuthHeader] omit Authorization header (for login/MFA endpoints)
 */
async function request(method, path, { body, params, formData, skipAuthRedirect = false, omitAuthHeader = false, _isRetry = false } = {}) {
  const url = `${API_BASE_URL}${path}${buildQueryString(params)}`;
  const token = omitAuthHeader ? null : await getAccessToken();

  const headers = {};
  if (!formData) headers['Content-Type'] = 'application/json';
  if (token) headers['Authorization'] = `Bearer ${token}`;

  let response;
  try {
    response = await fetch(url, {
      method,
      headers,
      body: formData ? formData : body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(
      'Could not reach the backend API. Check VITE_API_BASE_URL and that the server is running.',
      0,
      null
    );
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (response.status === 401 && skipAuthRedirect) {
    throw new ApiError(payload?.error || 'Authentication failed.', 401, payload?.details || null);
  }

  if (response.status === 401 && !_isRetry) {
    const refreshed = await tryRefreshSession();
    if (refreshed) {
      return request(method, path, { body, params, formData, skipAuthRedirect, _isRetry: true });
    }
  }

  if (response.status === 401) {
    clearStoredSession();
    if (typeof window !== 'undefined' && window.location.pathname !== '/login') {
      window.location.href = '/login';
    }
    throw new ApiError(payload?.error || 'Session expired. Please log in again.', 401, payload?.details || null);
  }

  if (!response.ok) {
    const message = payload?.error || `Request failed with status ${response.status}`;
    throw new ApiError(message, response.status, payload?.details || null);
  }

  return payload;
}

/**
 * The shared API client.
 */
export const apiClient = {
  get: (path, params, options) => request('GET', path, { params, ...options }),
  post: (path, body, options) => request('POST', path, { body, ...options }),
  put: (path, body, options) => request('PUT', path, { body, ...options }),
  patch: (path, body, options) => request('PATCH', path, { body, ...options }),
  delete: (path, options) => request('DELETE', path, { ...options }),
  upload: (path, formData, options) => request('POST', path, { formData, ...options }),
};

export { API_BASE_URL };
