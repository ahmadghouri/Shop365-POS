import { useId, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PRICE_UNIT_LABELS } from '@/features/products/product-labels';
import { ReportSection, ReportTable } from '@/features/reports/ReportTable';
import { useMargins } from '@/features/reports/use-reports';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { formatMoney, formatStockInUnits } from '@/lib/format';

const NUMBER = 'text-right tabular-nums';

const FLAGS = Object.freeze({
  no_cost: { label: 'No cost', variant: 'secondary' },
  negative: { label: 'Loss', variant: 'destructive' },
  low: { label: 'Low margin', variant: 'outline', className: 'border-destructive/40 text-destructive' },
});

function FlagBadge({ flag }) {
  const config = FLAGS[flag];
  return config ? (
    <Badge variant={config.variant} className={config.className}>
      {config.label}
    </Badge>
  ) : null;
}

/** One row per product, each followed by rows for its units with their own fixed price. */
const flattenRows = (products) =>
  products.flatMap((product) => [
    { ...product, id: product.productId },
    ...product.unitPrices.map((unit) => ({ ...unit, id: `${product.productId}:${unit.label}`, parent: product })),
  ]);

/** Cost, price and margin per product and fixed-price unit, with thin or missing margins flagged. */
export function MarginsReport({ currencyLabel }) {
  const problemsId = useId();
  const [search, setSearch] = useState('');
  const [problemsOnly, setProblemsOnly] = useState(false);
  const margins = useMargins({ search: useDebouncedValue(search.trim(), 300) });

  const money = (paisa) => formatMoney(paisa, currencyLabel);
  const products = (margins.data?.products ?? []).filter((product) => !problemsOnly || product.flag);
  const forProduct = (cell) => (row) => (row.parent ? '' : cell(row));

  const table = {
    caption: 'Product margins',
    filename: 'product-margins',
    query: margins,
    rows: flattenRows(products),
    columns: [
      {
        id: 'name',
        header: 'Product',
        className: 'min-w-32 whitespace-normal',
        cell: (row) =>
          row.parent ? (
            <span className="pl-4 text-muted-foreground">{row.label}</span>
          ) : (
            <span className="font-medium">{row.name}</span>
          ),
        text: (row) => (row.parent ? `${row.parent.name}: ${row.label}` : row.name),
      },
      { id: 'category', header: 'Category', cell: forProduct((row) => row.category?.name ?? '-') },
      {
        id: 'stock',
        header: 'In stock',
        className: NUMBER,
        cell: forProduct((row) => formatStockInUnits(row.stock.total, row)),
      },
      { id: 'lastCost', header: 'Last cost', className: NUMBER, cell: forProduct((row) => money(row.lastCost)) },
      {
        id: 'cost',
        header: 'Avg cost',
        className: NUMBER,
        cell: (row) => money(row.parent ? row.cost : row.avgCost),
      },
      {
        id: 'price',
        header: 'Sale price',
        className: NUMBER,
        cell: (row) =>
          row.parent ? money(row.price) : `${money(row.salePrice)} ${PRICE_UNIT_LABELS[row.unitType]}`,
      },
      { id: 'margin', header: 'Margin', className: NUMBER, cell: (row) => money(row.margin) },
      {
        id: 'marginPercent',
        header: 'Margin %',
        className: NUMBER,
        cell: (row) => (row.marginPercent === null ? '-' : `${row.marginPercent}%`),
      },
      {
        id: 'flag',
        header: 'Flag',
        cell: (row) => <FlagBadge flag={row.flag} />,
        text: (row) => FLAGS[row.flag]?.label ?? '',
      },
    ],
    emptyMessage: problemsOnly ? 'No margin problems.' : 'No products found.',
  };

  return (
    <ReportSection
      title="Product margins"
      description={
        margins.data &&
        `Sale price less average cost, per price unit and per unit with its own price. ` +
          `Low margin: under ${margins.data.lowMarginPercent}%.`
      }
      actions={
        <div className="flex flex-wrap items-center gap-3">
          <Input
            type="search"
            className="w-48"
            placeholder="Search products"
            aria-label="Search margins"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <div className="flex items-center gap-2">
            <Checkbox
              id={problemsId}
              checked={problemsOnly}
              onCheckedChange={(checked) => setProblemsOnly(checked === true)}
            />
            <Label htmlFor={problemsId}>Show only problems</Label>
          </div>
        </div>
      }
    >
      <ReportTable table={table} />
    </ReportSection>
  );
}
