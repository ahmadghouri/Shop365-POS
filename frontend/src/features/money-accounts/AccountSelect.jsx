import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useSettings } from '@/features/settings/use-settings';
import { formatMoney } from '@/lib/format';
import { ACCOUNT_TYPE_LABELS } from './account-labels';
import { useMoneyAccounts } from './use-money-accounts';

// Radix Select does not allow an empty item value, so "all" stands for no filter.
const ALL = 'all';

/**
 * Money account picker that emits an account id; each option shows the type and balance.
 * `status="all"` also offers inactive accounts. With `allLabel` it is a filter where '' means
 * any account. Other props (id, aria-*, className) go to the trigger, so it works inside FormField.
 */
export function AccountSelect({ value, onChange, status = 'active', allLabel, ...props }) {
  const { data: settings } = useSettings();
  const { data: accounts = [] } = useMoneyAccounts({ status });

  return (
    <Select
      value={value || (allLabel ? ALL : '')}
      onValueChange={(next) => onChange(next === ALL ? '' : next)}
    >
      <SelectTrigger {...props}>
        <SelectValue placeholder="Choose an account" />
      </SelectTrigger>
      <SelectContent>
        {allLabel && <SelectItem value={ALL}>{allLabel}</SelectItem>}
        {accounts.map((account) => (
          <SelectItem key={account.id} value={account.id}>
            {account.name} ({ACCOUNT_TYPE_LABELS[account.type]},{' '}
            {formatMoney(account.balance, settings?.currencyLabel)})
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
