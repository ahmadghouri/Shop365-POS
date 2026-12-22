import { apiRequest } from '@/lib/api-client';

/** Shop365 orders of this shop. Open to the owner and to managers with the online store switch. */
export const onlineOrderService = {
  list: ({ view = 'open', page = 1, limit = 50 } = {}, { signal } = {}) =>
    apiRequest(`/online-orders?view=${view}&page=${page}&limit=${limit}`, { signal }),

  /** `status`: confirmed (Accept), preparing (Packing) or cancelled (Reject, with `reason`). */
  changeStatus: ({ orderId, status, reason }) =>
    apiRequest(`/online-orders/${orderId}/status`, {
      method: 'POST',
      body: reason ? { status, reason } : { status },
    }),

  /** `{ printed }`: true only for the first page asking, which prints the slip. */

  /** The shop's own Shop365 riders, with `isOnline` and `busy`. */
  riders: ({ signal } = {}) => apiRequest('/online-orders/riders', { signal }),

  /** Gives a packing order to one of the shop's riders (Shop365 checks the rider). */
  assignRider: ({ orderId, riderId }) =>
    apiRequest(`/online-orders/${orderId}/rider`, { method: 'POST', body: { riderId } }),

  /** Hands the order to the Shop365 platform riders. */
  sendToPlatform: ({ orderId }) =>
    apiRequest(`/online-orders/${orderId}/send-to-platform`, { method: 'POST' }),

  sync: () => apiRequest('/online-orders/sync', { method: 'POST' }),
};
