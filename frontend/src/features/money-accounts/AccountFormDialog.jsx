import { toast } from 'sonner';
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
import { FormDialog } from '@/components/FormDialog';
import { FormField } from '@/components/form/FormField';
import { MoneyInput } from '@/components/form/MoneyInput';
import { useSettings } from '@/features/settings/use-settings';
import { useFormState } from '@/hooks/use-form-state';
import { collectErrors, fieldErrorsFromApi } from '@/lib/validation';
import { ACCOUNT_TYPE_LABELS } from './account-labels';
import { useCreateMoneyAccount, useUpdateMoneyAccount } from './use-money-accounts';

const NEW_ACCOUNT = {
  name: '',
  type: 'cash',
  bankName: '',
  accountTitle: '',
  accountNumber: '',
  openingBalance: 0,
  isActive: true,
};

/**
 * Adds a money account, or edits `account` when given (its type and opening balance stay fixed).
 * Mounted only while open, so every opening starts with a fresh form.
 */
export function AccountFormDialog({ account, onClose }) {
  const isNew = !account;
  const { data: settings } = useSettings();
  const createAccount = useCreateMoneyAccount();
  const updateAccount = useUpdateMoneyAccount();
  const mutation = isNew ? createAccount : updateAccount;
  const { values, setValues, errors, setErrors, handleChange } = useFormState(
    isNew
      ? NEW_ACCOUNT
      : {
          name: account.name,
          bankName: account.bankName,
          accountTitle: account.accountTitle,
          accountNumber: account.accountNumber,
          isActive: account.isActive,
        },
  );
  const type = isNew ? values.type : account.type;
  const set = (changes) => {
    setValues((current) => ({ ...current, ...changes }));
    setErrors({});
  };

  async function handleSubmit() {
    const clientErrors = collectErrors({
      name: values.name.trim() ? null : 'Name is required',
      openingBalance:
        isNew && values.openingBalance === null ? 'Enter an amount (0 if it is empty)' : null,
    });
    if (clientErrors) {
      setErrors(clientErrors);
      return;
    }

    // Cash has no bank details, even if some were typed before the type changed.
    const details =
      type === 'cash'
        ? {}
        : {
            bankName: values.bankName.trim(),
            accountTitle: values.accountTitle.trim(),
            accountNumber: values.accountNumber.trim(),
          };
    const fields = { name: values.name.trim(), ...details };
    try {
      if (isNew) {
        await createAccount.mutateAsync({
          ...fields,
          type: values.type,
          openingBalance: values.openingBalance,
        });
        toast.success(`${fields.name} was added.`);
      } else {
        await updateAccount.mutateAsync({
          accountId: account.id,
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
      title={isNew ? 'Add account' : 'Edit account'}
      description={
        isNew
          ? 'Somewhere the shop keeps money: cash, a bank account or a mobile wallet.'
          : `Change the details of ${account.name}.`
      }
      submitLabel={isNew ? 'Add account' : 'Save'}
      pendingLabel="Saving..."
      pending={mutation.isPending}
      error={mutation.error}
      onSubmit={handleSubmit}
    >
      <FormField label="Name" error={errors.name}>
        <Input
          name="name"
          autoComplete="off"
          maxLength={60}
          placeholder="Cash in shop"
          value={values.name}
          onChange={handleChange}
        />
      </FormField>
      {isNew && (
        <Select value={values.type} onValueChange={(next) => set({ type: next })}>
          <FormField label="Type" error={errors.type}>
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
          </FormField>
          <SelectContent>
            {Object.entries(ACCOUNT_TYPE_LABELS).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      {type !== 'cash' && (
        <>
          <FormField
            label={type === 'bank' ? 'Bank name' : 'Wallet (JazzCash, Easypaisa)'}
            error={errors.bankName}
          >
            <Input
              name="bankName"
              autoComplete="off"
              maxLength={80}
              value={values.bankName}
              onChange={handleChange}
            />
          </FormField>
          <FormField label="Account title" error={errors.accountTitle}>
            <Input
              name="accountTitle"
              autoComplete="off"
              maxLength={120}
              value={values.accountTitle}
              onChange={handleChange}
            />
          </FormField>
          <FormField
            label={type === 'bank' ? 'Account number or IBAN' : 'Mobile number'}
            error={errors.accountNumber}
          >
            <Input
              name="accountNumber"
              autoComplete="off"
              maxLength={40}
              value={values.accountNumber}
              onChange={handleChange}
            />
          </FormField>
        </>
      )}
      {isNew ? (
        <FormField
          label="Opening balance"
          error={errors.openingBalance}
          hint="The money in this account right now."
        >
          <MoneyInput
            currencyLabel={settings?.currencyLabel}
            value={values.openingBalance}
            onChange={(openingBalance) => set({ openingBalance })}
          />
        </FormField>
      ) : (
        <div className="flex items-center gap-2">
          <Checkbox
            id="account-active"
            checked={values.isActive}
            onCheckedChange={(checked) => set({ isActive: checked === true })}
          />
          <Label htmlFor="account-active">Active (inactive accounts take no new money)</Label>
        </div>
      )}
    </FormDialog>
  );
}
