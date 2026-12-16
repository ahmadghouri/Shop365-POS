import { Link, Outlet, useNavigate } from 'react-router';
import { ArrowLeft, ReceiptText } from 'lucide-react';
import { SignOutButton } from '@/components/layout/SignOutButton';
import { ThemeToggle } from '@/components/layout/ThemeToggle';
import { Button } from '@/components/ui/button';
import { Toaster } from '@/components/ui/sonner';
import { useAuth } from '@/features/auth/auth-context';
import { MANAGEMENT_ROLES } from '@/features/auth/roles';
import { CashCountButton } from '@/features/cash-counts/CashCountButton';
import { TillOfflineStatus } from '@/features/offline/TillOfflineStatus';
import { useSettings } from '@/features/settings/use-settings';
import { ShortcutsHelp } from '@/features/shortcuts/ShortcutsHelp';
import { useShortcuts } from '@/features/shortcuts/shortcuts';
import { WriteOffButton } from '@/features/write-offs/WriteOffButton';

/** Full-screen till: no sidebar, only the shop, the signed-in cashier and sign out. */
export function PosLayout() {
  const { user } = useAuth();
  const { data: settings } = useSettings();
  const navigate = useNavigate();
  const canGoBack = MANAGEMENT_ROLES.includes(user.role);
  useShortcuts({
    tillSales: () => navigate('/sales'),
    backToApp: canGoBack && (() => navigate('/')),
  });

  return (
    <div className="flex h-svh flex-col bg-muted/40">
      <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b bg-background px-4">
        <div className="flex min-w-0 items-center gap-2">
          {canGoBack && (
            <Button asChild variant="ghost">
              <Link to="/">
                <ArrowLeft aria-hidden="true" />
                <span className="sr-only sm:not-sr-only">Back to app</span>
              </Link>
            </Button>
          )}
          <p className="truncate font-semibold">{settings?.shopName}</p>
        </div>
        <div className="flex items-center gap-2">
          <TillOfflineStatus />
          <p className="hidden text-sm text-muted-foreground sm:block">Cashier: {user.name}</p>
          <CashCountButton />
          <WriteOffButton />
          <Button asChild variant="ghost">
            <Link to="/sales">
              <ReceiptText aria-hidden="true" />
              <span className="sr-only sm:not-sr-only">Sales</span>
            </Link>
          </Button>
          <ShortcutsHelp />
          <ThemeToggle />
          <SignOutButton />
        </div>
      </header>
      <main className="min-h-0 flex-1 overflow-y-auto">
        <Outlet />
      </main>
      <Toaster />
    </div>
  );
}
