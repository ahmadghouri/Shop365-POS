import { useSyncExternalStore } from 'react';

const MOBILE_QUERY = '(max-width: 767px)';

function getMediaQuery() {
  return typeof window.matchMedia === 'function' ? window.matchMedia(MOBILE_QUERY) : null;
}

function subscribe(onChange) {
  const mediaQuery = getMediaQuery();
  mediaQuery?.addEventListener('change', onChange);
  return () => mediaQuery?.removeEventListener('change', onChange);
}

function getSnapshot() {
  return getMediaQuery()?.matches ?? false;
}

/** Whether the viewport is below the `md` breakpoint (the sidebar switches to a sheet). */
export function useIsMobile() {
  return useSyncExternalStore(subscribe, getSnapshot, () => false);
}
