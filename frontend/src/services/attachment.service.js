import { apiRequest } from '@/lib/api-client';

/** Photos (receipts, bank slips) stored on the server. */
export const attachmentService = {
  /** `image` is a Blob (already resized), sent as raw bytes. Resolves to `{ attachment }`. */
  upload: (image) => apiRequest('/attachments', { method: 'POST', body: image }),

  /** The photo itself as a Blob, loaded with the signed-in user's token. */
  fetchBlob: (attachmentId, { signal } = {}) =>
    apiRequest(`/attachments/${encodeURIComponent(attachmentId)}`, { responseType: 'blob', signal }),
};
