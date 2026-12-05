import { apiRequest } from '@/lib/api-client';

/** Shop settings. Every role can read them; the backend allows changes for super_admin only. */
export const settingsService = {
  get: ({ signal } = {}) => apiRequest('/settings', { signal }),

  /** `changes` holds any of the settings fields. */
  update: (changes) => apiRequest('/settings', { method: 'PATCH', body: changes }),
};
