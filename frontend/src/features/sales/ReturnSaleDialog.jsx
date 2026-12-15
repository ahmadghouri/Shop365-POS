import { useState } from 'react';
import { toast } from 'sonner';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { FormDialog } from '@/components/FormDialog';
import { FormField } from '@/components/form/FormField';
import { QuantityInput } from '@/components/form/QuantityInput';
import { formatLineQuantity, returnableQuantity, unitSize } from './sale-lines';
import { MAX_REASON_LENGTH } from './VoidSaleDialog';
import { useCreateSaleReturn } from './use-sales';

const limitMessage = (item, quantity) =>
  `${item.name}: only ${formatLineQuantity(item, quantity)} can be returned.`;

/** The server's message, naming each line it found over-returned (another return may have won). */
function returnErrorMessage(error, items) {
  if (error.code !== 'RETURN_EXCEEDS_SOLD' || !error.details) {
    return error.message;
  }
  return error.details
    .map(({ lineId, available }) =>
      limitMessage(items.find((item) => item.id === lineId), available),
    )
    .join(' ');
}

/**
 * Takes items back from a completed sale. The refund is worked out by the server from the price
 * paid after the bill discount. Unticked "Back to stock" (spoiled meat) leaves stock unchanged.
 */
export function ReturnSaleDialog({ sale, onClose, onCloseAutoFocus }) {
  const createReturn = useCreateSaleReturn();
  // Quantities are in base units; a unit line is typed as a whole count of its unit.
  const [lines, setLines] = useState(() =>
    sale.items
      .map((item) => ({
        item,
        size: unitSize(item),
        remaining: returnableQuantity(item),
        quantity: null,
        restock: true,
      }))
      .filter((line) => line.remaining > 0),
  );
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState(null);

  function updateLine(lineId, changes) {
    setLines((current) =>
      current.map((line) => (line.item.id === lineId ? { ...line, ...changes } : line)),
    );
  }

  async function handleSubmit() {
    const chosen = lines.filter((line) => line.quantity > 0);
    const tooMuch = chosen.find((line) => line.quantity > line.remaining);
    if (chosen.length === 0) {
      setMessage('Enter the quantity returned for at least one item.');
      return;
    }
    if (tooMuch) {
      setMessage(limitMessage(tooMuch.item, tooMuch.remaining));
      return;
    }
    if (!reason.trim()) {
      setMessage('Enter the reason for the return.');
      return;
    }
    setMessage(null);

    try {
      await createReturn.mutateAsync({
        saleId: sale.id,
        items: chosen.map((line) => ({
          lineId: line.item.id,
          quantity: line.quantity,
          restock: line.restock,
        })),
        reason: reason.trim(),
      });
      toast.success(`Return recorded for ${sale.invoiceNo}.`);
      onClose();
    } catch (error) {
      setMessage(returnErrorMessage(error, sale.items));
    }
  }

  return (
    <FormDialog
      open
      onOpenChange={onClose}
      title={`Return items from ${sale.invoiceNo}`}
      description="Enter what the customer brings back. Leave an item empty to keep it sold."
      submitLabel="Record return"
      pendingLabel="Saving..."
      pending={createReturn.isPending}
      error={message}
      onSubmit={handleSubmit}
      onCloseAutoFocus={onCloseAutoFocus}
      className="sm:max-w-3xl"
    >
      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Item</TableHead>
              <TableHead className="w-36 sm:w-48">Return</TableHead>
              <TableHead className="whitespace-normal">Back to stock</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {lines.map((line) => (
              <TableRow key={line.item.id}>
                <TableCell className="whitespace-normal">
                  <span className="grid">
                    <span className="font-medium">
                      {line.item.name} {line.item.unitLabel}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      Up to {formatLineQuantity(line.item, line.remaining)}
                    </span>
                  </span>
                </TableCell>
                <TableCell>
                  {line.item.unitId ? (
                    <Input
                      type="number"
                      inputMode="numeric"
                      min={0}
                      max={line.remaining / line.size}
                      step={1}
                      aria-label={`Count of ${line.item.name} ${line.item.unitLabel} returned`}
                      value={line.quantity ? line.quantity / line.size : ''}
                      onChange={(event) => {
                        const count = Math.trunc(Number(event.target.value));
                        updateLine(line.item.id, {
                          quantity: count > 0 ? count * line.size : null,
                        });
                      }}
                    />
                  ) : (
                    <QuantityInput
                      aria-label={`Quantity of ${line.item.name} returned`}
                      unitType={line.item.unitType}
                      value={line.quantity}
                      onChange={(quantity) => updateLine(line.item.id, { quantity })}
                    />
                  )}
                </TableCell>
                <TableCell>
                  <Checkbox
                    aria-label={`Put ${line.item.name} back in stock`}
                    checked={line.restock}
                    onCheckedChange={(checked) =>
                      updateLine(line.item.id, { restock: checked === true })
                    }
                  />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <FormField label="Reason">
        <Textarea
          maxLength={MAX_REASON_LENGTH}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
        />
      </FormField>
    </FormDialog>
  );
}
