import { apiRequest } from '@/lib/api-client';
import { toQueryString } from '@/lib/query-string';

/** Product categories. The backend allows writes for managers and super admins only. */
export const categoryService = {
  list: ({ status } = {}, { signal } = {}) =>
    apiRequest(`/categories${toQueryString({ status })}`, { signal }),

  create: ({ name }) => apiRequest('/categories', { method: 'POST', body: { name } }),

  /** `changes` is `{ name }` and/or `{ isActive }`. */
  update: (categoryId, changes) =>
    apiRequest(`/categories/${encodeURIComponent(categoryId)}`, { method: 'PATCH', body: changes }),
};
