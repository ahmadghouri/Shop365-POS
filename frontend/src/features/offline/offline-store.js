import { isNetworkError } from '@/lib/api-client';
import { idb } from '@/lib/idb';

/** A saved session opens the till offline for this long after the last sign in or refresh. */
const SESSION_MAX_AGE = 24 * 60 * 60 * 1000;
const DEVICE_CODE_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

const now = () => new Date().toISOString();
// Saving is best effort: without a saved copy the till only loses its offline fallback.
const ignore = () => {};

/**
 * Saves `toCopy(value)` (all of it by default) as the offline copy of `key` and returns `value` as
 * query data `{ value, savedAt, offline }`.
 */
export function saveCopy(key, value, savedAt = now(), toCopy = (all) => all) {
  idb.set('keyval', key, { value: toCopy(value), savedAt }).catch(ignore);
  return { value, savedAt, offline: false };
}

/** Runs `load()` and saves a copy; when it gets no response, returns the saved copy (`offline: true`). */
export async function loadWithCopy(key, load, toCopy) {
  try {
    return saveCopy(key, await load(), undefined, toCopy);
  } catch (error) {
    const saved = isNetworkError(error) ? await idb.get('keyval', key).catch(ignore) : null;
    if (!saved) {
      throw error;
    }
    return { ...saved, offline: true };
  }
}

/** Remembers the signed-in user (never tokens), so the till can open offline. */
export function saveSessionUser(user) {
  idb.set('keyval', 'session', { user, savedAt: now() }).catch(ignore);
}

/** The saved user if saved within the last 24 hours, otherwise null. */
export async function loadSessionUser() {
  const session = await idb.get('keyval', 'session').catch(ignore);
  return session && Date.now() - Date.parse(session.savedAt) < SESSION_MAX_AGE ? session.user : null;
}

export function clearSessionUser() {
  idb.delete('keyval', 'session').catch(ignore);
}

/** Remembers a sign out the server never heard, so its refresh cookie is ended later. */
export const markSignOutPending = () => idb.set('keyval', 'signOut', true).catch(ignore);

export const isSignOutPending = () => idb.get('keyval', 'signOut').then(Boolean, () => false);

export const clearSignOutPending = () => idb.delete('keyval', 'signOut').catch(ignore);

const newDeviceCode = () =>
  Array.from(
    crypto.getRandomValues(new Uint8Array(4)),
    (byte) => DEVICE_CODE_CHARS[byte % DEVICE_CODE_CHARS.length],
  ).join('');

/** The next temporary slip number of this till: OFF-<device code>-<6 digits>. */
export async function nextOfflineNo() {
  const device = await idb.update('keyval', 'device', (current) => ({
    code: current?.code ?? newDeviceCode(),
    lastNo: (current?.lastNo ?? 0) + 1,
  }));
  return `OFF-${device.code}-${String(device.lastNo).padStart(6, '0')}`;
}

/** Offline bills waiting to sync, oldest first. */
export async function listQueue() {
  const items = await idb.getAll('queue');
  return items.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export const putQueueItem = (item) => idb.set('queue', item.id, item);

export const removeQueueItem = (id) => idb.delete('queue', id);
