import { toast } from 'sonner';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { FormDialog } from '@/components/FormDialog';
import { FormField } from '@/components/form/FormField';
import { MoneyInput } from '@/components/form/MoneyInput';
import { useSettings } from '@/features/settings/use-settings';
import { useFormState } from '@/hooks/use-form-state';
import { collectErrors, fieldErrorsFromApi } from '@/lib/validation';
import { useCreateSupplier, useUpdateSupplier } from './use-suppliers';

const NEW_SUPPLIER = {
  name: '',
  phone: '',
  address: '',
  notes: '',
  openingBalance: 0,
  isActive: true,
};

function validate(values, isNew) {
  return collectErrors({
    name: values.name.trim() ? null : 'Name is required',
    openingBalance:
      isNew && values.openingBalance === null ? 'Enter an amount (0 if nothing is owed)' : null,
  });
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
    };
    try {
      if (isNew) {
        await createSupplier.mutateAsync({ ...fields, openingBalance: values.openingBalance });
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
      {isNew ? (
        <FormField
          label="Opening balance"
          error={errors.openingBalance}
          hint="What you already owe this supplier."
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
