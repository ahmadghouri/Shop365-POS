import { apiRequest } from '@/lib/api-client';
import { toQueryString } from '@/lib/query-string';

const userPath = (userId) => `/admin/users/${encodeURIComponent(userId)}`;

/** Staff management. The backend allows these calls for super_admin only. */
export const staffService = {
  getStats: ({ signal } = {}) => apiRequest('/admin/stats', { signal }),

  list: ({ page, limit, search, role, status } = {}, { signal } = {}) =>
    apiRequest(`/admin/users${toQueryString({ page, limit, search, role, status })}`, { signal }),

  create: ({ name, email, password, role }) =>
    apiRequest('/admin/users', { method: 'POST', body: { name, email, password, role } }),

  /** `changes` is `{ name }` and/or `{ isActive }`. */
  update: (userId, changes) => apiRequest(userPath(userId), { method: 'PATCH', body: changes }),

  setPassword: (userId, password) =>
    apiRequest(`${userPath(userId)}/password`, { method: 'PUT', body: { password } }),

  updateRole: (userId, role) =>
    apiRequest(`${userPath(userId)}/role`, { method: 'PATCH', body: { role } }),

  revokeSessions: (userId) => apiRequest(`${userPath(userId)}/sessions`, { method: 'DELETE' }),
};
