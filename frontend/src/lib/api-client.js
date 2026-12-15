import { env } from '@/config/env';

/**
 * Shared HTTP client for the backend API (native fetch).
 *
 * - The access token lives in memory only (never localStorage), which
 *   limits what an XSS bug could steal.
 * - The refresh token is an httpOnly cookie handled by the browser.
 * - On a 401, the client refreshes once and retries the request. Only a refresh the server
 *   refuses (401) ends the session; a busy (429) or failing server leaves it signed in.
 * - Concurrent refreshes share one request ("single flight"), because the
 *   backend rotates the refresh token on every refresh.
 */

export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/** A request that got no response at all (offline, or the server cannot be reached). */
export function isNetworkError(error) {
  return error instanceof ApiError && error.code === 'NETWORK_ERROR';
}

let accessToken = null;
let refreshPromise = null;
let serverReachable = true;
const sessionExpiredListeners = new Set();
const permissionDeniedListeners = new Set();
const reachabilityListeners = new Set();

export function getAccessToken() {
  return accessToken;
}

export function setAccessToken(token) {
  accessToken = token ?? null;
}

/** Called when the session can no longer be refreshed. Returns an unsubscribe function. */
export function onSessionExpired(listener) {
  sessionExpiredListeners.add(listener);
  return () => sessionExpiredListeners.delete(listener);
}

function notifySessionExpired() {
  sessionExpiredListeners.forEach((listener) => listener());
}

/** False from a request that got no response until the next one that does. */
export function isServerReachable() {
  return serverReachable;
}

/** Called when `isServerReachable()` changes. Returns an unsubscribe function. */
export function onReachabilityChange(listener) {
  reachabilityListeners.add(listener);
  return () => reachabilityListeners.delete(listener);
}

function setServerReachable(reachable) {
  if (reachable !== serverReachable) {
    serverReachable = reachable;
    reachabilityListeners.forEach((listener) => listener());
  }
}

/** Called when the owner has turned an action off for this user. Returns an unsubscribe. */
export function onPermissionDenied(listener) {
  permissionDeniedListeners.add(listener);
  return () => permissionDeniedListeners.delete(listener);
}

async function parseResponse(response, responseType) {
  if (response.status === 204) {
    return null;
  }
  if (response.ok && responseType === 'blob') {
    return response.blob();
  }

  const body = await response.json().catch(() => null);

  if (!response.ok) {
    throw new ApiError(
      response.status,
      body?.error?.code ?? 'HTTP_ERROR',
      body?.error?.message ?? 'Something went wrong. Please try again.',
      body?.error?.details,
    );
  }

  return body?.data ?? null;
}

/** `responseType: 'blob'` resolves to the response bytes (for example a photo) instead of `data`. */
async function send(path, { method = 'GET', body, auth = true, signal, responseType } = {}) {
  const headers = { Accept: 'application/json' };
  // Blobs (for example images) are sent as-is with their own type; everything else as JSON.
  const isBlob = typeof Blob !== 'undefined' && body instanceof Blob;
  if (body !== undefined) {
    headers['Content-Type'] = isBlob ? body.type : 'application/json';
  }
  if (auth && accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }

  let response;
  try {
    response = await fetch(`${env.apiBaseUrl}${path}`, {
      method,
      headers,
      body: body === undefined || isBlob ? body : JSON.stringify(body),
      credentials: 'include',
      signal,
    });
  } catch (error) {
    if (error?.name === 'AbortError') {
      throw error;
    }
    setServerReachable(false);
    throw new ApiError(0, 'NETWORK_ERROR', 'Unable to reach the server. Check your connection.');
  }

  setServerReachable(true);
  return parseResponse(response, responseType);
}

/** True when the server refused the session itself, so it cannot be refreshed again. */
export const isSessionRefused = (error) => error instanceof ApiError && error.status === 401;

// Another tab sharing the cookie may have just rotated it; a second try sends the new one.
const REFRESH_CONFLICT_RETRY_MS = 300;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function sendRefresh() {
  return send('/auth/refresh', { method: 'POST', auth: false }).catch(async (error) => {
    if (error.code !== 'REFRESH_CONFLICT') {
      throw error;
    }
    await wait(REFRESH_CONFLICT_RETRY_MS);
    return send('/auth/refresh', { method: 'POST', auth: false });
  });
}

/** Exchanges the refresh cookie for a new access token. Resolves to `{ user, accessToken }`. */
export function refreshSession() {
  refreshPromise ??= sendRefresh()
    .then((data) => {
      setAccessToken(data.accessToken);
      return data;
    })
    .catch((error) => {
      if (isSessionRefused(error)) {
        setAccessToken(null);
      }
      throw error;
    })
    .finally(() => {
      refreshPromise = null;
    });

  return refreshPromise;
}

/**
 * Sends an API request. Authenticated requests that fail with 401 are
 * retried once after refreshing the session.
 */
export async function apiRequest(path, options = {}) {
  try {
    return await send(path, options);
  } catch (error) {
    if (error instanceof ApiError && error.code === 'PERMISSION_DENIED') {
      permissionDeniedListeners.forEach((listener) => listener());
    }
    const shouldRefresh =
      options.auth !== false && error instanceof ApiError && error.status === 401;
    if (!shouldRefresh) {
      throw error;
    }

    try {
      await refreshSession();
    } catch (refreshError) {
      // Only a refused session signs out; a busy or unreachable server keeps it for a later try.
      // Callers still get the 401, so work such as offline bills waits instead of failing.
      if (isSessionRefused(refreshError)) {
        notifySessionExpired();
      }
      throw error;
    }

    return send(path, options);
  }
}
