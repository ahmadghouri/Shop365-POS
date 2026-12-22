import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { BackLink } from '@/components/BackLink';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { DatePicker } from '@/components/form/DatePicker';
import { FormAlert } from '@/components/form/FormAlert';
import { FormField } from '@/components/form/FormField';
import { SubmitButton } from '@/components/form/SubmitButton';
import { PageHeader } from '@/components/PageHeader';
import { QueryState } from '@/components/QueryState';
import { lineKey, linesError, linesTotal } from '@/features/products/form-rows';
import { lineErrorMessage } from '@/features/products/line-errors';
import { LineItemsEditor } from '@/features/products/LineItemsEditor';
import { formatRate } from '@/features/pos/pos-format';
import {
  applyTaxes,
  costsWithTax,
  discountError,
  discountFromRow,
  landedCostLabel,
  taxesError,
  taxesFromRows,
  toDiscountRow,
  toTaxRow,
} from '@/features/purchase-orders/purchase-taxes';
import { DiscountField } from '@/features/purchase-orders/DiscountField';
import { LastPurchase } from '@/features/purchase-orders/PurchaseHistory';
import { SalePriceWarning } from '@/features/purchase-orders/SalePriceWarning';
import { TaxRows } from '@/features/purchase-orders/TaxRows';
import { TaxSummary } from '@/features/purchase-orders/TaxSummary';
import {
  lastPurchaseOf,
  useCreatePurchaseOrder,
  useLastPurchases,
  usePurchaseOrder,
  useUpdatePurchaseOrder,
} from '@/features/purchase-orders/use-purchase-orders';
import { useSettings } from '@/features/settings/use-settings';
import { SupplierSelect } from '@/features/suppliers/SupplierSelect';
import { formatMoney } from '@/lib/format';

// Order lines keep the editor's shape, so a draft opens with its lines (and packs) as saved.
function toLines(order) {
  return (order?.items ?? []).map(
    ({ productId, productName, unitId, unitLabel, unitType, quantity, unitCost }) => ({
      productId,
      productName,
      unitId,
      unitLabel,
      unitType,
      quantity,
      unitCost,
    }),
  );
}

