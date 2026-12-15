import { toast } from 'sonner';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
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
import { useSettings } from '@/features/settings/use-settings';
import { useFormState } from '@/hooks/use-form-state';
import { createRequestId } from '@/lib/request-id';
import { collectErrors, fieldErrorsFromApi } from '@/lib/validation';
import { useCreateSupplier, useUpdateSupplier } from './use-suppliers';

const MAX_BANK_ACCOUNTS = 5;
const BANK_FIELDS = Object.freeze(['bankName', 'accountTitle', 'accountNumber']);

const NEW_SUPPLIER = {
  name: '',
  phone: '',
  address: '',
  notes: '',
  bankAccounts: [],
  openingType: 'unpaid',
  openingBalance: 0,
  isActive: true,
};

const OPENING_HINTS = Object.freeze({
  unpaid: 'What you already owe this supplier.',
  advance: 'What you paid them ahead. Their next deliveries use it up.',
});

/** An editable bank account row; `key` keeps React rows stable while rows are removed. */
const toBankDraft = ({ bankName = '', accountTitle = '', accountNumber = '' } = {}) => ({
  key: createRequestId(),
  bankName,
  accountTitle,
  accountNumber,
});

const toBankAccount = (draft) =>
  Object.fromEntries(BANK_FIELDS.map((field) => [field, draft[field].trim()]));

function validate(values, isNew) {
  return collectErrors({
    name: values.name.trim() ? null : 'Name is required',
    openingBalance:
      isNew && values.openingBalance === null ? 'Enter an amount (0 if there is none)' : null,
    ...Object.fromEntries(
      values.bankAccounts.map((draft, index) => {
        const { accountTitle, accountNumber } = toBankAccount(draft);
        const error = accountTitle || accountNumber ? null : 'Enter the account number or title';
        return [`bankAccounts.${index}.accountNumber`, error];
      }),
    ),
  });
}

/** The supplier's bank accounts or wallets, offered as "Paid to" when paying them. */
function BankAccountsEditor({ accounts, onChange, errors }) {
  const update = (key, changes) =>
    onChange(accounts.map((account) => (account.key === key ? { ...account, ...changes } : account)));
  const field = (account, name, props) => (
    <Input
      autoComplete="off"
      value={account[name]}
      onChange={(event) => update(account.key, { [name]: event.target.value })}
      {...props}
    />
  );

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="mr-auto text-sm font-medium">Bank accounts</h3>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={accounts.length >= MAX_BANK_ACCOUNTS}
          onClick={() => onChange([...accounts, toBankDraft()])}
        >
          <Plus aria-hidden="true" />
          Add bank account
        </Button>
      </div>
      {accounts.map((account, index) => {
        const errorFor = (name) => errors[`bankAccounts.${index}.${name}`];
        return (
          <fieldset
            key={account.key}
            className="grid items-start gap-3 rounded-md border p-3 sm:grid-cols-3"
          >
            <legend className="sr-only">Bank account {index + 1}</legend>
            <FormField label="Bank or wallet" error={errorFor('bankName')}>
              {field(account, 'bankName', { maxLength: 80, placeholder: 'HBL, JazzCash' })}
            </FormField>
            <FormField label="Account title" error={errorFor('accountTitle')}>
              {field(account, 'accountTitle', { maxLength: 120 })}
            </FormField>
            <FormField label="Account number or IBAN" error={errorFor('accountNumber')}>
              {field(account, 'accountNumber', { maxLength: 40 })}
            </FormField>
            <div className="sm:col-span-3">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => onChange(accounts.filter((item) => item.key !== account.key))}
              >
                <Trash2 aria-hidden="true" />
                Remove bank account {index + 1}
              </Button>
            </div>
          </fieldset>
        );
      })}
    </div>
  );
}

/**
 * Creates a supplier, or edits `supplier` when given. Mounted only while open,
 * so every opening starts with a fresh form.
 */
