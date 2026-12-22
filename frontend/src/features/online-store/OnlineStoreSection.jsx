import { useId } from 'react';
import { PlugZap, RefreshCw, Send, Unplug } from 'lucide-react';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { FormAlert } from '@/components/form/FormAlert';
import { FormField } from '@/components/form/FormField';
import { PasswordInput } from '@/components/form/PasswordInput';
import { SubmitButton } from '@/components/form/SubmitButton';
import { StatusBadge } from '@/components/StatusBadge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { useSettings } from '@/features/settings/use-settings';
import { useFormState } from '@/hooks/use-form-state';
import { formatDateTime } from '@/lib/format';
import { collectErrors, fieldErrorsFromApi } from '@/lib/validation';
import {
  useCheckOnlineStore,
  useDisconnectOnlineStore,
  useOnlineStore,
  useSaveOnlineStore,
} from './use-online-store';
import { usePushOnlineStock } from './use-online-links';
import { OnlineMoneyAccounts } from './OnlineMoneyAccounts';

// Mirrors backend/src/validators/online-store.validators.js.
const SHOP365_KEY = /^s365pos_[0-9A-Za-z]{8}_[0-9A-Za-z]{32,200}$/;

const BADGE_STATUS = Object.freeze({
  connected: 'connected',
  not_connected: 'not_connected',
  error: 'connection_error',
});

function validateConnection({ url, key }, hasKey) {
  return {
    url: /^https?:\/\/\S+$/i.test(url.trim())
      ? null
      : 'Enter the Shop365 address, for example https://api.shop365.pk',
    key: (() => {
      if (!key.trim()) {
        return hasKey ? null : 'Enter the Shop365 key';
      }
      return SHOP365_KEY.test(key.trim())
        ? null
        : 'This is not a Shop365 POS key. It starts with s365pos_';
    })(),
  };
}

function ConnectionStatus({ connection, timeZone }) {
  const { status, business, lastCheck, lastOrderPull } = connection;
  // The newer of the two decides the status (backend toPublicConnection): show its problem.
  const pullIsNewer =
    lastOrderPull && (!lastCheck || new Date(lastOrderPull.at) > new Date(lastCheck.at));
  const checkFailed = lastCheck && !lastCheck.ok && !pullIsNewer;
  const pullFailed = pullIsNewer && !lastOrderPull.ok;

  return (
    <div className="grid gap-2" aria-live="polite">
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge status={BADGE_STATUS[status]} />
        {business && (
          <span className="text-sm">
            {status === 'connected' ? 'Shop on Shop365: ' : 'Last connected to: '}
            <span className="font-medium">{business.name}</span>
          </span>
        )}
      </div>
      {checkFailed && <FormAlert message={lastCheck.message ?? 'The check failed.'} />}
      {pullFailed && (
        <FormAlert
          message={`New orders are not coming from Shop365. ${lastOrderPull.message ?? 'The last order check failed.'}`}
        />
      )}
      {pullFailed && (
        <p className="text-sm text-muted-foreground">
          Last tried {formatDateTime(lastOrderPull.at, timeZone)}.
        </p>
      )}
      {lastCheck && (
        <p className="text-sm text-muted-foreground">
          Last checked {formatDateTime(lastCheck.at, timeZone)}.
        </p>
      )}
    </div>
  );
}

/** The last stock push to Shop365, and a button to send all linked stock now. */
function StockPush({ connection, timeZone, disabled }) {
  const push = usePushOnlineStock();
  const last = connection.lastStockPush;

  return (
    <div className="grid gap-2 rounded-md border p-3" aria-live="polite">
      <p className="text-sm font-medium">Online stock</p>
      <p className="text-sm text-muted-foreground">
        Linked products (Products, Sell online) send their shop stock to Shop365 about every 30
        seconds.
      </p>
      {last && !last.ok && <FormAlert message={last.message ?? 'The last stock push failed.'} />}
      {last?.ok && (
        <p className="text-sm text-muted-foreground">
          Last sent {formatDateTime(last.at, timeZone)}.
        </p>
      )}
      <FormAlert message={push.error?.message} />
      <div>
        <Button
          type="button"
          variant="outline"
          disabled={disabled || push.isPending}
          aria-busy={push.isPending}
          onClick={() => push.mutate()}
        >
          {push.isPending ? <Spinner label="Sending" /> : <Send aria-hidden="true" />}
          Send stock now
        </Button>
      </div>
    </div>
  );
}