function PurchaseOrderForm({ order }) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  // Direct stock-in: the order is created and its receive dialog opens at once.
  const direct = !order && searchParams.get('direct') === '1';
  const { data: settings } = useSettings();
  const createOrder = useCreatePurchaseOrder();
  const updateOrder = useUpdatePurchaseOrder();
  const mutation = order ? updateOrder : createOrder;
  const [supplierId, setSupplierId] = useState(order?.supplier.id ?? '');
  const [expectedDate, setExpectedDate] = useState(order?.expectedDate?.slice(0, 10) ?? '');
  const [notes, setNotes] = useState(order?.notes ?? '');
  const [lines, setLines] = useState(() => toLines(order));
  const [taxRows, setTaxRows] = useState(() => (order?.taxes ?? []).map(toTaxRow));
  const [discountRow, setDiscountRow] = useState(() => toDiscountRow(order?.discount));
  const [message, setMessage] = useState(null);
  const lastPurchases = useLastPurchases(lines.map((line) => line.productId));
  const currencyLabel = settings?.currencyLabel;
  const subtotal = linesTotal(lines);
  const { discount, taxes, total } = applyTaxes(
    taxesFromRows(taxRows),
    subtotal,
    discountFromRow(discountRow),
  );
  const discountAmount = discount?.amount ?? 0;
  const unitCosts = costsWithTax(lines, total - (subtotal - discountAmount), discountAmount);
  const showBill = taxes.length > 0 || discountAmount > 0;
  const costLabel = landedCostLabel(taxes.length > 0, discountAmount > 0);
  const costByLine = new Map(lines.map((line, index) => [lineKey(line), unitCosts[index]]));

  async function handleSubmit(event) {
    event.preventDefault();
    const problem = supplierId
      ? (linesError(lines, { withCost: true }) ??
        discountError(discountRow, subtotal) ??
        taxesError(taxRows))
      : 'Choose a supplier.';
    if (problem) {
      setMessage(problem);
      return;
    }
    setMessage(null);

    const fields = {
      items: lines.map(({ productId, unitId, quantity, unitCost }) => ({
        productId,
        ...(unitId ? { unitId } : {}),
        quantity,
        unitCost,
      })),
      taxes: taxesFromRows(taxRows),
      discount: discountFromRow(discountRow),
      notes: notes.trim(),
    };
    try {
      if (order) {
        await updateOrder.mutateAsync({
          purchaseOrderId: order.id,
          ...fields,
          // Sent only when changed, so a draft whose supplier was deactivated still saves.
          ...(supplierId !== order.supplier.id ? { supplierId } : {}),
          expectedDate: expectedDate || null,
        });
        navigate(`/purchase-orders/${order.id}`);
      } else {
        const { purchaseOrder } = await createOrder.mutateAsync({
          supplierId,
          ...fields,
          ...(expectedDate ? { expectedDate } : {}),
        });
        navigate(`/purchase-orders/${purchaseOrder.id}${direct ? '?receive=1' : ''}`);
      }
    } catch (error) {
      setMessage(lineErrorMessage(error, lines));
    }
  }

  return (
    <form className="grid gap-6" onSubmit={handleSubmit} noValidate>
      <PageHeader
        title={order ? `Edit ${order.poNumber}` : direct ? 'Direct stock-in' : 'New purchase order'}
        description={
          direct
            ? 'List what arrived. The next step receives it into stock.'
            : 'The order is saved as a draft. Mark it as ordered when you send it to the supplier.'
        }
      />
      <FormAlert message={message} />
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Supplier">
          <SupplierSelect className="w-full" value={supplierId} onChange={setSupplierId} />
        </FormField>
        {!direct && (
          <FormField label="Expected date (optional)">
            <DatePicker value={expectedDate} onChange={setExpectedDate} />
          </FormField>
        )}
      </div>
      <LineItemsEditor
        lines={lines}
        onChange={setLines}
        withCost
        withPacks
        withRetail
        currencyLabel={currencyLabel}
        costNote={(line) =>
          showBill &&
          costByLine.get(lineKey(line)) !== null && (
            <span className="text-xs text-muted-foreground">
              {costLabel.charAt(0).toUpperCase() + costLabel.slice(1)}:{' '}
              {formatRate(costByLine.get(lineKey(line)), line.unitType, currencyLabel)}
            </span>
          )
        }
        lastCost={(line) => (
          <LastPurchase
            product={{ id: line.productId, name: line.productName }}
            purchase={lastPurchaseOf(lastPurchases, line.productId)}
          />
        )}
      />
      <DiscountField discount={discountRow} onChange={setDiscountRow} currencyLabel={currencyLabel} />
      <TaxRows taxes={taxRows} onChange={setTaxRows} currencyLabel={currencyLabel} />
      {showBill ? (
        <TaxSummary
          subtotal={subtotal}
          discount={discount}
          taxes={taxes}
          total={total}
          currencyLabel={currencyLabel}
        />
      ) : (
        <p className="text-right text-lg font-semibold tabular-nums">
          Total: {formatMoney(total, currencyLabel)}
        </p>
      )}
      <SalePriceWarning lines={lines} unitCosts={unitCosts} currencyLabel={currencyLabel} />
      <FormField label="Notes (optional)">
        <Textarea
          maxLength={1000}
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
        />
      </FormField>
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" asChild>
          <Link to={order ? `/purchase-orders/${order.id}` : '/purchase-orders'}>Cancel</Link>
        </Button>
        <SubmitButton pending={mutation.isPending} pendingLabel="Saving..." className="w-auto">
          {order ? 'Save changes' : direct ? 'Continue to receive' : 'Save draft'}
        </SubmitButton>
      </div>
    </form>
  );
}

/** New purchase order, direct stock-in (`?direct=1`), or editing a draft (`:purchaseOrderId/edit`). */
export function PurchaseOrderFormPage() {
  const { purchaseOrderId } = useParams();
  const orderQuery = usePurchaseOrder(purchaseOrderId);

  if (!purchaseOrderId) {
    return (
      <div className="grid gap-6">
        <BackLink to="/purchase-orders">All purchase orders</BackLink>
        <PurchaseOrderForm />
      </div>
    );
  }
  return (
    <div className="grid gap-6">
      <BackLink to={`/purchase-orders/${purchaseOrderId}`}>Back to the order</BackLink>
      <QueryState query={orderQuery}>
        {(order) =>
          order.status === 'draft' ? (
            <PurchaseOrderForm order={order} />
          ) : (
            <FormAlert
              message={`${order.poNumber} is ${order.status}; only drafts can be edited.`}
            />
          )
        }
      </QueryState>
    </div>
  );
}
