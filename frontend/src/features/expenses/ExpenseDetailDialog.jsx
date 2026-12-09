import { useState } from 'react';
import { Ban } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { DataTable } from '@/components/data-table/DataTable';
import { DetailList } from '@/components/DetailList';
import { FormDialog } from '@/components/FormDialog';
import { FormField } from '@/components/form/FormField';
import { QueryState } from '@/components/QueryState';
import { StatusBadge } from '@/components/StatusBadge';
import { PhotoGallery } from '@/features/attachments/PhotoGallery';
import { useAuth } from '@/features/auth/auth-context';
import { LOCATION_LABELS } from '@/features/inventory/inventory-labels';
import { useSettings } from '@/features/settings/use-settings';
import { formatDateTime, formatMoney, formatQuantity } from '@/lib/format';
import { fieldErrorsFromApi } from '@/lib/validation';
import { useExpense, useVoidExpense } from './use-expenses';

/** Cancels an expense: the items go back to stock and the money back to its account. */
function VoidExpenseDialog({ expense, onClose }) {
  const voidExpense = useVoidExpense();
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState({});

  async function handleSubmit() {
    if (!reason.trim()) {
      setErrors({ reason: 'Reason is required' });
      return;
    }

    try {
      await voidExpense.mutateAsync({ expenseId: expense.id, reason: reason.trim() });
      toast.success(`${expense.expenseNumber} was voided.`);
      onClose();
    } catch (error) {
      setErrors(fieldErrorsFromApi(error));
    }
  }

  return (
    <FormDialog
      open
      onOpenChange={onClose}
      title={`Void ${expense.expenseNumber}?`}
      description="Its items go back to stock and its money back to the account. This cannot be undone."
      submitLabel="Void"
      submitVariant="destructive"
      pendingLabel="Voiding..."
      pending={voidExpense.isPending}
      error={voidExpense.error}
      onSubmit={handleSubmit}
    >
      <FormField label="Reason" error={errors.reason}>
        <Textarea
          maxLength={200}
          value={reason}
          onChange={(event) => {
            setReason(event.target.value);
            setErrors({});
          }}
        />
      </FormField>
    </FormDialog>
  );
}

/** One expense with its items and photos. A super admin can void it from here. */
export function ExpenseDetailDialog({ expenseId, onClose }) {
  const { user } = useAuth();
  const { data: settings } = useSettings();
  const expenseQuery = useExpense(expenseId);
  const [voiding, setVoiding] = useState(false);
  const money = (paisa) => formatMoney(paisa, settings?.currencyLabel);
  const expense = expenseQuery.data;

  if (voiding) {
    return <VoidExpenseDialog expense={expense} onClose={() => setVoiding(false)} />;
  }

  const itemColumns = [
    { id: 'product', header: 'Product', className: 'font-medium', cell: (item) => item.productName },
    { id: 'from', header: 'From', cell: (item) => LOCATION_LABELS[item.location] },
    {
      id: 'quantity',
      header: 'Quantity',
      className: 'text-right tabular-nums',
      cell: (item) => formatQuantity(item.quantity, item.unitType),
    },
  ];
  if (expense?.itemsCost !== undefined) {
    itemColumns.push({
      id: 'cost',
      header: 'Cost',
      className: 'text-right tabular-nums',
      cell: (item) => money(item.cost),
    });
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-2xl"
        aria-describedby={undefined}
      >
        <DialogHeader className="pr-6">
          <DialogTitle>{expense ? `Expense ${expense.expenseNumber}` : 'Expense'}</DialogTitle>
        </DialogHeader>
        <QueryState query={expenseQuery}>
          {(loaded) => (
            <div className="grid gap-4">
              <DetailList
                items={[
                  ['Status', <StatusBadge key="status" status={loaded.status} />],
                  ['Category', loaded.category],
                  ['Paid to', loaded.paidTo],
                  ['Amount', loaded.amount > 0 && money(loaded.amount)],
                  ['From account', loaded.account?.name],
                  ['Date and time', formatDateTime(loaded.paidAt, settings?.timezone)],
                  ['Reference', loaded.reference],
                  ['Items at cost', loaded.itemsCost > 0 && money(loaded.itemsCost)],
                  ['Added by', loaded.createdBy?.name],
                  ['Note', loaded.note],
                  ['Void reason', loaded.voidReason],
                ]}
              />
              {loaded.items.length > 0 && (
                <DataTable
                  caption="Items from stock"
                  columns={itemColumns}
                  rows={loaded.items.map((item, index) => ({ ...item, id: index }))}
                />
              )}
              <PhotoGallery attachments={loaded.attachments} />
              {user?.role === 'super_admin' && loaded.status === 'completed' && (
                <Button variant="destructive" className="w-fit" onClick={() => setVoiding(true)}>
                  <Ban aria-hidden="true" />
                  Void expense
                </Button>
              )}
            </div>
          )}
        </QueryState>
      </DialogContent>
    </Dialog>
  );
}
