import { useParams } from 'react-router';
import { BackLink } from '@/components/BackLink';
import { DetailList } from '@/components/DetailList';
import { PageHeader } from '@/components/PageHeader';
import { QueryState } from '@/components/QueryState';
import { StatusBadge } from '@/components/StatusBadge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useAuth } from '@/features/auth/auth-context';
import { can } from '@/features/auth/roles';
import { LOCATION_LABELS } from '@/features/inventory/inventory-labels';
import { useSettings } from '@/features/settings/use-settings';
import { useWriteOff } from '@/features/write-offs/use-write-offs';
import { WriteOffActions } from '@/features/write-offs/WriteOffActions';
import {
  WRITE_OFF_REASON_LABELS,
  isNoCostItem,
  writeOffBadge,
} from '@/features/write-offs/write-off-labels';
import { formatDate, formatDateTime, formatMoney, formatQuantity } from '@/lib/format';
import { lineTotal } from '@/lib/pricing';

const REVIEW_LABELS = { approved: 'Approved', rejected: 'Rejected', reversed: 'Approved' };

function WriteOffDetail({ writeOff }) {
  const { user } = useAuth();
  const { data: settings } = useSettings();
  const timeZone = settings?.timezone;
  const money = (paisa) => formatMoney(paisa, settings?.currencyLabel);
  const showCost = can(user, 'reports') && writeOff.status === 'approved';
  const hasNoCostItems = showCost && writeOff.items.some(isNoCostItem);

  return (
    <div className="grid gap-6">
      <PageHeader
        title={
          <span className="inline-flex flex-wrap items-center gap-3">
            {writeOff.writeOffNumber}
            <StatusBadge status={writeOffBadge(writeOff.status)} />
          </span>
        }
        actions={<WriteOffActions writeOff={writeOff} />}
      />
      <DetailList
        items={[
          ['Asked', `${formatDateTime(writeOff.createdAt, timeZone)} by ${writeOff.createdBy.name}`],
          [
            REVIEW_LABELS[writeOff.status],
            writeOff.reviewedBy &&
              `${formatDateTime(writeOff.reviewedAt, timeZone)} by ${writeOff.reviewedBy.name}`,
          ],
          ['Reason for rejecting', writeOff.reviewNote],
          [
            'Reversed',
            writeOff.reversedBy &&
              `${formatDateTime(writeOff.reversedAt, timeZone)} by ${writeOff.reversedBy.name}`,
          ],
          ['Reason for reversing', writeOff.reverseNote],
          ['Note', writeOff.note],
          ['Loss at cost', showCost && money(writeOff.totalCost)],
        ]}
      />
      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Product</TableHead>
              <TableHead>Reason</TableHead>
              <TableHead>From</TableHead>
              <TableHead className="text-right">Quantity</TableHead>
              {showCost && <TableHead className="text-right">Cost</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {writeOff.items.map((item) => (
              <TableRow key={`${item.productId}:${item.location}:${item.batchId ?? ''}`}>
                <TableCell className="font-medium whitespace-normal">
                  {item.productName}
                  {item.expiryDate && (
                    <span className="block text-xs font-normal text-muted-foreground">
                      Batch expiring {formatDate(item.expiryDate, 'UTC')}
                    </span>
                  )}
                </TableCell>
                <TableCell>{WRITE_OFF_REASON_LABELS[item.reason]}</TableCell>
                <TableCell>{LOCATION_LABELS[item.location]}</TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatQuantity(item.quantity, item.unitType)}
                </TableCell>
                {showCost && (
                  <TableCell className="text-right tabular-nums">
                    {isNoCostItem(item)
                      ? 'No cost'
                      : money(lineTotal(item.quantity, item.unitCost, item.unitType))}
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {hasNoCostItems && (
        <p className="text-sm text-muted-foreground">
          Items marked No cost had no cost when this was approved, so the real loss is higher than
          shown.
        </p>
      )}
      {writeOff.status === 'reversed' && (
        <p className="text-sm text-muted-foreground">
          The stock is back and this no longer counts as a loss.
        </p>
      )}
      {writeOff.status === 'pending' && (
        <p className="text-sm text-muted-foreground">
          The stock has not changed yet. It goes out when this write-off is approved.
        </p>
      )}
    </div>
  );
}

/** One write-off with its items, who asked and who decided, and the approval buttons. */
export function WriteOffDetailPage() {
  const { writeOffId } = useParams();
  const writeOffQuery = useWriteOff(writeOffId);

  return (
    <div className="grid gap-6">
      <BackLink to="/inventory/write-offs">All write-offs</BackLink>
      <QueryState query={writeOffQuery}>
        {(writeOff) => <WriteOffDetail writeOff={writeOff} />}
      </QueryState>
    </div>
  );
}
