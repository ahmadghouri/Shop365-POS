import { useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { FormDialog } from '@/components/FormDialog';
import { DatePicker } from '@/components/form/DatePicker';
import { FormField } from '@/components/form/FormField';
import { MoneyInput } from '@/components/form/MoneyInput';
import { QuantityInput } from '@/components/form/QuantityInput';
import { PhotoPicker } from '@/features/attachments/PhotoPicker';
import { useAuth } from '@/features/auth/auth-context';
import { can } from '@/features/auth/roles';
import { LOCATION_LABELS } from '@/features/inventory/inventory-labels';
import { formatRate } from '@/features/pos/pos-format';
import { usePosCatalog } from '@/features/pos/use-pos';
import { PRICE_UNIT_LABELS, lineLabel } from '@/features/products/product-labels';
import { useSettings } from '@/features/settings/use-settings';
import { paymentDetailsBody, usePaymentDetails } from '@/features/suppliers/payment-details';
import { PaymentDetailsFields } from '@/features/suppliers/PaymentDetailsFields';
import { formatMoney, formatQuantity } from '@/lib/format';
import { linesTotal } from '@/features/products/form-rows';
import { lineErrorMessage, lineFieldError } from '@/features/products/line-errors';
import { DiscountField } from './DiscountField';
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
} from './purchase-taxes';
import { LastPurchase } from './PurchaseHistory';
import { SalePriceWarning } from './SalePriceWarning';
import { TaxRows } from './TaxRows';
import { TaxSummary } from './TaxSummary';
import { lastPurchaseOf, useLastPurchases, useReceivePurchaseOrder } from './use-purchase-orders';

const capitalize = (text) => text.charAt(0).toUpperCase() + text.slice(1);

/** Kaat: billed by the supplier but short on delivery, so it does not go into stock. */
function KaatField({ line, error, onChange }) {
  const inStock = (line.quantity ?? 0) - (line.kaatQuantity ?? 0);

  return (
    <>
      <QuantityInput
        aria-label={`Kaat of ${lineLabel(line)}`}
        aria-invalid={error ? true : undefined}
        unitType={line.unitType}
        value={line.kaatQuantity}
        onChange={onChange}
      />
      {error && <span className="block text-xs text-destructive">{error}</span>}
      <span className="text-xs text-muted-foreground">
        In stock: {formatQuantity(inStock, line.unitType)}
      </span>
    </>
  );
}

/**
 * Receives `order` in one step: stock goes in (shop-only products to the shop, the rest to the
 * warehouse), costs update and the supplier balance grows. Money paid now comes out of an
 * account. Mounted only while open.
 */
