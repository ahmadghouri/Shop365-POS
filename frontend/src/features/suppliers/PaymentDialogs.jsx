import { useState } from 'react';
import { toast } from 'sonner';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { FormDialog } from '@/components/FormDialog';
import { FormField } from '@/components/form/FormField';
import { MoneyInput } from '@/components/form/MoneyInput';
import { useSettings } from '@/features/settings/use-settings';
import { formatMoney } from '@/lib/format';
import { createRequestId } from '@/lib/request-id';
import { fieldErrorsFromApi } from '@/lib/validation';
import { useRecordSupplierPayment, useVoidSupplierPayment } from './use-suppliers';

// Each dialog is mounted only while open, so every opening starts with a fresh form.

/** Cash paid to `supplier`. One request id per opening, so a retry never pays twice. */
export function RecordPaymentDialog({ supplier, onClose }) {
  const { data: settings } = useSettings();
  const recordPayment = useRecordSupplierPayment();
  const [clientRequestId] = useState(createRequestId);
  const [amount, setAmount] = useState(null);
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState({});
  const money = (paisa) => formatMoney(paisa, settings?.currencyLabel);

  function validateAmount() {
    if (!amount) return 'Enter an amount';
    if (amount > supplier.balance) {
      return `This is more than the balance of ${money(supplier.balance)}`;
    }
    return null;
  }

  async function handleSubmit() {
    const amountError = validateAmount();
    if (amountError) {
      setErrors({ amount: amountError });
      return;
    }

    try {
      await recordPayment.mutateAsync({
        supplierId: supplier.id,
        clientRequestId,
        amount,
        note: note.trim() || undefined,
      });
      toast.success(`Payment of ${money(amount)} recorded.`);
      onClose();
    } catch (error) {
      setErrors(fieldErrorsFromApi(error));
    }
  }

  return (
    <FormDialog
      open
      onOpenChange={onClose}
      title="Record payment"
      description={`Cash paid to ${supplier.name}. Balance: ${money(supplier.balance)}.`}
      submitLabel="Record payment"
      pendingLabel="Saving..."
      pending={recordPayment.isPending}
      error={recordPayment.error}
      onSubmit={handleSubmit}
    >
      <FormField label="Amount" error={errors.amount}>
        <MoneyInput
          currencyLabel={settings?.currencyLabel}
          value={amount}
          onChange={(next) => {
            setAmount(next);
            setErrors({});
          }}
        />
      </FormField>
      <FormField label="Note (optional)" error={errors.note}>
        <Input
          autoComplete="off"
          maxLength={500}
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      </FormField>
    </FormDialog>
  );
}

/** Cancels a payment, so the amount is owed again. */
export function VoidPaymentDialog({ supplierId, payment, onClose }) {
  const { data: settings } = useSettings();
  const voidPayment = useVoidSupplierPayment();
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState({});
  const amount = formatMoney(payment.amount, settings?.currencyLabel);

  async function handleSubmit() {
    if (!reason.trim()) {
      setErrors({ reason: 'Reason is required' });
      return;
    }

    try {
      await voidPayment.mutateAsync({ supplierId, paymentId: payment.id, reason: reason.trim() });
      toast.success(`${payment.paymentNumber} was voided.`);
      onClose();
    } catch (error) {
      setErrors(fieldErrorsFromApi(error));
    }
  }

  return (
    <FormDialog
      open
      onOpenChange={onClose}
      title={`Void ${payment.paymentNumber}?`}
      description={`${amount} will be owed to the supplier again. This cannot be undone.`}
      submitLabel="Void payment"
      submitVariant="destructive"
      pendingLabel="Voiding..."
      pending={voidPayment.isPending}
      error={voidPayment.error}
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
