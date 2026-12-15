import { Outlet } from 'react-router';
import { useSyncEngine } from './use-offline-queue';

/** Layout route around the signed-in app, so offline bills sync from every page. */
export function OfflineSync() {
  useSyncEngine();
  return <Outlet />;
}
