import { useId } from 'react';
import { Save } from 'lucide-react';
import { FormAlert } from '@/components/form/FormAlert';
import { FormField } from '@/components/form/FormField';
import { SubmitButton } from '@/components/form/SubmitButton';
import { PageHeader } from '@/components/PageHeader';
import { Card, CardContent } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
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
  scaleEnabled: settings.scaleBarcode.enabled,
  scalePrefix: settings.scaleBarcode.prefix,
  scaleCodeDigits: String(settings.scaleBarcode.codeDigits),
});

// The form keeps the scale settings flat, the server reports them under `scaleBarcode`.
const SCALE_FIELDS = {
  'scaleBarcode.prefix': 'scalePrefix',
  'scaleBarcode.codeDigits': 'scaleCodeDigits',
};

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
    scalePrefix: /^2[1-9]$/.test(values.scalePrefix) ? null : 'Enter 2 digits from 21 to 29',
    scaleCodeDigits: ['4', '5', '6'].includes(values.scaleCodeDigits) ? null : 'Enter 4, 5 or 6',
  };
}

function SettingsForm({ settings }) {
  const ids = useId();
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

    const { scaleEnabled, scalePrefix, scaleCodeDigits, ...values } = form.values;
    try {
      const saved = await updateSettings.mutateAsync({
        ...values,
        maxCashierDiscountPercent: Number(values.maxCashierDiscountPercent),
        scaleBarcode: {
          enabled: scaleEnabled,
          prefix: scalePrefix,
          codeDigits: Number(scaleCodeDigits),
        },
      });
      // The server trims text and normalizes the time zone name.
      form.setValues(toFormValues(saved));
    } catch (error) {
      form.setErrors(
        Object.fromEntries(
          Object.entries(fieldErrorsFromApi(error)).map(([field, message]) => [
            SCALE_FIELDS[field] ?? field,
            message,
          ]),
        ),
      );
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
        hint="The largest bill discount a cashier can give. Managers can discount up to the subtotal."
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
      <fieldset className="grid gap-4 border-t pt-4">
        <legend className="pr-2 font-medium">Scale barcodes</legend>
        <div className="flex items-center gap-2">
          <Checkbox
            id={`${ids}-scale`}
            checked={form.values.scaleEnabled}
            onCheckedChange={(checked) =>
              form.setValues((current) => ({ ...current, scaleEnabled: checked === true }))
            }
          />
          <Label htmlFor={`${ids}-scale`}>Sell weighed items from scale labels</Label>
        </div>
        <p className="text-sm text-muted-foreground">
          A label holds the prefix, the product&apos;s scale code, the weight in grams and a check
          digit (13 digits).
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            label="Scale prefix"
            hint="From 21 to 29. In-store barcodes use 20."
            error={form.errors.scalePrefix}
          >
            <Input
              inputMode="numeric"
              maxLength={2}
              autoComplete="off"
              className="sm:w-32"
              {...field('scalePrefix')}
            />
          </FormField>
          <FormField
            label="Scale code digits"
            hint="4, 5 or 6. The weight takes the rest of the 10 digits."
            error={form.errors.scaleCodeDigits}
          >
            <Input
              type="number"
              inputMode="numeric"
              min={4}
              max={6}
              step={1}
              className="sm:w-32"
              {...field('scaleCodeDigits')}
            />
          </FormField>
        </div>
      </fieldset>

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
