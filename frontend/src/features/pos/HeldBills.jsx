import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { FormDialog } from '@/components/FormDialog';
import { FormField } from '@/components/form/FormField';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useShortcutKeys } from '@/features/shortcuts/shortcuts';
import { formatDateTime, formatMoney } from '@/lib/format';
import { priceCart } from './use-cart';

const NOTE_MAX_LENGTH = 60;

/** Asks for an optional note, then puts the bill on hold. */
export function HoldBillDialog({ open, onOpenChange, onHold, onCloseAutoFocus }) {
  const [note, setNote] = useState('');
  const keysOf = useShortcutKeys();

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Hold this bill"
      description={`Serve the next customer now. Resume this bill later from Held bills (${keysOf('heldBills')}).`}
      submitLabel="Hold bill"
      onSubmit={() => onHold(note)}
      onCloseAutoFocus={onCloseAutoFocus}
    >
      <FormField label="Name or note (optional)" hint="Helps you find it, e.g. Uncle in a blue shirt.">
        <Input
          value={note}
          maxLength={NOTE_MAX_LENGTH}
          autoComplete="off"
          autoFocus
          onChange={(event) => setNote(event.target.value)}
        />
      </FormField>
    </FormDialog>
  );
}

/** Bills on hold at this till, oldest first, priced at today's prices. */
export function HeldBillsDialog({
  open,
  onOpenChange,
  bills,
  productsById,
  cartHasItems,
  currencyLabel,
  timeZone,
  onResume,
  onRemove,
  onCloseAutoFocus,
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-xl"
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <DialogHeader>
          <DialogTitle>Held bills</DialogTitle>
          <DialogDescription>
            {cartHasItems
              ? 'Resuming a bill puts the bill now on the till on hold.'
              : 'Resume a bill to finish its sale. Prices are today’s prices.'}
          </DialogDescription>
        </DialogHeader>
        {bills.length === 0 ? (
          <p className="text-sm text-muted-foreground">No bills on hold.</p>
        ) : (
          <ul className="grid gap-2">
            {bills.map((bill, index) => {
              const { lines, subtotal } = priceCart(bill.lines, productsById);
              const title = bill.note || `Bill ${index + 1}`;
              return (
                <li key={bill.id} className="flex flex-wrap items-center gap-3 rounded-md border p-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{title}</p>
                    <p className="text-sm text-muted-foreground">
                      {lines.length} {lines.length === 1 ? 'item' : 'items'} ·{' '}
                      {formatDateTime(bill.heldAt, timeZone)} · {bill.heldBy}
                    </p>
                  </div>
                  <span className="font-semibold tabular-nums">
                    {formatMoney(subtotal, currencyLabel)}
                  </span>
                  <div className="flex gap-1">
                    <Button size="sm" aria-label={`Resume ${title}`} onClick={() => onResume(bill.id)}>
                      Resume
                    </Button>
                    <ConfirmDialog
                      title="Delete this held bill?"
                      description="Its items are removed. Nothing was sold."
                      confirmLabel="Delete bill"
                      destructive
                      onConfirm={() => onRemove(bill.id)}
                    >
                      <Button variant="ghost" size="icon" aria-label={`Delete ${title}`}>
                        <Trash2 aria-hidden="true" />
                      </Button>
                    </ConfirmDialog>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