export function ReceiveDialog({ order, onClose }) {
  const { user } = useAuth();
  const { data: settings } = useSettings();
  const currencyLabel = settings?.currencyLabel;
  const receiveOrder = useReceivePurchaseOrder();
  const catalog = usePosCatalog();
  const [lines, setLines] = useState(() =>
    order.items.map((item) => ({ ...item, expiryDate: '', kaatQuantity: null })),
  );
  const [supplierInvoiceNo, setSupplierInvoiceNo] = useState('');
  const [paidAmount, setPaidAmount] = useState(0);
  const [payment, setPayment] = usePaymentDetails();
  // Starts with the order's taxes; the final bill may differ.
  const [taxRows, setTaxRows] = useState(() => order.taxes.map(toTaxRow));
  // Starts with the order's discount; the final bill may differ.
  const [discountRow, setDiscountRow] = useState(() => toDiscountRow(order.discount));
  const [message, setMessage] = useState(null);
  const lastPurchases = useLastPurchases(order.items.map((item) => item.productId));
  // Percent taxes apply to what arrived.
  const subtotal = linesTotal(lines);
  const { discount, taxes, total } = applyTaxes(
    taxesFromRows(taxRows),
    subtotal,
    discountFromRow(discountRow),
  );
  const discountAmount = discount?.amount ?? 0;
  const unitCosts = costsWithTax(lines, total - (subtotal - discountAmount), discountAmount);
  const showBill = taxes.length > 0 || discountAmount > 0;

  // Where the product is kept now; the order's snapshot covers products not in the catalog.
  function destination(line) {
    const product = catalog.data?.find((item) => item.id === line.productId);
    if (!product) {
      return line.location;
    }
    return product.shopOnly ? 'shop' : 'warehouse';
  }

  function updateLine(lineId, changes) {
    setLines((current) =>
      current.map((line) => (line.id === lineId ? { ...line, ...changes } : line)),
    );
  }

  async function handleSubmit() {
    const incomplete = lines.find((line) => line.quantity === null || line.unitCost === null);
    if (incomplete) {
      setMessage(
        `Enter the quantity (0 if it did not arrive) and cost for ${lineLabel(incomplete)}.`,
      );
      return;
    }
    if (paidAmount === null) {
      setMessage('Enter the amount paid now (0 if nothing was paid).');
      return;
    }
    if (paidAmount > 0 && !payment.accountId) {
      setMessage('Choose the account the payment comes from.');
      return;
    }
    const taxMessage = discountError(discountRow, subtotal) ?? taxesError(taxRows);
    if (taxMessage) {
      setMessage(taxMessage);
      return;
    }
    setMessage(null);

    try {
      await receiveOrder.mutateAsync({
        purchaseOrderId: order.id,
        items: lines.map((line) => ({
          lineId: line.id,
          quantity: line.quantity,
          unitCost: line.unitCost,
          ...(line.kaatQuantity > 0 ? { kaatQuantity: line.kaatQuantity } : {}),
          ...(line.expiryDate && line.quantity > 0 ? { expiryDate: line.expiryDate } : {}),
        })),
        ...(supplierInvoiceNo.trim() ? { supplierInvoiceNo: supplierInvoiceNo.trim() } : {}),
        paidAmount,
        ...(paidAmount > 0 ? paymentDetailsBody(payment) : {}),
        taxes: taxesFromRows(taxRows),
        discount: discountFromRow(discountRow),
      });
      toast.success(`${order.poNumber} was received into stock.`);
      onClose();
    } catch (error) {
      setMessage(lineErrorMessage(error, lines));
    }
  }

  return (
    <FormDialog
      open
      onOpenChange={onClose}
      title={`Receive ${order.poNumber}`}
      description="Change a quantity or cost if the delivery differs. A quantity of 0 means it did not arrive."
      submitLabel={`Receive ${formatMoney(total, currencyLabel)}`}
      pendingLabel="Receiving..."
      pending={receiveOrder.isPending}
      error={message}
      onSubmit={handleSubmit}
      className="sm:max-w-5xl"
    >
      {/* Sized by the dialog, so the table scrolls inside instead of widening it. */}
      <div className="rounded-md border contain-inline-size">
        <Table className="min-w-4xl">
          <TableHeader>
            <TableRow>
              {/* Wide enough for the "To warehouse" badge on a narrow screen. */}
              <TableHead className="min-w-36">Product</TableHead>
              <TableHead className="w-48">Received</TableHead>
              <TableHead className="w-44">Kaat (optional)</TableHead>
              <TableHead className="w-44">Cost</TableHead>
              <TableHead className="w-32">Last cost</TableHead>
              <TableHead className="w-40">Expiry (optional)</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {lines.map((line, index) => (
              // Top-aligned, so the cost hint under its input does not push the other cells down.
              <TableRow key={line.id} className="[&>td]:align-top">
                <TableCell className="pt-4 whitespace-normal">
                  <span className="grid gap-1">
                    <span className="font-medium">{lineLabel(line)}</span>
                    <Badge variant="outline">
                      To {LOCATION_LABELS[destination(line)].toLowerCase()}
                    </Badge>
                  </span>
                </TableCell>
                <TableCell>
                  <QuantityInput
                    aria-label={`Received quantity of ${lineLabel(line)}`}
                    unitType={line.unitType}
                    value={line.quantity}
                    onChange={(quantity) => updateLine(line.id, { quantity })}
                  />
                </TableCell>
                <TableCell>
                  <KaatField
                    line={line}
                    error={lineFieldError(receiveOrder.error, index, 'kaatQuantity')}
                    onChange={(kaatQuantity) => updateLine(line.id, { kaatQuantity })}
                  />
                </TableCell>
                <TableCell>
                  <MoneyInput
                    aria-label={`Cost of ${lineLabel(line)} ${PRICE_UNIT_LABELS[line.unitType]}`}
                    decimals={4}
                    currencyLabel={currencyLabel}
                    value={line.unitCost}
                    onChange={(unitCost) => updateLine(line.id, { unitCost })}
                  />
                  <span className="block text-xs text-muted-foreground">
                    {PRICE_UNIT_LABELS[line.unitType]}
                  </span>
                  {showBill && unitCosts[index] !== null && (
                    <span className="text-xs text-muted-foreground">
                      {capitalize(landedCostLabel(taxes.length > 0, discountAmount > 0))}:{' '}
                      {formatRate(unitCosts[index], line.unitType, currencyLabel)}
                    </span>
                  )}
                </TableCell>
                <TableCell className="pt-4">
                  <LastPurchase
                    product={{ id: line.productId, name: line.productName }}
                    purchase={lastPurchaseOf(lastPurchases, line.productId)}
                  />
                </TableCell>
                <TableCell>
                  <DatePicker
                    aria-label={`Expiry date of ${lineLabel(line)}`}
                    value={line.expiryDate}
                    onChange={(expiryDate) => updateLine(line.id, { expiryDate })}
                  />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <DiscountField discount={discountRow} onChange={setDiscountRow} currencyLabel={currencyLabel} />
      <TaxRows taxes={taxRows} onChange={setTaxRows} currencyLabel={currencyLabel} />
      {showBill && (
        <TaxSummary
          subtotal={subtotal}
          discount={discount}
          taxes={taxes}
          total={total}
          currencyLabel={currencyLabel}
        />
      )}
      <SalePriceWarning lines={lines} unitCosts={unitCosts} currencyLabel={currencyLabel} />
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <FormField label="Supplier invoice number (optional)">
          <Input
            maxLength={60}
            value={supplierInvoiceNo}
            onChange={(event) => setSupplierInvoiceNo(event.target.value)}
          />
        </FormField>
        {/* Paying now records a supplier payment; without that switch it stays 0. */}
        {can(user, 'supplierPayments') && (
          <FormField label="Paid now" hint="The rest is added to what you owe; paying more keeps the extra as an advance.">
            <MoneyInput currencyLabel={currencyLabel} value={paidAmount} onChange={setPaidAmount} />
          </FormField>
        )}
        {paidAmount > 0 && (
          <>
            <PaymentDetailsFields details={payment} onChange={setPayment} />
            <PhotoPicker
              value={payment.photos}
              onChange={(photos) => setPayment({ photos })}
              disabled={receiveOrder.isPending}
            />
          </>
        )}
      </div>
    </FormDialog>
  );
}