export function SupplierFormDialog({ supplier, onClose }) {
  const isNew = !supplier;
  const { data: settings } = useSettings();
  const createSupplier = useCreateSupplier();
  const updateSupplier = useUpdateSupplier();
  const mutation = isNew ? createSupplier : updateSupplier;
  const { values, setValues, errors, setErrors, handleChange } = useFormState(
    isNew
      ? NEW_SUPPLIER
      : {
          name: supplier.name,
          phone: supplier.phone,
          address: supplier.address,
          notes: supplier.notes,
          bankAccounts: supplier.bankAccounts.map(toBankDraft),
          isActive: supplier.isActive,
        },
  );

  async function handleSubmit() {
    const clientErrors = validate(values, isNew);
    if (clientErrors) {
      setErrors(clientErrors);
      return;
    }

    const fields = {
      name: values.name.trim(),
      phone: values.phone.trim(),
      address: values.address.trim(),
      notes: values.notes.trim(),
      bankAccounts: values.bankAccounts.map(toBankAccount),
    };
    try {
      if (isNew) {
        // The API keeps an advance as a balance below zero.
        const sign = values.openingType === 'advance' ? -1 : 1;
        await createSupplier.mutateAsync({ ...fields, openingBalance: sign * values.openingBalance });
        toast.success(`${fields.name} was added.`);
      } else {
        await updateSupplier.mutateAsync({
          supplierId: supplier.id,
          ...fields,
          isActive: values.isActive,
        });
      }
      onClose();
    } catch (error) {
      setErrors(fieldErrorsFromApi(error));
    }
  }

  return (
    <FormDialog
      open
      onOpenChange={onClose}
      title={isNew ? 'New supplier' : 'Edit supplier'}
      description={
        isNew ? 'Add a supplier you buy stock from.' : `Change the details of ${supplier.name}.`
      }
      submitLabel={isNew ? 'Add supplier' : 'Save'}
      pendingLabel="Saving..."
      pending={mutation.isPending}
      error={mutation.error}
      onSubmit={handleSubmit}
    >
      <FormField label="Name" error={errors.name}>
        <Input
          name="name"
          autoComplete="off"
          maxLength={120}
          value={values.name}
          onChange={handleChange}
        />
      </FormField>
      <FormField label="Phone" error={errors.phone}>
        <Input
          name="phone"
          type="tel"
          autoComplete="off"
          maxLength={40}
          value={values.phone}
          onChange={handleChange}
        />
      </FormField>
      <FormField label="Address" error={errors.address}>
        <Input
          name="address"
          autoComplete="off"
          maxLength={300}
          value={values.address}
          onChange={handleChange}
        />
      </FormField>
      <FormField label="Notes" error={errors.notes}>
        <Textarea name="notes" maxLength={1000} value={values.notes} onChange={handleChange} />
      </FormField>
      <BankAccountsEditor
        accounts={values.bankAccounts}
        errors={errors}
        onChange={(bankAccounts) => {
          setValues((current) => ({ ...current, bankAccounts }));
          setErrors({});
        }}
      />
      {isNew ? (
        <>
          <Select
            value={values.openingType}
            onValueChange={(openingType) => setValues((current) => ({ ...current, openingType }))}
          >
            <FormField label="Opening balance">
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
            </FormField>
            <SelectContent>
              <SelectItem value="unpaid">We owe them (unpaid)</SelectItem>
              <SelectItem value="advance">We paid them in advance (advance)</SelectItem>
            </SelectContent>
          </Select>
          <FormField
            label="Opening amount"
            error={errors.openingBalance}
            hint={OPENING_HINTS[values.openingType]}
          >
            <MoneyInput
              currencyLabel={settings?.currencyLabel}
              value={values.openingBalance}
              onChange={(openingBalance) => {
                setValues((current) => ({ ...current, openingBalance }));
                setErrors((current) => ({ ...current, openingBalance: undefined }));
              }}
            />
          </FormField>
        </>
      ) : (
        <div className="flex items-center gap-2">
          <Checkbox
            id="supplier-active"
            checked={values.isActive}
            onCheckedChange={(checked) =>
              setValues((current) => ({ ...current, isActive: checked === true }))
            }
          />
          <Label htmlFor="supplier-active">Active (inactive suppliers get no new orders)</Label>
        </div>
      )}
    </FormDialog>
  );
}
