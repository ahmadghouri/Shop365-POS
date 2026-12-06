import { useState } from 'react';
import { Link } from 'react-router';
import { LogOut, ShoppingCart } from 'lucide-react';
import { FormAlert } from '@/components/form/FormAlert';
import { PageHeader } from '@/components/PageHeader';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { useAuth } from '@/features/auth/auth-context';
import { can, MANAGEMENT_ROLES } from '@/features/auth/roles';
import { SessionList } from '@/features/auth/SessionList';
import { useSessions } from '@/features/auth/use-sessions';
import { useBatches } from '@/features/inventory/use-inventory';
import { useProducts } from '@/features/products/use-products';
import { SalesOverview } from '@/features/reports/SalesOverview';
import { SummaryCards } from '@/features/reports/SummaryCards';
import { todayIn } from '@/features/reports/use-date-range-params';
import { useSalesSummary } from '@/features/reports/use-reports';
import { PAYMENT_METHOD_LABELS } from '@/features/sales/payment-methods';
import { useSettings } from '@/features/settings/use-settings';
import { formatMoney } from '@/lib/format';

/** Stock a manager should act on: low stock per location and expired batches. */
function StockAlerts() {
  // Counts come from the lists, so the card does not need the reports permission.
  const lowInShop = useProducts({ limit: 1, lowStock: 'shop' });
  const lowInWarehouse = useProducts({ limit: 1, lowStock: 'warehouse' });
  const expired = useBatches({ status: 'expired', limit: 1 });
  const alerts = [
    {
      label: 'Low in the shop',
      count: lowInShop.data?.pagination.total,
      to: '/products?lowStock=shop',
    },
    {
      label: 'Low in the warehouse',
      count: lowInWarehouse.data?.pagination.total,
      to: '/products?lowStock=warehouse',
    },
    { label: 'Expired batches', count: expired.data?.pagination.total, to: '/inventory/expiry' },
  ];

  return (
    <Card>
      <CardHeader>
        <CardTitle role="heading" aria-level={2}>
          Needs attention
        </CardTitle>
        <CardDescription>Stock to refill or take off the shelf.</CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="grid gap-3 sm:grid-cols-3">
          {alerts.map(({ label, count, to }) => (
            <li key={label}>
              <Link
                to={to}
                className="flex items-center justify-between gap-2 rounded-md border p-3 hover:bg-muted"
              >
                <span className="text-sm text-muted-foreground">{label}</span>
                {count === undefined ? (
                  <Skeleton className="h-7 w-8" />
                ) : (
                  <span className="text-xl font-semibold tabular-nums">{count}</span>
                )}
              </Link>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

/** Today's takings per payment method, net of refunds; the cash one is what the drawer should hold. */
function PaymentsToday({ rows, currencyLabel }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle role="heading" aria-level={2}>
          Payments today
        </CardTitle>
        <CardDescription>Taken by each method less refunds given back that way. Khata is left out.</CardDescription>
      </CardHeader>
      <CardContent>
        {rows ? (
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {rows.map((row) => (
              <div key={row.method} className="grid gap-1 rounded-md border p-3">
                <dt className="text-sm text-muted-foreground">
                  {row.method === 'cash' ? 'Cash in drawer today' : PAYMENT_METHOD_LABELS[row.method]}
                </dt>
                <dd className="text-xl font-semibold tabular-nums">
                  {formatMoney(row.net, currencyLabel)}
                </dd>
              </div>
            ))}
          </dl>
        ) : (
          <Skeleton className="h-16 w-full" />
        )}
      </CardContent>
    </Card>
  );
}

export function DashboardPage() {
  const { user, logoutAll } = useAuth();
  const { data: settings } = useSettings();
  const today = todayIn(settings?.timezone);
  // Wait for the shop time zone, so "today" is the shop's day.
  const summary = useSalesSummary({ dateFrom: today, dateTo: today }, { enabled: Boolean(settings) });
  const { sessions, status, error, reload, revoke } = useSessions();
  const [signingOutAll, setSigningOutAll] = useState(false);

  async function handleLogoutAll() {
    setSigningOutAll(true);
    try {
      await logoutAll();
    } catch {
      // logoutAll() always clears local state, even when the request fails.
    }
  }

  return (
    <div className="grid gap-6">
      <PageHeader
        title={`Welcome, ${user.name}`}
        description={can(user, 'reports') ? 'Sales at the shop today.' : 'Your sales today.'}
        actions={
          can(user, 'sell') && (
            <Button asChild>
              <Link to="/pos">
                <ShoppingCart aria-hidden="true" />
                Open the till
              </Link>
            </Button>
          )
        }
      />

      {summary.isError && <FormAlert message={summary.error.message} />}
      <SummaryCards summary={summary.data?.summary} currencyLabel={settings?.currencyLabel} />
      {!summary.isError && (
        <PaymentsToday
          rows={summary.data?.byPaymentMethod}
          currencyLabel={settings?.currencyLabel}
        />
      )}

      {MANAGEMENT_ROLES.includes(user.role) && <StockAlerts />}

      {settings && can(user, 'reports') && (
        <SalesOverview today={today} currencyLabel={settings.currencyLabel} />
      )}

      <Card>
        {/* On a phone the button moves under the description instead of squeezing it. */}
        <CardHeader className="max-sm:has-data-[slot=card-action]:grid-cols-1">
          <CardTitle>Active sessions</CardTitle>
          <CardDescription>Devices currently signed in to your account.</CardDescription>
          <CardAction className="max-sm:col-start-1 max-sm:row-start-3">
            <ConfirmDialog
              title="Sign out everywhere?"
              description="All your devices, including this one, will be signed out."
              confirmLabel="Sign out everywhere"
              destructive
              onConfirm={handleLogoutAll}
            >
              <Button variant="outline" size="sm" disabled={signingOutAll}>
                {signingOutAll ? <Spinner label="Signing out" /> : <LogOut aria-hidden="true" />}
                Sign out everywhere
              </Button>
            </ConfirmDialog>
          </CardAction>
        </CardHeader>
        <CardContent>
          <SessionList
            sessions={sessions}
            status={status}
            error={error}
            onRevoke={revoke}
            onRetry={reload}
          />
        </CardContent>
      </Card>
    </div>
  );
}
