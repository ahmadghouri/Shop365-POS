import { useState } from 'react';
import { toast } from 'sonner';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { FormDialog } from '@/components/FormDialog';
import { FormField } from '@/components/form/FormField';
import { MoneyInput } from '@/components/form/MoneyInput';
import { PhotoPicker } from '@/features/attachments/PhotoPicker';
import { useSettings } from '@/features/settings/use-settings';
import { useFormState } from '@/hooks/use-form-state';
import { formatMoney } from '@/lib/format';
import { createRequestId } from '@/lib/request-id';
import { collectErrors, fieldErrorsFromApi } from '@/lib/validation';
import { AccountSelect } from './AccountSelect';
import { useAddMoneyIn, useTransferMoney, useVoidAccountEntry } from './use-money-accounts';

// Each dialog is mounted only while open, so every opening starts with a fresh form and one
// request id, so a retry never adds or moves money twice.

/** `datetime-local` text as an ISO time; empty leaves it to the server (now). */
const toIsoTime = (value) => (value ? new Date(value).toISOString() : undefined);

function OccurredAtField({ value, error, onChange }) {
  return (
    <FormField label="Date and time" error={error} hint="Leave empty for now.">
      <Input type="datetime-local" name="occurredAt" value={value} onChange={onChange} />
    </FormField>
  );
}

/** Money added to `account`, e.g. sales banked or the owner's investment, with photos. */
export function MoneyInDialog({ account, onClose }) {
  const { data: settings } = useSettings();
  const addMoneyIn = useAddMoneyIn();
  const [clientRequestId] = useState(createRequestId);
  const [photos, setPhotos] = useState([]);
  const { values, setValues, errors, setErrors, handleChange } = useFormState({
    amount: null,
    note: '',
    occurredAt: '',
  });

  async function handleSubmit() {
    const clientErrors = collectErrors({
      amount: values.amount ? null : 'Enter an amount',
      note: values.note.trim() ? null : 'Say where the money came from',
    });
    if (clientErrors) {
      setErrors(clientErrors);
      return;
    }

    try {
      await addMoneyIn.mutateAsync({
        accountId: account.id,
        clientRequestId,
        amount: values.amount,
        note: values.note.trim(),
        occurredAt: toIsoTime(values.occurredAt),
        attachmentIds: photos.map((photo) => photo.id),
      });
      toast.success(
        `${formatMoney(values.amount, settings?.currencyLabel)} added to ${account.name}.`,
      );
      onClose();
    } catch (error) {
      setErrors(fieldErrorsFromApi(error));
    }
  }

  return (
    <FormDialog
      open
      onOpenChange={onClose}
      title="Money in"
      description={`Money added to ${account.name}, such as sales banked or an investment.`}
      submitLabel="Add money"
      pendingLabel="Saving..."
      pending={addMoneyIn.isPending}
      error={addMoneyIn.error}
      onSubmit={handleSubmit}
    >
      <FormField label="Amount" error={errors.amount}>
        <MoneyInput
          currencyLabel={settings?.currencyLabel}
          value={values.amount}
          onChange={(amount) => {
            setValues((current) => ({ ...current, amount }));
            setErrors({});
          }}
        />
      </FormField>
      <FormField label="Where it came from" error={errors.note}>
        <Input
          name="note"
          autoComplete="off"
          maxLength={500}
          placeholder="Sales banked"
          value={values.note}
          onChange={handleChange}
        />
      </FormField>
      <OccurredAtField value={values.occurredAt} error={errors.occurredAt} onChange={handleChange} />
      <PhotoPicker value={photos} onChange={setPhotos} disabled={addMoneyIn.isPending} />
    </FormDialog>
  );
}

function toAccountError({ fromAccountId, toAccountId }) {
  if (!toAccountId) return 'Choose an account';
  return toAccountId === fromAccountId ? 'Choose two different accounts' : null;
}

/** Moves money between two accounts, e.g. cash deposited in the bank. */
export function MoveMoneyDialog({ fromAccountId = '', onClose }) {
  const { data: settings } = useSettings();
  const transferMoney = useTransferMoney();
  const [clientRequestId] = useState(createRequestId);
  const { values, setValues, errors, setErrors, handleChange } = useFormState({
    fromAccountId,
    toAccountId: '',
    amount: null,
    occurredAt: '',
    note: '',
  });
  const set = (changes) => {
    setValues((current) => ({ ...current, ...changes }));
    setErrors({});
  };

  async function handleSubmit() {
    const clientErrors = collectErrors({
      fromAccountId: values.fromAccountId ? null : 'Choose an account',
      toAccountId: toAccountError(values),
      amount: values.amount ? null : 'Enter an amount',
    });
    if (clientErrors) {
      setErrors(clientErrors);
      return;
    }

    try {
      await transferMoney.mutateAsync({
        clientRequestId,
        fromAccountId: values.fromAccountId,
        toAccountId: values.toAccountId,
        amount: values.amount,
        occurredAt: toIsoTime(values.occurredAt),
        note: values.note.trim() || undefined,
      });
      toast.success(`${formatMoney(values.amount, settings?.currencyLabel)} moved.`);
      onClose();
    } catch (error) {
      setErrors(fieldErrorsFromApi(error));
    }
  }

  return (
    <FormDialog
      open
      onOpenChange={onClose}
      title="Move money"
      description="Money taken from one account and put in another, like cash deposited in the bank."
      submitLabel="Move money"
      pendingLabel="Saving..."
      pending={transferMoney.isPending}
      error={transferMoney.error}
      onSubmit={handleSubmit}
    >
      <FormField label="From" error={errors.fromAccountId}>
        <AccountSelect
          className="w-full"
          value={values.fromAccountId}
          onChange={(next) => set({ fromAccountId: next })}
        />
      </FormField>
      <FormField label="To" error={errors.toAccountId}>
        <AccountSelect
          className="w-full"
          value={values.toAccountId}
          onChange={(next) => set({ toAccountId: next })}
        />
      </FormField>
      <FormField label="Amount" error={errors.amount}>
        <MoneyInput
          currencyLabel={settings?.currencyLabel}
          value={values.amount}
          onChange={(amount) => set({ amount })}
        />
      </FormField>
      <OccurredAtField value={values.occurredAt} error={errors.occurredAt} onChange={handleChange} />
      <FormField label="Note (optional)" error={errors.note}>
        <Input
          name="note"
          autoComplete="off"
          maxLength={500}
          value={values.note}
          onChange={handleChange}
        />
      </FormField>
    </FormDialog>
  );
}

/** Cancels money in or a move (both sides) with reversal entries. Super admin only. */
export function VoidEntryDialog({ entry, onClose }) {
  const voidEntry = useVoidAccountEntry();
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState({});

  async function handleSubmit() {
    if (!reason.trim()) {
      setErrors({ reason: 'Reason is required' });
      return;
    }

    try {
      await voidEntry.mutateAsync({ entryId: entry.id, reason: reason.trim() });
      toast.success(`${entry.entryNumber} was voided.`);
      onClose();
    } catch (error) {
      setErrors(fieldErrorsFromApi(error));
    }
  }

  return (
    <FormDialog
      open
      onOpenChange={onClose}
      title={`Void ${entry.entryNumber}?`}
      description={
        entry.type === 'money_in'
          ? 'The money comes off this account again. This cannot be undone.'
          : 'The money goes back to the account it was moved from. This cannot be undone.'
      }
      submitLabel="Void"
      submitVariant="destructive"
      pendingLabel="Voiding..."
      pending={voidEntry.isPending}
      error={voidEntry.error}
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
