import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { LOCATION_LABELS } from './inventory-labels';
import { itemsText } from './processing-format';
import { useCancelProcessing } from './use-inventory';

/** Puts the sent items back into stock after a confirmation. Mounted only while open. */
export function CancelProcessingDialog({ order, onClose }) {
  const cancelProcessing = useCancelProcessing();
  const location = LOCATION_LABELS[order.fromLocation].toLowerCase();

  async function cancel() {
    try {
      await cancelProcessing.mutateAsync(order.id);
      toast.success(`${order.processingNumber} was cancelled.`);
    } catch (error) {
      toast.error(error.message);
    }
  }

  return (
    <ConfirmDialog
      open
      onOpenChange={onClose}
      title={`Cancel ${order.processingNumber}?`}
      description={`${itemsText(order.inputs)} go back to the ${location} stock.`}
      confirmLabel="Cancel processing"
      cancelLabel="Keep it"
      destructive
      onConfirm={cancel}
    />
  );
}
