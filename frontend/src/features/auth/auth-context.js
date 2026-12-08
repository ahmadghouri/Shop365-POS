import { createContext, useContext } from 'react';

export const AuthContext = createContext(null);

/**
 * Returns `{ status, user, offline, login, logout, logoutAll, updateUser }`.
 * `status` is "loading", "authenticated", or "unauthenticated". `offline` is true while the
 * session is the user saved on this device, opened without the internet.
 */
export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used inside <AuthProvider>');
  }
  return context;
}
