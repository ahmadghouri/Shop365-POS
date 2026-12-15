import { useCallback, useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  clearSessionUser,
  clearSignOutPending,
  isSignOutPending,
  loadSessionUser,
  markSignOutPending,
  saveSessionUser,
} from '@/features/offline/offline-store';
import {
  isNetworkError,
  isSessionRefused,
  onPermissionDenied,
  onSessionExpired,
  setAccessToken,
} from '@/lib/api-client';
import { authService } from '@/services/auth.service';
import { AuthContext } from './auth-context';

const SIGNED_OUT = { status: 'unauthenticated', user: null };
// After signing out on purpose, the next sign in starts at home instead of the last page.
const LOGGED_OUT = { ...SIGNED_OUT, loggedOut: true };
/** How often an offline session tries to get a real session again. */
const OFFLINE_RETRY_INTERVAL = 30 * 1000;

// Without internet the server keeps the session, so its refresh cookie could bring it back.
function rememberOfflineSignOut(error) {
  if (isNetworkError(error)) {
    markSignOutPending();
  }
  throw error;
}

/** Ends on the server a sign out made offline; it keeps waiting while there is no response. */
async function sendPendingSignOut() {
  if (!(await isSignOutPending())) {
    return;
  }
  try {
    await authService.logout();
  } catch (error) {
    if (isNetworkError(error)) {
      return;
    }
  }
  clearSignOutPending();
}

export function AuthProvider({ children }) {
  const queryClient = useQueryClient();
  const [state, setState] = useState({ status: 'loading', user: null });

  // Cached server data belongs to the signed-in user, so it is dropped with the session.
  // The offline queue stays: its bills sync when their user signs in again.
  const endSession = useCallback((nextState = SIGNED_OUT) => {
    setAccessToken(null);
    clearSessionUser();
    setState(nextState);
    queryClient.clear();
  }, [queryClient]);

  // Restore the session from the refresh cookie on first load, after any offline sign out.
  // Unless the server refused the session (401), as without internet or with a busy server (429),
  // the till opens offline for the user saved on this device and keeps retrying.
  useEffect(() => {
    let active = true;

    sendPendingSignOut()
      .then(() => authService.refresh())
      .then((data) => {
        if (active) setState({ status: 'authenticated', user: data.user });
      })
      .catch(async (error) => {
        const user = isSessionRefused(error) ? null : await loadSessionUser();
        if (isSessionRefused(error)) clearSessionUser();
        if (active) setState(user ? { status: 'authenticated', user, offline: true } : SIGNED_OUT);
      });

    const unsubscribe = onSessionExpired(() => endSession());

    return () => {
      active = false;
      unsubscribe();
    };
  }, [endSession]);

  // An offline session gets a real one (a token) as soon as the server answers again.
  useEffect(() => {
    if (!state.offline) {
      return undefined;
    }
    const reconnect = () =>
      authService.refresh().then(
        (data) => setState({ status: 'authenticated', user: data.user }),
        (error) => {
          if (error.status === 401) endSession();
        },
      );
    window.addEventListener('online', reconnect);
    const timer = setInterval(reconnect, OFFLINE_RETRY_INTERVAL);
    return () => {
      window.removeEventListener('online', reconnect);
      clearInterval(timer);
    };
  }, [state.offline, endSession]);

  // The signed-in user (never a token) is saved, so the till can open offline later.
  useEffect(() => {
    if (state.status === 'authenticated' && !state.offline) {
      saveSessionUser(state.user);
    }
  }, [state]);

  const login = useCallback(async (credentials) => {
    await sendPendingSignOut();
    const data = await authService.login(credentials);
    setAccessToken(data.accessToken);
    setState({ status: 'authenticated', user: data.user });
    return data.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await authService.logout().catch(rememberOfflineSignOut);
    } finally {
      endSession(LOGGED_OUT);
    }
  }, [endSession]);

  const logoutAll = useCallback(async () => {
    try {
      await authService.logoutAll().catch(rememberOfflineSignOut);
    } finally {
      endSession(LOGGED_OUT);
    }
  }, [endSession]);

  /** Replaces the signed-in user after a profile change. */
  const updateUser = useCallback((user) => {
    setState((current) =>
      current.status === 'authenticated' ? { ...current, user } : current,
    );
  }, []);

  // Permissions are not in the token, so reload the user when they may have changed.
  useEffect(() => {
    if (state.status !== 'authenticated' || state.offline) {
      return undefined;
    }
    const reloadUser = () =>
      authService.getCurrentUser().then((data) => updateUser(data.user), () => {});
    window.addEventListener('focus', reloadUser);
    const unsubscribe = onPermissionDenied(reloadUser);
    return () => {
      window.removeEventListener('focus', reloadUser);
      unsubscribe();
    };
  }, [state.status, state.offline, updateUser]);

  const value = useMemo(
    () => ({ ...state, login, logout, logoutAll, updateUser }),
    [state, login, logout, logoutAll, updateUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
