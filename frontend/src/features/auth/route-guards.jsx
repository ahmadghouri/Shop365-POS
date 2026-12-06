import { Navigate, Outlet, useLocation } from 'react-router';
import { FullPageLoader } from '@/components/layout/FullPageLoader';
import { useAuth } from './auth-context';
import { can, ROLES } from './roles';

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
 * Use inside `ProtectedRoute`. Renders child routes only for the given roles and permission.
 * This only hides UI; the backend enforces both on every request.
 */
export function RoleRoute({ roles = ROLES, permission }) {
  const { user } = useAuth();

  if (!roles.includes(user?.role) || (permission && !can(user, permission))) {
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
