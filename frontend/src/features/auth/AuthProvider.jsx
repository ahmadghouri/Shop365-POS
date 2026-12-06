import { useCallback, useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { onPermissionDenied, onSessionExpired, setAccessToken } from '@/lib/api-client';
import { authService } from '@/services/auth.service';
import { AuthContext } from './auth-context';

const SIGNED_OUT = { status: 'unauthenticated', user: null };
// After signing out on purpose, the next sign in starts at home instead of the last page.
const LOGGED_OUT = { ...SIGNED_OUT, loggedOut: true };

export function AuthProvider({ children }) {
  const queryClient = useQueryClient();
  const [state, setState] = useState({ status: 'loading', user: null });

  // Cached server data belongs to the signed-in user, so it is dropped with the session.
  const endSession = useCallback((nextState = SIGNED_OUT) => {
    setAccessToken(null);
    setState(nextState);
    queryClient.clear();
  }, [queryClient]);

  // Restore the session from the refresh cookie on first load.
  useEffect(() => {
    let active = true;

    authService
      .refresh()
      .then((data) => {
        if (active) setState({ status: 'authenticated', user: data.user });
      })
      .catch(() => {
        if (active) setState(SIGNED_OUT);
      });

    const unsubscribe = onSessionExpired(() => endSession());

    return () => {
      active = false;
      unsubscribe();
    };
  }, [endSession]);

  const login = useCallback(async (credentials) => {
    const data = await authService.login(credentials);
    setAccessToken(data.accessToken);
    setState({ status: 'authenticated', user: data.user });
    return data.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await authService.logout();
    } finally {
      endSession(LOGGED_OUT);
    }
  }, [endSession]);

  const logoutAll = useCallback(async () => {
    try {
      await authService.logoutAll();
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
    if (state.status !== 'authenticated') {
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
  }, [state.status, updateUser]);

  const value = useMemo(
    () => ({ ...state, login, logout, logoutAll, updateUser }),
    [state, login, logout, logoutAll, updateUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
