import { Link } from 'react-router';
import { StatusBadge } from '@/components/StatusBadge';
import { PhotoGallery } from '@/features/attachments/PhotoGallery';
import { hasAccess, PAGE_ACCESS } from '@/features/auth/roles';
import { ACCOUNT_TYPE_LABELS } from '@/features/money-accounts/account-labels';
import { formatDateTime, formatMoney } from '@/lib/format';

export const LINK_CLASS = 'font-medium underline-offset-4 hover:underline';

/**
 * Supplier payment table columns: number, date and time, amount, where the money came from and
 * went, the purchase order (a link for `user`s who may open orders), photos and status.
 */
export function paymentColumns(settings, user) {
  const openOrders = hasAccess(user, PAGE_ACCESS.purchaseOrders);
  return [
    { id: 'number', header: 'Payment', cell: (payment) => payment.paymentNumber },
    {
      id: 'paidAt',
      header: 'Date and time',
      cell: (payment) => formatDateTime(payment.paidAt, settings?.timezone),
    },
    {
      id: 'amount',
      header: 'Amount',
      className: 'text-right tabular-nums',
      cell: (payment) => formatMoney(payment.amount, settings?.currencyLabel),
    },
    {
      id: 'account',
      header: 'From',
      // Payments made before money accounts only know they were cash.
      cell: (payment) => payment.account?.name ?? ACCOUNT_TYPE_LABELS[payment.method],
    },
    {
      id: 'paidTo',
      header: 'Paid to',
      className: 'whitespace-normal',
      cell: (payment) => payment.paidTo || '-',
    },
    { id: 'reference', header: 'Reference', cell: (payment) => payment.reference || '-' },
    {
      id: 'purchaseOrder',
      header: 'Purchase order',
      cell: ({ purchaseOrder }) => {
        if (!purchaseOrder) {
          return '-';
        }
        return openOrders ? (
          <Link to={`/purchase-orders/${purchaseOrder.id}`} className={LINK_CLASS}>
            {purchaseOrder.poNumber}
          </Link>
        ) : (
          purchaseOrder.poNumber
        );
      },
    },
    {
      id: 'photos',
      header: 'Photos',
      cell: (payment) => <PhotoGallery attachments={payment.attachments} />,
    },
    { id: 'status', header: 'Status', cell: (payment) => <StatusBadge status={payment.status} /> },
  ];
}
