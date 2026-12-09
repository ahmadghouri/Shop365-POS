import { TriangleAlert } from 'lucide-react';
import { Link } from 'react-router';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { useAuth } from '@/features/auth/auth-context';
import { PAYMENT_METHOD_LABELS } from '@/features/sales/payment-methods';
import { useMissingSalesAccounts } from './use-cash-counts';

const listFormat = new Intl.ListFormat('en', { type: 'conjunction' });

/**
 * Warns that a count with money of `methods` cannot be approved, for each of them without an
 * active finance account in Settings > Sales money. Management only (it reads the accounts).
 */
export function MissingSalesAccounts({ methods }) {
  const { user } = useAuth();
  const missing = useMissingSalesAccounts(methods);
  if (!missing?.length) {
    return null;
  }

  return (
    <Alert variant="destructive">
      <TriangleAlert aria-hidden="true" />
      <AlertTitle>
        Choose a finance account for{' '}
        {listFormat.format(missing.map((method) => PAYMENT_METHOD_LABELS[method]))}
      </AlertTitle>
      <AlertDescription>
        <p>
          A count with this money cannot be approved until one is chosen in Settings under Sales
          money.{' '}
          {user?.role === 'super_admin' ? (
            <Link to="/settings" className="font-medium underline underline-offset-4">
              Open Settings
            </Link>
          ) : (
            'Ask the owner to choose one.'
          )}
        </p>
      </AlertDescription>
    </Alert>
  );
}
