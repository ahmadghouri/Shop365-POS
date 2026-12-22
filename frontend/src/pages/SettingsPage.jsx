import { useId } from 'react';
import { Plus, Save, Trash2 } from 'lucide-react';
import { FormAlert } from '@/components/form/FormAlert';
import { FormField } from '@/components/form/FormField';
import { SubmitButton } from '@/components/form/SubmitButton';
import { PageHeader } from '@/components/PageHeader';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { AccountSelect } from '@/features/money-accounts/AccountSelect';
import { useMoneyAccounts } from '@/features/money-accounts/use-money-accounts';
import { env } from '@/config/env';
import { OnlineStoreSection } from '@/features/online-store/OnlineStoreSection';
import { PAYMENT_METHOD_LABELS } from '@/features/sales/payment-methods';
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
  receiptTerms: settings.receiptTerms ?? '',
  maxCashierDiscountPercent: String(settings.maxCashierDiscountPercent),
  scaleEnabled: settings.scaleBarcode.enabled,
  scalePrefix: settings.scaleBarcode.prefix,
  scaleCodeDigits: String(settings.scaleBarcode.codeDigits),
  expenseCategories: settings.expenseCategories ?? [],
  // '' is "not sent to an account" (null on the server).
  salesAccounts: Object.fromEntries(
    Object.keys(PAYMENT_METHOD_LABELS).map((method) => [
      method,
      settings.salesAccounts?.[method] ?? '',
    ]),
  ),
});

const MAX_EXPENSE_CATEGORIES = 30;

// The form keeps the scale settings flat, the server reports them under `scaleBarcode`.
const SCALE_FIELDS = {
  'scaleBarcode.prefix': 'scalePrefix',
  'scaleBarcode.codeDigits': 'scaleCodeDigits',
};

/** A server error field as a form field; `expenseCategories.2` belongs to the whole list. */
const formField = (field) => SCALE_FIELDS[field] ?? field.split('.')[0];

function expenseCategoriesError(names) {
  const keys = names.map((name) => name.trim().toLowerCase());
  if (keys.includes('')) return 'A category cannot be empty';
  return new Set(keys).size === keys.length ? null : 'Each expense category must be different';
}

/** Rows of category names to rename, remove (one must stay) or add (up to 30). */
function ExpenseCategoriesEditor({ names, error, onChange }) {
  return (
    <fieldset className="grid gap-3 border-t pt-4">
      <legend className="pr-2 font-medium">Expense categories</legend>
      <p className="text-sm text-muted-foreground">
        Offered when adding an expense. A rename or removal does not change saved expenses.
      </p>
      <ul className="grid gap-2 sm:max-w-md">
        {names.map((name, index) => (
          <li key={index} className="flex gap-2">
            <Input
              aria-label={`Expense category ${index + 1}`}
              aria-invalid={error ? true : undefined}
              maxLength={40}
              autoComplete="off"
              value={name}
              onChange={(event) =>
                onChange(names.map((current, at) => (at === index ? event.target.value : current)))
              }
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`Remove expense category ${index + 1}`}
              disabled={names.length === 1}
              onClick={() => onChange(names.filter((_, at) => at !== index))}
            >
              <Trash2 aria-hidden="true" />
            </Button>
          </li>
        ))}
      </ul>
      {error && <p className="text-sm text-destructive">{error}</p>}
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="w-fit"
        disabled={names.length >= MAX_EXPENSE_CATEGORIES}
        onClick={() => onChange([...names, ''])}
      >
        <Plus aria-hidden="true" />
        Add category
      </Button>
    </fieldset>
  );
}

/** The account each kind of payment goes to when a manager approves a cash count. */
function SalesAccountsFields({ accountIds, error, onChange }) {
  const { data: activeAccounts } = useMoneyAccounts({ status: 'active' });

  return (
    <fieldset className="grid gap-4 border-t pt-4">
      <legend className="pr-2 font-medium">Sales money</legend>
      <p className="text-sm text-muted-foreground">
        Each kind of payment goes to its account when a manager approves a cash count. A count
        with money of a method that has no account cannot be approved.
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        {Object.entries(PAYMENT_METHOD_LABELS).map(([method, label]) => {
          const accountId = accountIds[method];
          // AccountSelect lists active accounts only, so a closed account shows blank.
          const closed =
            accountId && activeAccounts && !activeAccounts.some(({ id }) => id === accountId);
          return (
            <FormField
              key={method}
              label={label}
              hint={
                closed
                  ? 'This account is closed, so a cash count with this money cannot be approved.'
                  : undefined
              }
            >
              <AccountSelect
                className="w-full"
                allLabel="No account"
                value={accountId}
                onChange={(next) => onChange({ ...accountIds, [method]: next })}
              />
            </FormField>
          );
        })}
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
    </fieldset>
  );
}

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
    expenseCategories: expenseCategoriesError(values.expenseCategories),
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

    const { scaleEnabled, scalePrefix, scaleCodeDigits, salesAccounts, ...values } = form.values;
    try {
      const saved = await updateSettings.mutateAsync({
        ...values,
        maxCashierDiscountPercent: Number(values.maxCashierDiscountPercent),
        scaleBarcode: {
          enabled: scaleEnabled,
          prefix: scalePrefix,
          codeDigits: Number(scaleCodeDigits),
        },
        salesAccounts: Object.fromEntries(
          Object.entries(salesAccounts).map(([method, accountId]) => [method, accountId || null]),
        ),
      });
      // The server trims text and normalizes the time zone name.
      form.setValues(toFormValues(saved));
    } catch (error) {
      form.setErrors(
        Object.fromEntries(
          Object.entries(fieldErrorsFromApi(error)).map(([field, message]) => [
            formField(field),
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
        label="Terms and conditions"
        hint="Printed on every receipt, one per line. Leave empty to print none."
        error={form.errors.receiptTerms}
      >
        <Textarea rows={4} maxLength={600} {...field('receiptTerms')} />
      </FormField>
      <FormField
        label="Cashier discount limit (%)"
        hint="The largest discount a cashier can give, on the bill and on each item. Managers and the owner have no limit."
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
      <ExpenseCategoriesEditor
        names={form.values.expenseCategories}
        error={form.errors.expenseCategories}
        onChange={(expenseCategories) => {
          form.setValues((current) => ({ ...current, expenseCategories }));
          form.setErrors((current) => ({ ...current, expenseCategories: undefined }));
        }}
      />
      <SalesAccountsFields
        accountIds={form.values.salesAccounts}
        error={form.errors.salesAccounts}
        onChange={(salesAccounts) => {
          form.setValues((current) => ({ ...current, salesAccounts }));
          form.setErrors((current) => ({ ...current, salesAccounts: undefined }));
        }}
      />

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
        description={`Shop details for receipts, the time zone for reports, the cashier discount limit, expense categories, the accounts sales money goes to${env.onlineStoreEnabled ? ' and the Shop365 online store' : ''}.`}
      />
      <Card>
        <CardContent>
          <SettingsContent />
        </CardContent>
      </Card>
      {env.onlineStoreEnabled && (
        <Card>
          <CardContent>
            <OnlineStoreSection />
          </CardContent>
        </Card>
      )}
    </div>
  );
}
