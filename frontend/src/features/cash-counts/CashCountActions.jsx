import { useState } from 'react';
import { Check, X } from 'lucide-react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { FormDialog } from '@/components/FormDialog';
import { FormField } from '@/components/form/FormField';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { PAYMENT_METHOD_LABELS } from '@/features/sales/payment-methods';
import { formatMoney } from '@/lib/format';
import { MissingSalesAccounts } from './MissingSalesAccounts';
import {
  useApproveCashCount,
  useMissingSalesAccounts,
  useRejectCashCount,
} from './use-cash-counts';

const listFormat = new Intl.ListFormat('en', { type: 'conjunction' });

/** What approving `count` sends by `method`: the handed-over cash, or the period's takings. */
const approvalAmount = (count, method) =>
  method === 'cash' ? count.handedOver : count.takings[method];

/** The payment methods approving `count` sends money by. */
const methodsOf = (count) =>
  Object.keys(PAYMENT_METHOD_LABELS).filter((method) => approvalAmount(count, method) !== 0);

/** "Approving sends Rs 770 cash handed over and Rs 300 JazzCash from Ali's count to ...". */
function approvalText(count, currencyLabel) {
  const amounts = methodsOf(count).map((method) => {
    const amount = formatMoney(approvalAmount(count, method), currencyLabel);
    const what = method === 'cash' ? 'cash handed over' : PAYMENT_METHOD_LABELS[method];
    return `${amount} ${what}`;
  });
  return amounts.length > 0
    ? `Approving sends ${listFormat.format(amounts)} from ${count.cashier.name}'s count to the accounts set in Settings.`
    : `${count.cashier.name} kept all the cash in the drawer, so no money moves.`;
}

function RejectDialog({ count, onClose }) {
  const reject = useRejectCashCount();
  const [note, setNote] = useState('');

  async function handleSubmit() {
    try {
      await reject.mutateAsync({ id: count.id, note: note.trim() || undefined });
      toast.success(`The count of ${count.cashier.name} was rejected.`);
      onClose();
    } catch {
      // The dialog shows the request error.
    }
  }

  return (
    <FormDialog
      open
      onOpenChange={onClose}
      title="Reject this cash count?"
      description={`No money moves. ${count.cashier.name} sees the reason and can count again.`}
      submitLabel="Reject count"
      submitVariant="destructive"
      pendingLabel="Rejecting..."
      pending={reject.isPending}
      error={reject.error}
      onSubmit={handleSubmit}
    >
      <FormField label="Reason (optional)">
        <Textarea maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} />
      </FormField>
    </FormDialog>
  );
}

/** Approve and Reject buttons for a count waiting for approval. Management only. */
export function CashCountActions({ count, currencyLabel }) {
  const approve = useApproveCashCount();
  const methods = methodsOf(count);
  const missing = useMissingSalesAccounts(methods);
  const [dialog, setDialog] = useState(null);
  const closeDialog = () => setDialog(null);

  async function handleApprove() {
    try {
      await approve.mutateAsync(count.id);
      toast.success(`The count of ${count.cashier.name} is approved and its money is in the accounts.`);
    } catch (error) {
      toast.error(error.message);
    }
  }

  return (
    <div className="flex justify-end gap-2">
      <Button
        variant="outline"
        size="sm"
        disabled={approve.isPending}
        onClick={() => setDialog('approve')}
      >
        <Check aria-hidden="true" />
        Approve
      </Button>
      <Button
        variant="ghost"
        size="sm"
        disabled={approve.isPending}
        onClick={() => setDialog('reject')}
      >
        <X aria-hidden="true" />
        Reject
      </Button>
      <ConfirmDialog
        open={dialog === 'approve'}
        onOpenChange={closeDialog}
        title="Approve this cash count?"
        description={approvalText(count, currencyLabel)}
        details={<MissingSalesAccounts methods={methods} />}
        confirmLabel="Approve"
        confirmDisabled={missing?.length > 0}
        onConfirm={handleApprove}
      />
      {dialog === 'reject' && <RejectDialog count={count} onClose={closeDialog} />}
    </div>
  );
}