function ConnectionForm({ connection, timeZone }) {
  const ids = useId();
  const form = useFormState({ url: connection.url, key: '' });
  const save = useSaveOnlineStore();
  const check = useCheckOnlineStore();
  const disconnect = useDisconnectOnlineStore();
  const busy = save.isPending || check.isPending || disconnect.isPending;
  const failure = save.error ?? check.error ?? disconnect.error;

  function resetMutations() {
    save.reset();
    check.reset();
    disconnect.reset();
  }

  async function handleSubmit(event) {
    event.preventDefault();
    resetMutations();

    const clientErrors = collectErrors(validateConnection(form.values, connection.hasKey));
    if (clientErrors) {
      form.setErrors(clientErrors);
      return;
    }

    const key = form.values.key.trim();
    try {
      const data = await save.mutateAsync({ url: form.values.url.trim(), key: key || undefined });
      form.setValues({ url: data.connection.url, key: '' });
    } catch (error) {
      form.setErrors(fieldErrorsFromApi(error));
    }
  }

  async function handleDisconnect() {
    resetMutations();
    try {
      await disconnect.mutateAsync();
      form.setErrors({});
    } catch {
      // Shown by the form alert.
    }
  }

  const field = (name) => ({ name, value: form.values[name], onChange: form.handleChange });

  return (
    <form className="grid gap-4" onSubmit={handleSubmit} noValidate aria-labelledby={`${ids}-title`}>
      <div className="grid gap-1">
        <h2 id={`${ids}-title`} className="font-medium">
          Online store (Shop365)
        </h2>
        <p className="text-sm text-muted-foreground">
          Connect this POS to your shop on Shop365. After the Shop365 admin switches on POS for your
          shop, open POS Connection on your Shop365 dashboard and press Connect POS. It shows the
          address and a key that starts with s365pos_.
        </p>
      </div>

      <ConnectionStatus connection={connection} timeZone={timeZone} />
      <FormAlert message={failure?.message} />

      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Shop365 address" error={form.errors.url}>
          <Input
            type="url"
            inputMode="url"
            maxLength={300}
            autoComplete="off"
            spellCheck={false}
            placeholder="https://api.shop365.pk"
            {...field('url')}
          />
        </FormField>
        <FormField
          label="Shop365 key"
          hint={
            connection.hasKey
              ? `Saved key: ${connection.keyHint}… Leave empty to keep it.`
              : 'Shown once on your Shop365 dashboard. It is stored encrypted.'
          }
          error={form.errors.key}
        >
          <PasswordInput autoComplete="off" spellCheck={false} {...field('key')} />
        </FormField>
      </div>

      <div className="flex flex-wrap gap-2">
        <SubmitButton
          pending={save.isPending}
          pendingLabel="Connecting"
          icon={PlugZap}
          className="w-auto"
          disabled={busy}
        >
          Save and connect
        </SubmitButton>
        {connection.hasKey && (
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            aria-busy={check.isPending}
            onClick={() => {
              resetMutations();
              check.mutate();
            }}
          >
            {check.isPending ? <Spinner label="Checking" /> : <RefreshCw aria-hidden="true" />}
            Check again
          </Button>
        )}
        {connection.hasKey && (
          <ConfirmDialog
            title="Disconnect from Shop365?"
            description="This POS forgets the Shop365 key. To stop the key on Shop365 too, press Disconnect under POS Connection on your Shop365 dashboard."
            confirmLabel="Disconnect"
            destructive
            onConfirm={handleDisconnect}
          >
            <Button type="button" variant="outline" disabled={busy}>
              <Unplug aria-hidden="true" />
              Disconnect
            </Button>
          </ConfirmDialog>
        )}
      </div>

      {connection.hasKey && (
        <StockPush connection={connection} timeZone={timeZone} disabled={busy} />
      )}
    </form>
  );
}

/** Settings → Online store: connect this POS to its shop on Shop365 (super_admin only). */
export function OnlineStoreSection() {
  const { data: connection, error } = useOnlineStore();
  const { data: settings } = useSettings();

  if (connection) {
    return (
      <div className="grid gap-6">
        <ConnectionForm connection={connection} timeZone={settings?.timezone} />
        {connection.hasKey && <OnlineMoneyAccounts connection={connection} />}
      </div>
    );
  }
  if (error) {
    return <FormAlert message={error.message} />;
  }
  return <Skeleton className="h-48" aria-label="Loading the online store connection" />;
}
