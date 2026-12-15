import { useState } from 'react';
import { Link } from 'react-router';
import { DataTable } from '@/components/data-table/DataTable';
import { StatusBadge } from '@/components/StatusBadge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAuth } from '@/features/auth/auth-context';
import { hasAccess, PAGE_ACCESS } from '@/features/auth/roles';
import { LOCATION_LABELS, movementLabel } from '@/features/inventory/inventory-labels';
import { useMovements } from '@/features/inventory/use-inventory';
import { formatRate, formatSoldAmount } from '@/features/pos/pos-format';
import { usePurchaseHistory } from '@/features/purchase-orders/use-purchase-orders';
import { useProductPriceChanges, useProductSales } from '@/features/reports/use-reports';
import { useSettings } from '@/features/settings/use-settings';
import { formatDate, formatDateTime, formatMoney, formatQuantity } from '@/lib/format';
import { cn } from '@/lib/utils';

const NUMBER = 'text-right tabular-nums';
const LINK = 'font-medium underline-offset-4 hover:underline';
// Stock movement references that have their own page.
const REF_PATHS = Object.freeze({
  sale: '/sales',
  purchase_order: '/purchase-orders',
  stock_count: '/inventory/counts',
  expense: '/finance/expenses',
});
const CHANGE_LABELS = Object.freeze({
  salePrice: 'Sale price',
  avgCost: 'Avg cost',
  lastCost: 'Last cost',
});

function StockHistory({ product, timeZone }) {
  const [page, setPage] = useState(1);
  const query = useMovements({ page, productId: product.productId });
  return (
    <DataTable
      caption="Stock history"
      rows={query.data?.movements}
      query={query}
      pagination={query.data?.pagination}
      onPageChange={setPage}
      emptyMessage="No stock changes yet."
      columns={[
        {
          id: 'date',
          header: 'Date',
          className: 'text-muted-foreground',
          cell: (movement) => formatDateTime(movement.createdAt, timeZone),
        },
        { id: 'location', header: 'Location', cell: (movement) => LOCATION_LABELS[movement.location] },
        { id: 'type', header: 'Type', className: 'min-w-32 whitespace-normal', cell: movementLabel },
        {
          id: 'change',
          header: 'Change',
          className: NUMBER,
          cell: (movement) => (
            <span className={cn(movement.quantity < 0 ? 'text-destructive' : 'text-success')}>
              {movement.quantity > 0 && '+'}
              {formatQuantity(movement.quantity, product.unitType)}
            </span>
          ),
        },
        {
          id: 'balance',
          header: 'Balance after',
          className: NUMBER,
          cell: (movement) => formatQuantity(movement.balanceAfter, product.unitType),
        },
        {
          id: 'reference',
          header: 'Reference',
          cell: (movement) => {
            const path = REF_PATHS[movement.ref?.kind];
            return path ? (
              <Link to={`${path}/${movement.ref.id}`} className={LINK}>
                Open
              </Link>
            ) : (
              '-'
            );
          },
        },
        { id: 'by', header: 'By', cell: (movement) => movement.createdBy.name ?? '-' },
      ]}
    />
  );
}

function Purchases({ product, currencyLabel, timeZone }) {
  const [page, setPage] = useState(1);
  const query = usePurchaseHistory(product.productId, page);
  return (
    <DataTable
      caption="Purchases"
      rows={query.data?.purchases}
      query={query}
      pagination={query.data?.pagination}
      onPageChange={setPage}
      getRowId={(purchase) => `${purchase.purchaseOrderId}-${purchase.receivedAt}`}
      emptyMessage="Not bought yet."
      columns={[
        {
          id: 'date',
          header: 'Received',
          cell: (purchase) => formatDate(purchase.receivedAt, timeZone),
        },
        {
          id: 'supplier',
          header: 'Supplier',
          cell: (purchase) => (
            <Link to={`/suppliers/${purchase.supplier.id}`} className={LINK}>
              {purchase.supplier.name}
            </Link>
          ),
        },
        {
          id: 'order',
          header: 'Order',
          cell: (purchase) => (
            <Link to={`/purchase-orders/${purchase.purchaseOrderId}`} className={LINK}>
              {purchase.poNumber}
            </Link>
          ),
        },
        {
          id: 'quantity',
          header: 'Bought',
          className: NUMBER,
          cell: (purchase) => (
            <>
              <span className="block">{formatQuantity(purchase.quantity, purchase.unitType)}</span>
              {purchase.kaatQuantity > 0 && (
                <span className="text-xs text-muted-foreground">
                  Kaat {formatQuantity(purchase.kaatQuantity, purchase.unitType)}
                </span>
              )}
            </>
          ),
        },
        {
          id: 'cost',
          header: 'Cost',
          className: NUMBER,
          cell: (purchase) => formatRate(purchase.unitCost, purchase.unitType, currencyLabel),
        },
        {
          id: 'total',
          header: 'Total',
          className: NUMBER,
          cell: (purchase) => (
            <>
              <span className="block">{formatMoney(purchase.total, currencyLabel)}</span>
              {purchase.taxAmount > 0 && (
                <span className="text-xs text-muted-foreground">
                  + {formatMoney(purchase.taxAmount, currencyLabel)} tax
                </span>
              )}
              {purchase.discountAmount > 0 && (
                <span className="text-xs text-muted-foreground">
                  - {formatMoney(purchase.discountAmount, currencyLabel)} discount
                </span>
              )}
            </>
          ),
        },
      ]}
    />
  );
}

