import { useSyncExternalStore } from 'react';
import { isServerReachable, onReachabilityChange } from '@/lib/api-client';

function subscribe(onChange) {
  window.addEventListener('online', onChange);
  window.addEventListener('offline', onChange);
  const unsubscribe = onReachabilityChange(onChange);
  return () => {
    window.removeEventListener('online', onChange);
    window.removeEventListener('offline', onChange);
    unsubscribe();
  };
}

// The network can be up while the internet is down, so a request without a response counts too.
const getOnline = () => navigator.onLine && isServerReachable();

/** False while the browser is offline or the last request could not reach the server. */
export function useOnline() {
  return useSyncExternalStore(subscribe, getOnline);
}
