import { useId, useState } from 'react';
import { Save } from 'lucide-react';
import { FormAlert } from '@/components/form/FormAlert';
import { FormField } from '@/components/form/FormField';
import { SubmitButton } from '@/components/form/SubmitButton';
import { AccountSelect } from '@/features/money-accounts/AccountSelect';
import { PAYMENT_LABELS } from '@/features/online-orders/payment-labels';
import { useSaveOnlineMoneyAccounts } from './use-online-store';

// The account the POS makes for online money when none is chosen (backend DEFAULT_ONLINE_ACCOUNT).
const DEFAULT_ACCOUNT_LABEL = 'Shop365 online (made by the POS)';

const toFormValues = (connection) =>
  Object.fromEntries(
    Object.keys(PAYMENT_LABELS).map((method) => [method, connection.moneyAccounts?.[method] ?? '']),
  );

/**
 * Settings → Online store: the money account each Shop365 payment method's delivered orders go
 * into (docs/ONLINE-STORE-FLOW.md 4.6). Empty means the "Shop365 online" wallet account.
 */
export function OnlineMoneyAccounts({ connection }) {
  const titleId = useId();
  const save = useSaveOnlineMoneyAccounts();
  const [values, setValues] = useState(() => toFormValues(connection));
  const [saved, setSaved] = useState(false);

  function handleSubmit(event) {
    event.preventDefault();
    setSaved(false);
    const body = Object.fromEntries(Object.entries(values).map(([method, id]) => [method, id || null]));
    save.mutate(body, { onSuccess: () => setSaved(true) });
  }

  return (
    <form className="grid gap-4 border-t pt-4" onSubmit={handleSubmit} aria-labelledby={titleId}>
      <div className="grid gap-1">
        <h3 id={titleId} className="font-medium">
          Online money accounts
        </h3>
        <p className="text-sm text-muted-foreground">
          When Shop365 delivers an order, the POS records it as an online sale and puts its money
          (without the delivery fee) in the account of its payment method. When Shop365 pays the
          shop, record a money move from that account in Finance, Accounts.
        </p>
      </div>
      <FormAlert message={save.error?.message} />
      <div className="grid gap-4 sm:grid-cols-3">
        {Object.entries(PAYMENT_LABELS).map(([method, label]) => (
          <FormField key={method} label={label}>
            <AccountSelect
              className="w-full"
              allLabel={DEFAULT_ACCOUNT_LABEL}
              value={values[method]}
              onChange={(next) => {
                setSaved(false);
                setValues((current) => ({ ...current, [method]: next }));
              }}
            />
          </FormField>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton pending={save.isPending} pendingLabel="Saving" icon={Save} className="w-auto">
          Save money accounts
        </SubmitButton>
        {saved && (
          <p className="text-sm text-muted-foreground" role="status">
            Saved.
          </p>
        )}
      </div>
    </form>
  );
}
