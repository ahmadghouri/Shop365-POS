import { Navigate, Outlet, useLocation } from 'react-router';
import { FullPageLoader } from '@/components/layout/FullPageLoader';
import { useAuth } from './auth-context';
import { canAccess } from './roles';

/** Renders child routes only for signed-in users. */
export function ProtectedRoute() {
  const { status, loggedOut } = useAuth();
  const location = useLocation();

  if (status === 'loading') {
    return <FullPageLoader />;
  }
  if (status === 'unauthenticated') {
    return <Navigate to="/login" replace state={loggedOut ? undefined : { from: location }} />;
  }
  return <Outlet />;
}

/**
 * Use inside `ProtectedRoute`. Renders child routes only for the given roles, permission and
 * access keys (see `canAccess`). This only hides UI; the backend enforces them on every request.
 */
export function RoleRoute(rule) {
  const { user } = useAuth();

  if (!canAccess(user, rule)) {
    return <Navigate to="/" replace />;
  }
  return <Outlet />;
}

/** Renders child routes only for signed-out users; after sign in it returns to the page that asked for it. */
export function PublicOnlyRoute() {
  const { status } = useAuth();
  const location = useLocation();

  if (status === 'loading') {
    return <FullPageLoader />;
  }
  if (status === 'authenticated') {
    return <Navigate to={location.state?.from?.pathname ?? '/'} replace />;
  }
  return <Outlet />;
}
