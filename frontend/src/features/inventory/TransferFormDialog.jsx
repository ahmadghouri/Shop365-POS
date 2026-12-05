import { useState } from 'react';
import { toast } from 'sonner';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { FormDialog } from '@/components/FormDialog';
import { FormField } from '@/components/form/FormField';
import { linesError } from '@/features/products/form-rows';
import { lineErrorMessage } from '@/features/products/line-errors';
import { LineItemsEditor } from '@/features/products/LineItemsEditor';
import { createRequestId } from '@/lib/request-id';
import { LOCATION_LABELS } from './inventory-labels';
import { useCreateTransfer } from './use-inventory';

const OTHER_LOCATION = { warehouse: 'shop', shop: 'warehouse' };

const shopOnlyError = (product) =>
  product.shopOnly
    ? `${product.name} is kept in the shop only, so it cannot be transferred.`
    : null;

// Radix closes on Esc before the search sees it; a non-empty search clears itself instead.
function keepOpenWhileSearching(event) {
  if (event.target.matches('[cmdk-input]') && event.target.value) {
    event.preventDefault();
  }
}

/** Moves stock between the warehouse and the shop in one step. Mounted only while open. */
export function TransferFormDialog({ onClose }) {
  const createTransfer = useCreateTransfer();
  // One id per opening, so a retried request is not applied twice.
  const [clientRequestId] = useState(createRequestId);
  const [from, setFrom] = useState('warehouse');
  const [lines, setLines] = useState([]);
  const [note, setNote] = useState('');
  const [message, setMessage] = useState(null);
  const to = OTHER_LOCATION[from];

  async function handleSubmit() {
    const problem = linesError(lines);
    if (problem) {
      setMessage(problem);
      return;
    }
    setMessage(null);

    try {
      const { transfer } = await createTransfer.mutateAsync({
        clientRequestId,
        from,
        to,
        items: lines.map(({ productId, quantity }) => ({ productId, quantity })),
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      toast.success(`Transfer ${transfer.transferNumber} is done.`);
      onClose();
    } catch (error) {
      setMessage(lineErrorMessage(error, lines));
    }
  }

  return (
    <FormDialog
      open
      onOpenChange={onClose}
      title="New transfer"
      description="Stock moves at once: it leaves one location and arrives at the other."
      submitLabel={`Move to ${LOCATION_LABELS[to].toLowerCase()}`}
      pendingLabel="Moving..."
      pending={createTransfer.isPending}
      error={message}
      onSubmit={handleSubmit}
      onEscapeKeyDown={keepOpenWhileSearching}
      className="sm:max-w-3xl"
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Select value={from} onValueChange={setFrom}>
          <FormField label="From">
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
          </FormField>
          <SelectContent>
            {Object.entries(LOCATION_LABELS).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <FormField label="To">
          <Input value={LOCATION_LABELS[to]} readOnly />
        </FormField>
      </div>
      <LineItemsEditor lines={lines} onChange={setLines} productError={shopOnlyError} />
      <FormField label="Note (optional)">
        <Input maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} />
      </FormField>
    </FormDialog>
  );
}
