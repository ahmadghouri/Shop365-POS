import { apiRequest } from '@/lib/api-client';

/** The POS link to Shop365. The backend allows it for the super_admin only. */
export const onlineStoreService = {
  get: ({ signal } = {}) => apiRequest('/online-store', { signal }),

  /** Leave `key` out to keep the saved key. Shop365 checks the key before this answers. */
  save: ({ url, key }) => apiRequest('/online-store', { method: 'PUT', body: { url, key } }),

  check: () => apiRequest('/online-store/check', { method: 'POST' }),

  disconnect: () => apiRequest('/online-store', { method: 'DELETE' }),

  /** `{ cash_on_delivery, jazzcash, meezan_bank }`: an account id, or null for "Shop365 online". */
  saveMoneyAccounts: (moneyAccounts) =>
    apiRequest('/online-store/money-accounts', { method: 'PUT', body: moneyAccounts }),
};
