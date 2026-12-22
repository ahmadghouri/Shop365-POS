// Only VITE_* variables are exposed to the browser. Never put secrets here.
export const env = Object.freeze({
  apiBaseUrl: import.meta.env.VITE_API_BASE_URL || '/api',
  // The Shop365 online store pages; off unless set to "true" (with ONLINE_STORE_ENABLED on the API).
  onlineStoreEnabled: import.meta.env.VITE_ONLINE_STORE_ENABLED === 'true',
});
