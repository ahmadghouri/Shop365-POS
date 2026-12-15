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
import { Textarea } from '@/components/ui/textarea';
import { FormDialog } from '@/components/FormDialog';
import { FormField } from '@/components/form/FormField';
import { MoneyInput } from '@/components/form/MoneyInput';
import { PhotoPicker } from '@/features/attachments/PhotoPicker';
import { useAuth } from '@/features/auth/auth-context';
import { hasAccess, PAGE_ACCESS } from '@/features/auth/roles';
import { usePurchaseOrderList } from '@/features/purchase-orders/use-purchase-orders';
import { useSettings } from '@/features/settings/use-settings';
import { formatMoney } from '@/lib/format';
import { createRequestId } from '@/lib/request-id';
import { collectErrors, fieldErrorsFromApi } from '@/lib/validation';
import { paymentDetailsBody, usePaymentDetails } from './payment-details';
import { PaymentDetailsFields } from './PaymentDetailsFields';
import { balanceText } from './supplier-balance';
import { useRecordSupplierPayment, useVoidSupplierPayment } from './use-suppliers';

// Each dialog is mounted only while open, so every opening starts with a fresh form.

// Radix Select does not allow an empty item value, so "none" stands for no order.
const NO_ORDER = 'none';
const PAYABLE_ORDER_STATUSES = new Set(['ordered', 'received']);

/** The current minute as `datetime-local` text in browser time. */
function nowLocal() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

/** `datetime-local` text as an ISO time; empty leaves it to the server (now). */
const toIsoTime = (value) => (value ? new Date(value).toISOString() : undefined);

/** The newest ordered and received orders of a supplier, to say which goods a payment is for. */
function PurchaseOrderSelect({ supplierId, value, onChange, ...props }) {
  const { data: settings } = useSettings();
  const { data } = usePurchaseOrderList({ supplierId, page: 1 });
  const orders = (data?.purchaseOrders ?? []).filter((order) =>
    PAYABLE_ORDER_STATUSES.has(order.status),
  );

  return (
    <Select
      value={value || NO_ORDER}
      onValueChange={(next) => onChange(next === NO_ORDER ? '' : next)}
    >
      <SelectTrigger {...props}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NO_ORDER}>No purchase order</SelectItem>
        {orders.map((order) => (
          <SelectItem key={order.id} value={order.id}>
            {order.poNumber} ({order.status},{' '}
            {formatMoney(order.receivedTotal ?? order.orderTotal, settings?.currencyLabel)})
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/**
 * Money paid to `supplier` from one of our accounts: who took it, when, for which order, with
 * photos. One request id per opening, so a retry never pays twice.
 */
export function RecordPaymentDialog({ supplier, onClose }) {
  const { user } = useAuth();
  const { data: settings } = useSettings();
  const recordPayment = useRecordSupplierPayment();
  const [clientRequestId] = useState(createRequestId);
  const [details, setDetails] = usePaymentDetails();
  const [values, setValues] = useState(() => ({
    amount: null,
    paidAt: nowLocal(),
    purchaseOrderId: '',
    note: '',
  }));
  const [errors, setErrors] = useState({});
  const money = (paisa) => formatMoney(paisa, settings?.currencyLabel);
  // What is paid over the unpaid balance stays with the supplier as an advance.
  const advancePart = Math.max((values.amount ?? 0) - Math.max(supplier.balance, 0), 0);
  // A cashier who only pays suppliers cannot list purchase orders.
  const canPickOrder = hasAccess(user, PAGE_ACCESS.purchaseOrders);

  const change = (changes) => {
    setValues((current) => ({ ...current, ...changes }));
    setErrors({});
  };
  const changeDetails = (changes) => {
    setDetails(changes);
    setErrors({});
  };

  async function handleSubmit() {
    const clientErrors = collectErrors({
      amount: values.amount ? null : 'Enter an amount',
      accountId: details.accountId ? null : 'Choose the account the money comes from',
    });
    if (clientErrors) {
      setErrors(clientErrors);
      return;
    }

    try {
      await recordPayment.mutateAsync({
        supplierId: supplier.id,
        clientRequestId,
        amount: values.amount,
        paidAt: toIsoTime(values.paidAt),
        purchaseOrderId: values.purchaseOrderId || undefined,
        note: values.note.trim() || undefined,
        ...paymentDetailsBody(details),
      });
      toast.success(
        advancePart > 0
          ? `Payment of ${money(values.amount)} recorded. ${money(advancePart)} of it is an advance.`
          : `Payment of ${money(values.amount)} recorded.`,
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
      title="Record payment"
      description={`Money paid to ${supplier.name}. Now: ${balanceText(supplier.balance, settings?.currencyLabel)}.`}
      submitLabel="Record payment"
      pendingLabel="Saving..."
      pending={recordPayment.isPending}
      error={recordPayment.error}
      onSubmit={handleSubmit}
    >
      <FormField
        label="Amount"
        error={errors.amount}
        hint={
          advancePart > 0
            ? `${money(advancePart)} is more than we owe and is kept as an advance.`
            : undefined
        }
      >
        <MoneyInput
          currencyLabel={settings?.currencyLabel}
          value={values.amount}
          onChange={(amount) => change({ amount })}
        />
      </FormField>
      <PaymentDetailsFields
        details={details}
        onChange={changeDetails}
        errors={errors}
        bankAccounts={supplier.bankAccounts}
      />
      <FormField label="Date and time" error={errors.paidAt} hint="Change it if the money was paid earlier.">
        <Input
          type="datetime-local"
          value={values.paidAt}
          onChange={(event) => change({ paidAt: event.target.value })}
        />
      </FormField>
      {canPickOrder && (
        <FormField label="For purchase order (optional)" error={errors.purchaseOrderId}>
          <PurchaseOrderSelect
            className="w-full"
            supplierId={supplier.id}
            value={values.purchaseOrderId}
            onChange={(purchaseOrderId) => change({ purchaseOrderId })}
          />
        </FormField>
      )}
      <FormField label="Note (optional)" error={errors.note}>
        <Input
          autoComplete="off"
          maxLength={500}
          value={values.note}
          onChange={(event) => change({ note: event.target.value })}
        />
      </FormField>
      <PhotoPicker
        value={details.photos}
        onChange={(photos) => setDetails({ photos })}
        disabled={recordPayment.isPending}
      />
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
