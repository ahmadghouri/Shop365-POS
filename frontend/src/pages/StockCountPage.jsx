import { useParams } from 'react-router';
import { BackLink } from '@/components/BackLink';
import { DetailList } from '@/components/DetailList';
import { PageHeader } from '@/components/PageHeader';
import { QueryState } from '@/components/QueryState';
import { StatusBadge } from '@/components/StatusBadge';
import { CountSheet } from '@/features/inventory/CountSheet';
import { CountVariance } from '@/features/inventory/CountVariance';
import { LOCATION_LABELS } from '@/features/inventory/inventory-labels';
import { useStockCount } from '@/features/inventory/use-inventory';
import { useSettings } from '@/features/settings/use-settings';
import { formatDateTime } from '@/lib/format';

function StockCountDetail({ count }) {
  const { data: settings } = useSettings();

  return (
    <div className="grid gap-6">
      <PageHeader
        title={
          <span className="inline-flex flex-wrap items-center gap-3">
            {count.countNumber}
            <StatusBadge status={count.status} />
          </span>
        }
      />
      <DetailList
        items={[
          ['Location', LOCATION_LABELS[count.location]],
          ['Category', count.category?.name ?? 'All categories'],
          ['Started', `${formatDateTime(count.createdAt, settings?.timezone)} by ${count.createdBy.name}`],
          [
            'Completed',
            count.completedAt &&
              `${formatDateTime(count.completedAt, settings?.timezone)} by ${count.completedBy.name}`,
          ],
          ['Note', count.note],
        ]}
      />
      {count.status === 'open' && <CountSheet count={count} />}
      {count.status === 'completed' && <CountVariance count={count} />}
      {count.status === 'cancelled' && (
        <p className="text-muted-foreground">This count was cancelled. Stock did not change.</p>
      )}
    </div>
  );
}

/** One stock count: the counting sheet while open, the variance report once completed. */
export function StockCountPage() {
  const { countId } = useParams();
  const countQuery = useStockCount(countId);

  return (
    <div className="grid gap-6">
      <BackLink to="/inventory/counts">All stock counts</BackLink>
      <QueryState query={countQuery}>{(count) => <StockCountDetail count={count} />}</QueryState>
    </div>
  );
}