function Sales({ product, currencyLabel, timeZone }) {
  const [page, setPage] = useState(1);
  const query = useProductSales(product.productId, page);
  return (
    <DataTable
      caption="Sales"
      rows={query.data?.sales}
      query={query}
      pagination={query.data?.pagination}
      onPageChange={setPage}
      getRowId={(line) => line.lineId}
      emptyMessage="Not sold yet."
      columns={[
        {
          id: 'date',
          header: 'Date',
          className: 'text-muted-foreground',
          cell: (line) => formatDateTime(line.createdAt, timeZone),
        },
        {
          id: 'invoice',
          header: 'Invoice',
          cell: (line) => (
            <Link to={`/sales/${line.saleId}`} className={LINK}>
              {line.invoiceNo}
            </Link>
          ),
        },
        {
          id: 'quantity',
          header: 'Quantity',
          className: NUMBER,
          cell: (line) => formatQuantity(line.quantity, line.unitType),
        },
        { id: 'price', header: 'Sold as', cell: (line) => formatSoldAmount(line, currencyLabel) },
        {
          id: 'total',
          header: 'Line total',
          className: NUMBER,
          cell: (line) => formatMoney(line.lineTotal, currencyLabel),
        },
        {
          id: 'returned',
          header: 'Returned',
          className: NUMBER,
          cell: (line) =>
            line.returnedQuantity > 0 ? formatQuantity(line.returnedQuantity, line.unitType) : '-',
        },
        { id: 'status', header: 'Status', cell: (line) => <StatusBadge status={line.status} /> },
      ]}
    />
  );
}

function PriceChanges({ product, currencyLabel, timeZone }) {
  const [page, setPage] = useState(1);
  const query = useProductPriceChanges(product.productId, page);
  // Product prices and costs are per kg, L or piece; a unit price is for the whole unit.
  function formatValue(change, value) {
    if (change.field !== 'unitPrice') {
      return formatRate(value, product.unitType, currencyLabel);
    }
    return value === null ? 'Follows sale price' : formatMoney(value, currencyLabel);
  }

  return (
    <DataTable
      caption="Price changes"
      rows={query.data?.changes}
      query={query}
      pagination={query.data?.pagination}
      onPageChange={setPage}
      emptyMessage="No price changes yet."
      columns={[
        {
          id: 'date',
          header: 'Date',
          className: 'text-muted-foreground',
          cell: (change) => formatDateTime(change.createdAt, timeZone),
        },
        {
          id: 'field',
          header: 'Change',
          cell: (change) =>
            change.field === 'unitPrice' ? `${change.unit} price` : CHANGE_LABELS[change.field],
        },
        { id: 'from', header: 'From', className: NUMBER, cell: (change) => formatValue(change, change.from) },
        { id: 'to', header: 'To', className: NUMBER, cell: (change) => formatValue(change, change.to) },
        { id: 'by', header: 'By', cell: (change) => change.actor.name || '-' },
      ]}
    />
  );
}

/** A product's whole history: stock movements, purchases, sale lines and price edits. */
export function ProductHistoryTabs({ product }) {
  const { user } = useAuth();
  const { data: settings } = useSettings();
  const props = { product, currencyLabel: settings?.currencyLabel, timeZone: settings?.timezone };
  // A cashier with only reports cannot open stock movements or purchase orders.
  const showStock = hasAccess(user, PAGE_ACCESS.stock);
  const showPurchases = hasAccess(user, PAGE_ACCESS.purchaseOrders);

  return (
    <Tabs defaultValue={showStock ? 'stock' : 'sales'}>
      <TabsList>
        {showStock && <TabsTrigger value="stock">Stock history</TabsTrigger>}
        {showPurchases && <TabsTrigger value="purchases">Purchases</TabsTrigger>}
        <TabsTrigger value="sales">Sales</TabsTrigger>
        <TabsTrigger value="prices">Price changes</TabsTrigger>
      </TabsList>
      {showStock && (
        <TabsContent value="stock" className="pt-4">
          <StockHistory {...props} />
        </TabsContent>
      )}
      {showPurchases && (
        <TabsContent value="purchases" className="pt-4">
          <Purchases {...props} />
        </TabsContent>
      )}
      <TabsContent value="sales" className="pt-4">
        <Sales {...props} />
      </TabsContent>
      <TabsContent value="prices" className="pt-4">
        <PriceChanges {...props} />
      </TabsContent>
    </Tabs>
  );
}
