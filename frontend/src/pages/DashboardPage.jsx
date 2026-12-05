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
import { MANAGEMENT_ROLES } from '@/features/auth/roles';
import { SessionList } from '@/features/auth/SessionList';
import { useSessions } from '@/features/auth/use-sessions';
import { useBatches } from '@/features/inventory/use-inventory';
import { SummaryCards } from '@/features/reports/SummaryCards';
import { todayIn } from '@/features/reports/use-date-range-params';
import { useSalesSummary, useStockValue } from '@/features/reports/use-reports';
import { useSettings } from '@/features/settings/use-settings';

/** Stock a manager should act on: low stock per location and expired batches. */
function StockAlerts() {
  const stockValue = useStockValue();
  const expired = useBatches({ status: 'expired', limit: 1 });
  const lowStock = stockValue.data?.lowStock;
  const alerts = [
    { label: 'Low in the shop', count: lowStock?.shop, to: '/products?lowStock=shop' },
    {
      label: 'Low in the warehouse',
      count: lowStock?.warehouse,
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

export function DashboardPage() {
  const { user, logoutAll } = useAuth();
  const { data: settings } = useSettings();
  const today = todayIn(settings?.timezone);
  // Wait for the shop time zone, so "today" is the shop's day.
  const summary = useSalesSummary({ dateFrom: today, dateTo: today }, { enabled: Boolean(settings) });
  const { sessions, status, error, reload, revoke } = useSessions();
  const [signingOutAll, setSigningOutAll] = useState(false);
  const isManagement = MANAGEMENT_ROLES.includes(user.role);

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
        description={isManagement ? 'Sales at the shop today.' : 'Your sales today.'}
        actions={
          <Button asChild>
            <Link to="/pos">
              <ShoppingCart aria-hidden="true" />
              Open the till
            </Link>
          </Button>
        }
      />

      {summary.isError && <FormAlert message={summary.error.message} />}
      <SummaryCards summary={summary.data?.summary} currencyLabel={settings?.currencyLabel} />

      {isManagement && <StockAlerts />}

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
