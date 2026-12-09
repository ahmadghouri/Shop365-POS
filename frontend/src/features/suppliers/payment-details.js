import { useState } from 'react';
import { useMoneyAccounts } from '@/features/money-accounts/use-money-accounts';

/** "HBL, Karachi Traders, 0042-7900" from the parts a saved bank account has. */
export const bankAccountLabel = (account) =>
  [account.bankName, account.accountTitle, account.accountNumber].filter(Boolean).join(', ');

/**
 * How a supplier is paid: `{ accountId, paidTo, reference, photos }` and a setter that merges
 * changes. The account is the first cash account until one is chosen.
 */
export function usePaymentDetails() {
  const { data: accounts = [] } = useMoneyAccounts({ status: 'active' });
  const [details, setDetails] = useState({ accountId: null, paidTo: '', reference: '', photos: [] });
  const update = (changes) => setDetails((current) => ({ ...current, ...changes }));
  const accountId =
    details.accountId ?? accounts.find((account) => account.type === 'cash')?.id ?? '';
  return [{ ...details, accountId }, update];
}

/** The request fields of `details`; empty texts are left out. */
export const paymentDetailsBody = ({ accountId, paidTo, reference, photos }) => ({
  accountId,
  paidTo: paidTo.trim() || undefined,
  reference: reference.trim() || undefined,
  attachmentIds: photos.map((photo) => photo.id),
});
