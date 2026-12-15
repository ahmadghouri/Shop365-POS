import { useState } from 'react';
import { toast } from 'sonner';
import { Input } from '@/components/ui/input';
import { FormDialog } from '@/components/FormDialog';
import { FilterSelect } from '@/components/data-table/FilterSelect';
import { FormField } from '@/components/form/FormField';
import { LOCATION_LABELS } from '@/features/inventory/inventory-labels';
import { linesError } from '@/features/products/form-rows';
import { lineErrorMessage } from '@/features/products/line-errors';
import { LineItemsEditor } from '@/features/products/LineItemsEditor';
import { useSettings } from '@/features/settings/use-settings';
import { createRequestId } from '@/lib/request-id';
import { useRecordSupplierReturn } from './use-suppliers';

const LOCATION_OPTIONS = Object.entries(LOCATION_LABELS).map(([value, label]) => ({ value, label }));

// Radix closes on Esc before the search sees it; a non-empty search clears itself instead.
function keepOpenWhileSearching(event) {
  if (event.target.matches('[cmdk-input]') && event.target.value) {
    event.preventDefault();
  }
}

/** Sends goods back to `supplier` (a debit note). Mounted only while open. */
export function ReturnItemsDialog({ supplier, onClose }) {
  const { data: settings } = useSettings();
  const recordReturn = useRecordSupplierReturn();
  // One id per opening, so a retried request is not applied twice.
  const [clientRequestId] = useState(createRequestId);
  const [location, setLocation] = useState('warehouse');
  const [lines, setLines] = useState([]);
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState(null);

  const shopOnlyError = (product) =>
    location === 'warehouse' && product.shopOnly
      ? `${product.name} is kept in the shop only. Return it from the shop.`
      : null;

  async function handleSubmit() {
    const problem = linesError(lines);
    if (problem) {
      setMessage(problem);
      return;
    }
    setMessage(null);

    try {
      const { supplierReturn } = await recordReturn.mutateAsync({
        supplierId: supplier.id,
        clientRequestId,
        location,
        items: lines.map(({ productId, quantity, unitCost }) => ({
          productId,
          quantity,
          ...(unitCost === null ? {} : { unitCost }),
        })),
        ...(reason.trim() ? { reason: reason.trim() } : {}),
      });
      toast.success(`Return ${supplierReturn.returnNumber} is recorded.`);
      onClose();
    } catch (error) {
      setMessage(lineErrorMessage(error, lines));
    }
  }

  return (
    <FormDialog
      open
      onOpenChange={onClose}
      title={`Return items to ${supplier.name}`}
      description="Stock goes out now and the total comes off what we owe. Only goods received from this supplier, at most at their last received cost (an empty cost uses it)."
      submitLabel="Record return"
      pendingLabel="Recording..."
      pending={recordReturn.isPending}
      error={message}
      onSubmit={handleSubmit}
      onEscapeKeyDown={keepOpenWhileSearching}
      className="sm:max-w-3xl"
    >
      <FormField label="Return from" className="sm:w-56">
        <FilterSelect
          label="Return from"
          value={location}
          options={LOCATION_OPTIONS}
          onChange={setLocation}
          className="w-full"
        />
      </FormField>
      <LineItemsEditor
        lines={lines}
        onChange={setLines}
        withCost
        currencyLabel={settings?.currencyLabel}
        productError={shopOnlyError}
      />
      <FormField label="Reason (optional)">
        <Input maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} />
      </FormField>
    </FormDialog>
  );
}
