import { useId, useState } from 'react';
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
import { MoneyInput } from '@/components/form/MoneyInput';
import { PhotoPicker } from '@/features/attachments/PhotoPicker';
import { useAuth } from '@/features/auth/auth-context';
import { LOCATION_LABELS } from '@/features/inventory/inventory-labels';
import { AccountSelect } from '@/features/money-accounts/AccountSelect';
import { keepOpenWhileSearching } from '@/features/pos/search-escape';
import { linesError } from '@/features/products/form-rows';
import { lineErrorMessage } from '@/features/products/line-errors';
import { LineItemsEditor } from '@/features/products/LineItemsEditor';
import { useSettings } from '@/features/settings/use-settings';
import { useStaffList } from '@/features/staff/use-staff';
import { useFormState } from '@/hooks/use-form-state';
import { createRequestId } from '@/lib/request-id';
import { collectErrors, fieldErrorsFromApi } from '@/lib/validation';
import { useCreateExpense } from './use-expenses';

const STAFF_PARAMS = { status: 'active', limit: 100 };

/** `datetime-local` text as an ISO time; empty leaves it to the server (now). */
const toIsoTime = (value) => (value ? new Date(value).toISOString() : undefined);

/** Active staff names suggested for "Paid to". Only a super admin can list staff. */
function StaffNameOptions({ id }) {
  const { data } = useStaffList(STAFF_PARAMS);
  return (
    <datalist id={id}>
      {data?.users.map((user) => (
        <option key={user.id} value={user.name} />
      ))}
    </datalist>
  );
}

/**
 * Records money paid from an account and/or products given from stock, under a category, with
 * photos. Mounted only while open, so each opening has one request id and a retry never pays twice.
 */
export function ExpenseFormDialog({ onClose }) {
  const staffListId = useId();
  const { user } = useAuth();
  const { data: settings } = useSettings();
  const createExpense = useCreateExpense();
  const [clientRequestId] = useState(createRequestId);
  const [location, setLocation] = useState('shop');
  const [lines, setLines] = useState([]);
  const [photos, setPhotos] = useState([]);
  const [message, setMessage] = useState(null);
  const { values, setValues, errors, setErrors, handleChange } = useFormState({
    category: '',
    paidTo: '',
    amount: null,
    accountId: '',
    paidAt: '',
    reference: '',
    note: '',
  });
  const amount = values.amount ?? 0;
  const set = (changes) => {
    setValues((current) => ({ ...current, ...changes }));
    setErrors({});
  };
  const shopOnlyError = (product) =>
    location === 'warehouse' && product.shopOnly
      ? `${product.name} is kept in the shop only, so it cannot come from the warehouse.`
      : null;

  async function handleSubmit() {
    const clientErrors = collectErrors({
      category: values.category ? null : 'Choose a category',
      paidTo: values.paidTo.trim() ? null : 'Say who or where it was paid to',
      amount: amount > 0 || lines.length > 0 ? null : 'Enter an amount or add items from stock',
      accountId: amount > 0 && !values.accountId ? 'Choose the account the money came from' : null,
    });
    const linesProblem = lines.length > 0 ? linesError(lines) : null;
    setErrors(clientErrors ?? {});
    setMessage(linesProblem);
    if (clientErrors || linesProblem) {
      return;
    }

    try {
      const { expense } = await createExpense.mutateAsync({
        clientRequestId,
        category: values.category,
        paidTo: values.paidTo.trim(),
        amount,
        accountId: amount > 0 ? values.accountId : undefined,
        paidAt: toIsoTime(values.paidAt),
        reference: values.reference.trim() || undefined,
        note: values.note.trim() || undefined,
        items: lines.map(({ productId, quantity }) => ({ productId, location, quantity })),
        attachmentIds: photos.map((photo) => photo.id),
      });
      toast.success(`Expense ${expense.expenseNumber} was added.`);
      onClose();
    } catch (error) {
      setErrors(fieldErrorsFromApi(error));
      setMessage(error.code === 'VALIDATION_ERROR' ? error.message : lineErrorMessage(error, lines));
    }
  }

  return (
    <FormDialog
      open
      onOpenChange={onClose}
      title="Add expense"
      description="Money paid out, products given from stock, or both."
      submitLabel="Add expense"
      pendingLabel="Saving..."
      pending={createExpense.isPending}
      error={message}
      onSubmit={handleSubmit}
      onEscapeKeyDown={keepOpenWhileSearching}
      className="sm:max-w-3xl"
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Select value={values.category} onValueChange={(category) => set({ category })}>
          <FormField label="Category" error={errors.category}>
            <SelectTrigger className="w-full">
              <SelectValue placeholder="Choose a category" />
            </SelectTrigger>
          </FormField>
          <SelectContent>
            {settings?.expenseCategories?.map((category) => (
              <SelectItem key={category} value={category}>
                {category}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <FormField label="Paid to" error={errors.paidTo} hint="A person or a place, like Office.">
          <Input
            name="paidTo"
            autoComplete="off"
            maxLength={120}
            list={user?.role === 'super_admin' ? staffListId : undefined}
            value={values.paidTo}
            onChange={handleChange}
          />
        </FormField>
        {user?.role === 'super_admin' && <StaffNameOptions id={staffListId} />}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Amount" error={errors.amount} hint="Leave empty if only products went.">
          <MoneyInput
            currencyLabel={settings?.currencyLabel}
            value={values.amount}
            onChange={(next) => set({ amount: next })}
          />
        </FormField>
        {amount > 0 && (
          <FormField label="From account" error={errors.accountId}>
            <AccountSelect
              className="w-full"
              value={values.accountId}
              onChange={(accountId) => set({ accountId })}
            />
          </FormField>
        )}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Date and time" error={errors.paidAt} hint="Leave empty for now.">
          <Input type="datetime-local" name="paidAt" value={values.paidAt} onChange={handleChange} />
        </FormField>
        <FormField label="Reference (optional)" error={errors.reference}>
          <Input
            name="reference"
            autoComplete="off"
            maxLength={100}
            placeholder="Bill or transaction number"
            value={values.reference}
            onChange={handleChange}
          />
        </FormField>
      </div>
      <FormField label="Note (optional)" error={errors.note}>
        <Input
          name="note"
          autoComplete="off"
          maxLength={500}
          value={values.note}
          onChange={handleChange}
        />
      </FormField>
      <fieldset className="grid gap-4 border-t pt-4">
        <legend className="pr-2 font-medium">Items from stock (optional)</legend>
        <Select value={location} onValueChange={setLocation}>
          <FormField label="Take items from" className="sm:w-48">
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
        <LineItemsEditor lines={lines} onChange={setLines} productError={shopOnlyError} />
      </fieldset>
      <PhotoPicker value={photos} onChange={setPhotos} disabled={createExpense.isPending} />
    </FormDialog>
  );
}
