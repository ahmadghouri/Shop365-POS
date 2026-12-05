import { Save } from 'lucide-react';
import { FormAlert } from '@/components/form/FormAlert';
import { FormField } from '@/components/form/FormField';
import { SubmitButton } from '@/components/form/SubmitButton';
import { PageHeader } from '@/components/PageHeader';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useSettings, useUpdateSettings } from '@/features/settings/use-settings';
import { useFormState } from '@/hooks/use-form-state';
import { collectErrors, fieldErrorsFromApi } from '@/lib/validation';

const toFormValues = (settings) => ({
  shopName: settings.shopName,
  address: settings.address,
  phone: settings.phone,
  currencyLabel: settings.currencyLabel,
  timezone: settings.timezone,
  receiptFooter: settings.receiptFooter,
  maxCashierDiscountPercent: String(settings.maxCashierDiscountPercent),
});

// Mirrors the backend rules for fast feedback (lengths are capped by `maxLength`).
// Only the backend can check the time zone name.
function validateSettings(values) {
  const percent = Number(values.maxCashierDiscountPercent);
  const percentValid =
    values.maxCashierDiscountPercent.trim() !== '' &&
    Number.isInteger(percent) &&
    percent >= 0 &&
    percent <= 100;

  return {
    shopName: values.shopName.trim() ? null : 'Shop name is required',
    currencyLabel: values.currencyLabel.trim() ? null : 'Currency label is required',
    timezone: values.timezone.trim() ? null : 'Time zone is required',
    maxCashierDiscountPercent: percentValid ? null : 'Enter a whole number from 0 to 100',
  };
}

function SettingsForm({ settings }) {
  const form = useFormState(toFormValues(settings));
  const updateSettings = useUpdateSettings();

  async function handleSubmit(event) {
    event.preventDefault();
    updateSettings.reset();

    const clientErrors = collectErrors(validateSettings(form.values));
    if (clientErrors) {
      form.setErrors(clientErrors);
      return;
    }

    try {
      const saved = await updateSettings.mutateAsync({
        ...form.values,
        maxCashierDiscountPercent: Number(form.values.maxCashierDiscountPercent),
      });
      // The server trims text and normalizes the time zone name.
      form.setValues(toFormValues(saved));
    } catch (error) {
      form.setErrors(fieldErrorsFromApi(error));
    }
  }

  const field = (name) => ({ name, value: form.values[name], onChange: form.handleChange });

  return (
    <form className="grid gap-4" onSubmit={handleSubmit} noValidate aria-label="Shop settings">
      <FormAlert message={updateSettings.error?.message} />
      <FormAlert variant="success" message={updateSettings.isSuccess ? 'Settings saved.' : null} />

      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Shop name" error={form.errors.shopName}>
          <Input maxLength={80} autoComplete="organization" {...field('shopName')} />
        </FormField>
        <FormField label="Phone" error={form.errors.phone}>
          <Input type="tel" maxLength={30} autoComplete="tel" {...field('phone')} />
        </FormField>
      </div>
      <FormField label="Address" error={form.errors.address}>
        <Input maxLength={200} autoComplete="street-address" {...field('address')} />
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          label="Currency label"
          hint="Shown with every amount, for example Rs."
          error={form.errors.currencyLabel}
        >
          <Input maxLength={8} autoComplete="off" {...field('currencyLabel')} />
        </FormField>
        <FormField
          label="Time zone"
          hint="For example Asia/Karachi. Decides where each day starts in reports."
          error={form.errors.timezone}
        >
          <Input autoComplete="off" spellCheck={false} {...field('timezone')} />
        </FormField>
      </div>
      <FormField
        label="Receipt footer"
        hint="Printed at the bottom of every receipt."
        error={form.errors.receiptFooter}
      >
        <Input maxLength={200} autoComplete="off" {...field('receiptFooter')} />
      </FormField>
      <FormField
        label="Cashier discount limit (%)"
        hint="The largest bill discount a cashier can give. Managers have no limit."
        error={form.errors.maxCashierDiscountPercent}
      >
        <Input
          type="number"
          inputMode="numeric"
          min={0}
          max={100}
          step={1}
          className="sm:w-32"
          {...field('maxCashierDiscountPercent')}
        />
      </FormField>

      <SubmitButton
        pending={updateSettings.isPending}
        icon={Save}
        pendingLabel="Saving..."
        className="w-fit"
      >
        Save settings
      </SubmitButton>
    </form>
  );
}

function SettingsContent() {
  const { data: settings, error } = useSettings();

  if (settings) {
    return <SettingsForm settings={settings} />;
  }
  if (error) {
    return <FormAlert message={error.message} />;
  }
  return <Skeleton className="h-96" aria-label="Loading settings" />;
}

export function SettingsPage() {
  return (
    <div className="grid gap-6">
      <PageHeader
        title="Settings"
        description="Shop details for receipts, the time zone for reports, and the cashier discount limit."
      />
      <Card>
        <CardContent>
          <SettingsContent />
        </CardContent>
      </Card>
    </div>
  );
}
