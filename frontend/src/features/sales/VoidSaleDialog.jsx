import { useState } from 'react';
import { FormDialog } from '@/components/FormDialog';
import { FormField } from '@/components/form/FormField';
import { Textarea } from '@/components/ui/textarea';
import { fieldErrorsFromApi } from '@/lib/validation';
import { useVoidSale } from './use-sales';

export const MAX_REASON_LENGTH = 200;

/** Cancels a whole sale; its stock goes back to the shop. Mount it only while open. */
export function VoidSaleDialog({ sale, onClose }) {
  const voidSale = useVoidSale();
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState(null);

  function handleSubmit() {
    const trimmed = reason.trim();
    if (!trimmed) {
      setReasonError('Reason is required');
      return;
    }
    voidSale.mutate({ saleId: sale.id, reason: trimmed }, { onSuccess: onClose });
  }

  return (
    <FormDialog
      open
      onOpenChange={onClose}
      title={`Void ${sale.invoiceNo}?`}
      description="The sale is cancelled and every item goes back to shop stock. This cannot be undone."
      submitLabel="Void sale"
      pendingLabel="Voiding"
      submitVariant="destructive"
      pending={voidSale.isPending}
      error={voidSale.error}
      onSubmit={handleSubmit}
    >
      <FormField label="Reason" error={reasonError ?? fieldErrorsFromApi(voidSale.error).reason}>
        <Textarea
          value={reason}
          maxLength={MAX_REASON_LENGTH}
          onChange={(event) => {
            setReason(event.target.value);
            setReasonError(null);
          }}
        />
      </FormField>
    </FormDialog>
  );
}
