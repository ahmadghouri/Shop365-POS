import { StatusBadge } from '@/components/StatusBadge';
import { formatMoney } from '@/lib/format';
import { balanceStatus } from './supplier-balance';

/** A supplier balance as its status badge and amount. */
export function SupplierBalance({ balance, currencyLabel }) {
  const status = balanceStatus(balance);
  return (
    <span className="inline-flex items-center gap-2">
      <StatusBadge status={status} />
      {status !== 'paid_up' && (
        <span className="tabular-nums">{formatMoney(Math.abs(balance), currencyLabel)}</span>
      )}
    </span>
  );
}
