import { useState } from 'react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { ClipboardList } from 'lucide-react';
import { DataTable } from '@/components/data-table/DataTable';
import { FormAlert } from '@/components/form/FormAlert';
import { FormField } from '@/components/form/FormField';
import { PageHeader } from '@/components/PageHeader';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/features/auth/auth-context';
import { can } from '@/features/auth/roles';
import { PRICE_UNIT_LABELS } from '@/features/products/product-labels';
import { useCreatePurchaseOrder } from '@/features/purchase-orders/use-purchase-orders';
import { useDaysInput } from '@/features/reports/use-days-input';
import { useReorder } from '@/features/reports/use-reports';
import { useSettings } from '@/features/settings/use-settings';
import { SupplierSelect } from '@/features/suppliers/SupplierSelect';
import { formatMoney, formatQuantity, formatStockInUnits } from '@/lib/format';

const NUMBER = 'text-right tabular-nums';
const MAX_DAYS = 90;

/** "24 pcs (2 × Box of 12)" for a product with units, otherwise just the quantity. */
function formatSuggested(row) {
  const quantity = formatQuantity(row.suggestedQuantity, row.unitType);
  return row.unit
    ? `${quantity} (${row.suggestedQuantity / row.unit.quantity} × ${row.unit.label})`
    : quantity;
}

/** Selected rows per supplier id. */
function groupBySupplier(rows, supplierOf) {
  const groups = new Map();
  for (const row of rows) {
    const supplierId = supplierOf(row);
    groups.set(supplierId, [...(groups.get(supplierId) ?? []), row]);
  }
  return groups;
}

/** What to order: products that will run out within the chosen days, and draft orders for them. */
export function ReorderPage() {
  const { user } = useAuth();
  const { data: settings } = useSettings();
  const navigate = useNavigate();
  const canOrder = can(user, 'purchaseOrders');
  const daysInput = useDaysInput(14, MAX_DAYS);
  const reorderQuery = useReorder({ days: daysInput.days });
  const createOrder = useCreatePurchaseOrder();
  const [selected, setSelected] = useState(() => new Set());
  // Suppliers chosen on this page for products that were never received from one.
  const [chosenSuppliers, setChosenSuppliers] = useState({});
  const [message, setMessage] = useState(null);

  const rows = reorderQuery.data?.products ?? [];
  const selectedRows = rows.filter((row) => selected.has(row.productId));
  const supplierOf = (row) => chosenSuppliers[row.productId] || row.lastSupplier?.id || '';
  const money = (paisa) => formatMoney(paisa, settings?.currencyLabel);

  function toggle(productId, checked) {
    setSelected((current) => {
      const next = new Set(current);
      if (checked) {
        next.add(productId);
      } else {
        next.delete(productId);
      }
      return next;
    });
  }

  async function createDrafts() {
    const missing = selectedRows.filter((row) => !supplierOf(row));
    if (missing.length > 0) {
      setMessage(`Choose a supplier for ${missing.map((row) => row.name).join(', ')}.`);
      return;
    }
    setMessage(null);

    let created = 0;
    try {
      for (const [supplierId, lines] of groupBySupplier(selectedRows, supplierOf)) {
        await createOrder.mutateAsync({
          supplierId,
          items: lines.map((row) => ({
            productId: row.productId,
            quantity: row.suggestedQuantity,
            unitCost: row.lastCost,
          })),
        });
        created += 1;
      }
    } catch (error) {
      setMessage(
        `${created > 0 ? `${created} draft orders were created, then: ` : ''}${error.message}`,
      );
      return;
    }
    toast.success(created === 1 ? 'Created 1 draft order.' : `Created ${created} draft orders.`);
    navigate('/purchase-orders?status=draft');
  }

  const allSelected = rows.length > 0 && selectedRows.length === rows.length;
  const columns = [
    ...(canOrder
      ? [
          {
            id: 'select',
            header: (
              <Checkbox
                aria-label="Select all products"
                checked={allSelected}
                onCheckedChange={(checked) =>
                  setSelected(new Set(checked ? rows.map((row) => row.productId) : []))
                }
              />
            ),
            className: 'w-10',
            cell: (row) => (
              <Checkbox
                aria-label={`Select ${row.name}`}
                checked={selected.has(row.productId)}
                onCheckedChange={(checked) => toggle(row.productId, checked === true)}
              />
            ),
          },
        ]
      : []),
    {
      id: 'name',
      header: 'Product',
      className: 'min-w-32 font-medium whitespace-normal',
      cell: (row) => row.name,
    },
    {
      id: 'stock',
      header: 'In stock',
      className: NUMBER,
      cell: (row) => formatStockInUnits(row.stock.total, row),
    },
    {
      id: 'daily',
      header: 'Sold a day',
      className: NUMBER,
      cell: (row) => formatQuantity(row.avgDaily, row.unitType),
    },
    { id: 'suggested', header: 'Order', className: NUMBER, cell: formatSuggested },
    {
      id: 'supplier',
      header: 'Supplier',
      className: 'min-w-44',
      cell: (row) =>
        row.lastSupplier || !canOrder ? (
          (row.lastSupplier?.name ?? '-')
        ) : (
          <SupplierSelect
            className="w-44"
            aria-label={`Supplier for ${row.name}`}
            value={chosenSuppliers[row.productId] ?? ''}
            onChange={(supplierId) =>
              setChosenSuppliers((current) => ({ ...current, [row.productId]: supplierId }))
            }
          />
        ),
    },
    {
      id: 'cost',
      header: 'Last cost',
      className: NUMBER,
      cell: (row) => `${money(row.lastCost)} ${PRICE_UNIT_LABELS[row.unitType]}`,
    },
  ];

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Reorder"
        description={`Products that will run short: enough for the chosen days at the average daily sales of the last ${reorderQuery.data?.salesDays ?? 30} days, and at least twice the low-stock level.`}
        actions={
          canOrder && (
            <Button
              disabled={selectedRows.length === 0 || createOrder.isPending}
              onClick={createDrafts}
            >
              <ClipboardList aria-hidden="true" />
              Create draft orders
            </Button>
          )
        }
      />

      <FormField label="Days to cover" error={daysInput.error} className="w-36">
        <Input
          type="number"
          min={1}
          max={MAX_DAYS}
          value={daysInput.input}
          onChange={(event) => daysInput.setInput(event.target.value)}
        />
      </FormField>

      <FormAlert message={message} />

      <DataTable
        caption="Reorder suggestions"
        columns={columns}
        rows={rows}
        getRowId={(row) => row.productId}
        query={reorderQuery}
        emptyMessage="Nothing needs ordering for these days."
      />
    </div>
  );
}
