import { Link } from 'react-router';
import { DataTable } from '@/components/data-table/DataTable';
import { PageHeader } from '@/components/PageHeader';
import { useAuth } from '@/features/auth/auth-context';
import { hasAccess, PAGE_ACCESS } from '@/features/auth/roles';
import { AccountSelect } from '@/features/money-accounts/AccountSelect';
import { DateRangeFilter } from '@/features/reports/DateRangeFilter';
import {
  monthStart,
  todayIn,
  useDateRangeParams,
} from '@/features/reports/use-date-range-params';
import { useSettings } from '@/features/settings/use-settings';
import { LINK_CLASS, paymentColumns } from '@/features/suppliers/payment-columns';
import { SupplierSelect } from '@/features/suppliers/SupplierSelect';
import { useAllSupplierPayments } from '@/features/suppliers/use-suppliers';

/** Every payment to a supplier, this month by default, filtered by supplier, account and dates. */
export function SupplierPaymentsPage() {
  const { user } = useAuth();
  // A cashier who only keeps the accounts cannot open suppliers.
  const openSuppliers = hasAccess(user, PAGE_ACCESS.suppliers);
  const { data: settings } = useSettings();
  const { page, filters, setPage, setFilters } = useDateRangeParams({
    dateFrom: monthStart(todayIn(settings?.timezone)),
    supplierId: '',
    accountId: '',
  });
  const { supplierId, accountId, dateFrom, dateTo } = filters;
  const paymentsQuery = useAllSupplierPayments({ supplierId, accountId, dateFrom, dateTo, page });

  const [number, paidAt, ...details] = paymentColumns(settings, user);
  const columns = [
    number,
    paidAt,
    {
      id: 'supplier',
      header: 'Supplier',
      cell: (payment) =>
        openSuppliers ? (
          <Link to={`/suppliers/${payment.supplier.id}`} className={LINK_CLASS}>
            {payment.supplier.name}
          </Link>
        ) : (
          payment.supplier.name
        ),
    },
    ...details,
  ];

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Supplier payments"
        description="Every payment to a supplier: from which account, to whom, for which order."
      />
      <div className="flex flex-wrap items-end gap-3">
        {openSuppliers && (
          <SupplierSelect
            className="w-48"
            aria-label="Filter by supplier"
            status="all"
            allLabel="All suppliers"
            value={supplierId}
            onChange={(next) => setFilters({ supplierId: next })}
          />
        )}
        <AccountSelect
          className="w-56"
          aria-label="Filter by account"
          status="all"
          allLabel="All accounts"
          value={accountId}
          onChange={(next) => setFilters({ accountId: next })}
        />
        <DateRangeFilter dateFrom={dateFrom} dateTo={dateTo} onChange={setFilters} />
      </div>
      <DataTable
        caption="Supplier payments"
        columns={columns}
        rows={paymentsQuery.data?.payments}
        query={paymentsQuery}
        pagination={paymentsQuery.data?.pagination}
        onPageChange={setPage}
        emptyMessage="No supplier payments match your filters."
      />
    </div>
  );
}
