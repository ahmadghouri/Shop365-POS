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
import { useRecordCustomerPayment, useVoidCustomerPayment } from './use-customers';

// Each dialog is mounted only while open, so every opening starts with a fresh form.

/** Cash received from `customer` against their khata. One request id per opening. */
export function RecordPaymentDialog({ customer, onClose }) {
  const { data: settings } = useSettings();
  const recordPayment = useRecordCustomerPayment();
  const [clientRequestId] = useState(createRequestId);
  const [amount, setAmount] = useState(null);
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState({});
  const money = (paisa) => formatMoney(paisa, settings?.currencyLabel);

  async function handleSubmit() {
    if (!amount) {
      setErrors({ amount: 'Enter an amount' });
      return;
    }
    if (amount > customer.balance) {
      setErrors({ amount: `This is more than the ${money(customer.balance)} they owe` });
      return;
    }

    try {
      await recordPayment.mutateAsync({
        customerId: customer.id,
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
      description={`Cash from ${customer.name}, who owes ${money(customer.balance)}.`}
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

/** Cancels a payment, so the customer owes the amount again. */
export function VoidPaymentDialog({ customerId, payment, onClose }) {
  const { data: settings } = useSettings();
  const voidPayment = useVoidCustomerPayment();
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState({});
  const amount = formatMoney(payment.amount, settings?.currencyLabel);

  async function handleSubmit() {
    if (!reason.trim()) {
      setErrors({ reason: 'Reason is required' });
      return;
    }

    try {
      await voidPayment.mutateAsync({ customerId, paymentId: payment.id, reason: reason.trim() });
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
      description={`The customer will owe ${amount} again. This cannot be undone.`}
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
