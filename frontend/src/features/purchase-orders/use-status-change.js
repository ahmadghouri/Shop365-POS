import { useState } from 'react';
import { toast } from 'sonner';
import { useCancelPurchaseOrder, useOrderPurchaseOrder } from './use-purchase-orders';

/** Orders that can still be received or cancelled. */
export const RECEIVABLE_STATUSES = ['draft', 'ordered'];

// Confirm texts and the success message of each status change.
const STATUS_CHANGES = {
  order: {
    title: 'Mark as ordered?',
    description: 'The order can no longer be edited. You can still receive or cancel it.',
    confirmLabel: 'Mark as ordered',
    success: (poNumber) => `${poNumber} is marked as ordered.`,
  },
  cancel: {
    title: 'Cancel this order?',
    description: 'A cancelled order cannot be received. Nothing changes in stock.',
    confirmLabel: 'Cancel order',
    cancelLabel: 'Keep order',
    destructive: true,
    success: (poNumber) => `${poNumber} was cancelled.`,
  },
};

/**
 * Marks an order as ordered or cancels it after a confirmation.
 * `confirm('order' | 'cancel', order)` opens the dialog; spread `dialogProps` on a `ConfirmDialog`.
 * `pendingId` is the id of the order being changed.
 */
export function useStatusChange() {
  const mutations = { order: useOrderPurchaseOrder(), cancel: useCancelPurchaseOrder() };
  // The last request stays after closing, so the text does not change while the dialog closes.
  const [request, setRequest] = useState({ open: false, action: 'order', order: null });
  const { success, ...texts } = STATUS_CHANGES[request.action];
  const running = Object.values(mutations).find((mutation) => mutation.isPending);

  async function run() {
    try {
      await mutations[request.action].mutateAsync(request.order.id);
      toast.success(success(request.order.poNumber));
    } catch (error) {
      toast.error(error.message);
    }
  }

  return {
    pendingId: running?.variables,
    confirm: (action, order) => setRequest({ open: true, action, order }),
    dialogProps: {
      ...texts,
      open: request.open,
      onOpenChange: (open) => setRequest((current) => ({ ...current, open })),
      onConfirm: run,
    },
  };
}
