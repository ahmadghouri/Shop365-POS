import { toast } from 'sonner';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { FormDialog } from '@/components/FormDialog';
import { FormField } from '@/components/form/FormField';
import { MoneyInput } from '@/components/form/MoneyInput';
import { useAuth } from '@/features/auth/auth-context';
import { can } from '@/features/auth/roles';
import { useSettings } from '@/features/settings/use-settings';
import { useFormState } from '@/hooks/use-form-state';
import { fieldErrorsFromApi } from '@/lib/validation';
import { useCreateCustomer, useUpdateCustomer } from './use-customers';

const NEW_CUSTOMER = { name: '', phone: '', address: '', notes: '', creditLimit: 0, isActive: true };

/**
 * Creates a customer (`initial` prefills it, as the till's quick add does), or edits `customer`.
 * Only users with `customers` set the credit limit. `onSaved(customer)` runs after a save.
 * Mounted only while open, so every opening starts with a fresh form.
 */
export function CustomerFormDialog({ customer, initial, onClose, onSaved }) {
  const isNew = !customer;
  const { user } = useAuth();
  const canSetLimit = can(user, 'customers');
  const { data: settings } = useSettings();
  const createCustomer = useCreateCustomer();
  const updateCustomer = useUpdateCustomer();
  const mutation = isNew ? createCustomer : updateCustomer;
  const { values, setValues, errors, setErrors, handleChange } = useFormState(
    isNew ? { ...NEW_CUSTOMER, ...initial } : customer,
  );

  async function handleSubmit() {
    if (!values.name.trim()) {
      setErrors({ name: 'Name is required' });
      return;
    }
    if (canSetLimit && values.creditLimit === null) {
      setErrors({ creditLimit: 'Enter an amount (0 for no credit)' });
      return;
    }

    const fields = {
      name: values.name.trim(),
      phone: values.phone.trim(),
      address: values.address.trim(),
      notes: values.notes.trim(),
      ...(canSetLimit ? { creditLimit: values.creditLimit } : {}),
    };
    try {
      const { customer: saved } = isNew
        ? await createCustomer.mutateAsync(fields)
        : await updateCustomer.mutateAsync({
            customerId: customer.id,
            ...fields,
            isActive: values.isActive,
          });
      if (isNew) {
        toast.success(`${saved.name} was added.`);
      }
      onSaved?.(saved);
      onClose();
    } catch (error) {
      setErrors(fieldErrorsFromApi(error));
    }
  }

  return (
    <FormDialog
      open
      onOpenChange={onClose}
      title={isNew ? 'New customer' : 'Edit customer'}
      description={isNew ? 'Add a customer who can buy on khata.' : `Change ${customer.name}.`}
      submitLabel={isNew ? 'Add customer' : 'Save'}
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
      {canSetLimit && (
        <FormField
          label="Credit limit"
          error={errors.creditLimit}
          hint="The most this customer may owe. 0 means no credit."
        >
          <MoneyInput
            currencyLabel={settings?.currencyLabel}
            value={values.creditLimit}
            onChange={(creditLimit) => {
              setValues((current) => ({ ...current, creditLimit }));
              setErrors((current) => ({ ...current, creditLimit: undefined }));
            }}
          />
        </FormField>
      )}
      {!isNew && (
        <div className="flex items-center gap-2">
          <Checkbox
            id="customer-active"
            checked={values.isActive}
            onCheckedChange={(checked) =>
              setValues((current) => ({ ...current, isActive: checked === true }))
            }
          />
          <Label htmlFor="customer-active">Active (inactive customers cannot buy on khata)</Label>
        </div>
      )}
    </FormDialog>
  );
}
