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
import { CashCountCard } from '@/features/cash-counts/CashCountCard';
import { useSessions } from '@/features/auth/use-sessions';
import { useBatches } from '@/features/inventory/use-inventory';
import { useProducts } from '@/features/products/use-products';
import { useAutoOrderCount } from '@/features/purchase-orders/use-purchase-orders';
import { SalesOverview } from '@/features/reports/SalesOverview';
import { CostPendingAlert } from '@/features/reports/CostPending';
import { DateRangeFilter } from '@/features/reports/DateRangeFilter';
import { SummaryCards } from '@/features/reports/SummaryCards';
import { todayIn, useDateRangeParams } from '@/features/reports/use-date-range-params';
import { useSalesSummary } from '@/features/reports/use-reports';
import { PAYMENT_METHOD_LABELS } from '@/features/sales/payment-methods';
import { useSettings } from '@/features/settings/use-settings';
import { formatDate, formatMoney } from '@/lib/format';

/** Stock a manager should act on: low stock per location, expired batches and automatic drafts. */
function StockAlerts() {
  // Counts come from the lists, so the card does not need the reports permission.
  const lowInShop = useProducts({ limit: 1, lowStock: 'shop' });
  const lowInWarehouse = useProducts({ limit: 1, lowStock: 'warehouse' });
  const expired = useBatches({ status: 'expired', limit: 1 });
  const autoOrders = useAutoOrderCount();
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
    { label: 'Auto orders to check', count: autoOrders, to: '/purchase-orders/auto' },
  ];

  return (
    <Card>
      <CardHeader>
        <CardTitle role="heading" aria-level={2}>
          Needs attention
        </CardTitle>
        <CardDescription>
          Stock to refill or take off the shelf, and orders drafted for low stock.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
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

/** "today", "on 05-Dec-2026" or "from 01-Dec-2026 to 05-Dec-2026". */
function daysText({ dateFrom, dateTo }, today) {
  if (dateFrom === dateTo) {
    return dateTo === today ? 'today' : `on ${formatDate(dateTo)}`;
  }
  return `from ${formatDate(dateFrom)} to ${formatDate(dateTo)}`;
}

/** Takings per payment method, net of refunds; today's cash is what the drawer should hold. */
function Payments({ rows, isToday, currencyLabel }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle role="heading" aria-level={2}>
          {isToday ? 'Payments today' : 'Payments'}
        </CardTitle>
        <CardDescription>Taken by each method less refunds given back that way. Khata is left out.</CardDescription>
      </CardHeader>
      <CardContent>
        {rows ? (
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {rows.map((row) => (
              <div key={row.method} className="grid gap-1 rounded-md border p-3">
                <dt className="text-sm text-muted-foreground">
                  {row.method === 'cash' && isToday
                    ? 'Cash in drawer today'
                    : PAYMENT_METHOD_LABELS[row.method]}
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
  // With the reports permission any days can be checked; everyone else sees only today.
  const pickDays = can(user, 'reports');
  const { filters, setFilters } = useDateRangeParams();
  const range = pickDays
    ? { dateFrom: filters.dateFrom, dateTo: filters.dateTo }
    : { dateFrom: today, dateTo: today };
  const isToday = range.dateFrom === today && range.dateTo === today;
  // Wait for the shop time zone, so "today" is the shop's day.
  const summary = useSalesSummary(range, { enabled: Boolean(settings) });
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
        description={pickDays ? `Sales at the shop ${daysText(range, today)}.` : 'Your sales today.'}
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

      {pickDays && (
        <DateRangeFilter
          dateFrom={range.dateFrom}
          dateTo={range.dateTo}
          onChange={setFilters}
        />
      )}
      {summary.isError && <FormAlert message={summary.error.message} />}
      <SummaryCards summary={summary.data?.summary} currencyLabel={settings?.currencyLabel} />
      {can(user, 'reports') && <CostPendingAlert lines={summary.data?.costPendingLines} />}
      {!summary.isError && (
        <Payments
          rows={summary.data?.byPaymentMethod}
          isToday={isToday}
          currencyLabel={settings?.currencyLabel}
        />
      )}

      {user.role === 'cashier' && (
        <CashCountCard currencyLabel={settings?.currencyLabel} timeZone={settings?.timezone} />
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
