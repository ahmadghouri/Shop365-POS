import { useState } from 'react';
import { Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import { FormDialog } from '@/components/FormDialog';
import { FormField } from '@/components/form/FormField';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useAuth } from '@/features/auth/auth-context';
import { LOCATION_LABELS } from '@/features/inventory/inventory-labels';
import { linesError } from '@/features/products/form-rows';
import { lineErrorMessage } from '@/features/products/line-errors';
import { LineItemsEditor } from '@/features/products/LineItemsEditor';
import { createRequestId } from '@/lib/request-id';
import { useCreateWriteOff } from './use-write-offs';
import { WRITE_OFF_REASON_LABELS } from './write-off-labels';

// Damaged or expired goods a supplier takes back are not a loss: they go back as a supplier return.
const SUPPLIER_MAY_TAKE_BACK = ['damage', 'expiry'];

// Radix closes on Esc before the search sees it; a non-empty search clears itself instead.
function keepOpenWhileSearching(event) {
  if (event.target.matches('[cmdk-input]') && event.target.value) {
    event.preventDefault();
  }
}

function ChoiceField({ label, value, options, onChange }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <FormField label={label}>
        <SelectTrigger className="w-full">
          <SelectValue />
        </SelectTrigger>
      </FormField>
      <SelectContent>
        {Object.entries(options).map(([key, text]) => (
          <SelectItem key={key} value={key}>
            {text}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/**
 * Asks to take dead, damaged or expired stock out. It waits for a manager or the owner; the
 * owner's own is approved at once. Mounted only while open.
 */
export function WriteOffFormDialog({ onClose }) {
  const { user } = useAuth();
  const isOwner = user.role === 'super_admin';
  const createWriteOff = useCreateWriteOff();
  // One id per opening, so a retried request is not sent twice.
  const [clientRequestId] = useState(createRequestId);
  const [location, setLocation] = useState('shop');
  const [reason, setReason] = useState('damage');
  const [lines, setLines] = useState([]);
  const [note, setNote] = useState('');
  const [message, setMessage] = useState(null);

  const shopOnlyError = (product) =>
    location === 'warehouse' && product.shopOnly
      ? `${product.name} is kept in the shop only, so it has no warehouse stock.`
      : null;

  async function handleSubmit() {
    const problem = linesError(lines);
    if (problem) {
      setMessage(problem);
      return;
    }
    setMessage(null);

    try {
      const { writeOff } = await createWriteOff.mutateAsync({
        clientRequestId,
        items: lines.map(({ productId, quantity }) => ({ productId, location, quantity, reason })),
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      toast.success(
        writeOff.status === 'approved'
          ? `${writeOff.writeOffNumber} is approved and the stock is taken out.`
          : `${writeOff.writeOffNumber} is sent for approval. Stock changes once it is approved.`,
      );
      onClose();
    } catch (error) {
      setMessage(lineErrorMessage(error, lines));
    }
  }

  return (
    <FormDialog
      open
      onOpenChange={onClose}
      title="New write-off"
      description={
        isOwner
          ? 'Dead, damaged or expired stock. As the owner, yours is approved at once.'
          : 'Dead, damaged or expired stock. A manager or the owner approves it; until then the stock does not change.'
      }
      submitLabel={isOwner ? 'Write off stock' : 'Send for approval'}
      pendingLabel="Sending..."
      pending={createWriteOff.isPending}
      error={message}
      onSubmit={handleSubmit}
      onEscapeKeyDown={keepOpenWhileSearching}
      className="sm:max-w-3xl"
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <ChoiceField label="Reason" value={reason} options={WRITE_OFF_REASON_LABELS} onChange={setReason} />
        <ChoiceField label="From" value={location} options={LOCATION_LABELS} onChange={setLocation} />
      </div>
      {SUPPLIER_MAY_TAKE_BACK.includes(reason) && (
        <Alert>
          <Undo2 aria-hidden="true" />
          <AlertDescription>
            Will the supplier take these back or replace them? Then do not write them off: ask a
            manager to record a supplier return (open the supplier, then Returns), so the value
            comes off what we owe them instead of becoming a loss.
          </AlertDescription>
        </Alert>
      )}
      <LineItemsEditor lines={lines} onChange={setLines} productError={shopOnlyError} />
      <FormField label="Note (optional)">
        <Input
          maxLength={500}
          placeholder="What happened"
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      </FormField>
    </FormDialog>
  );
}
