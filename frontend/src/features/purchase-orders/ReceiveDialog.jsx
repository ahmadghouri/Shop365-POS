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
import { LOCATION_LABELS } from '@/features/inventory/inventory-labels';
import { usePosCatalog } from '@/features/pos/use-pos';
import { PRICE_UNIT_LABELS } from '@/features/products/product-labels';
import { useSettings } from '@/features/settings/use-settings';
import { formatMoney } from '@/lib/format';
import { linesTotal } from '@/features/products/form-rows';
import { lineErrorMessage } from '@/features/products/line-errors';
import { useReceivePurchaseOrder } from './use-purchase-orders';

/**
 * Receives `order` in one step: stock goes in (shop-only products to the shop, the rest to the
 * warehouse), costs update and the supplier balance grows. Mounted only while open.
 */
export function ReceiveDialog({ order, onClose }) {
  const { data: settings } = useSettings();
  const currencyLabel = settings?.currencyLabel;
  const receiveOrder = useReceivePurchaseOrder();
  const catalog = usePosCatalog();
  const [lines, setLines] = useState(() =>
    order.items.map((item) => ({ ...item, expiryDate: '' })),
  );
  const [supplierInvoiceNo, setSupplierInvoiceNo] = useState('');
  const [paidAmount, setPaidAmount] = useState(0);
  const [message, setMessage] = useState(null);
  const total = linesTotal(lines);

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
        `Enter the quantity (0 if it did not arrive) and cost for ${incomplete.productName}.`,
      );
      return;
    }
    if (paidAmount === null) {
      setMessage('Enter the amount paid now (0 if nothing was paid).');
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
          ...(line.expiryDate && line.quantity > 0 ? { expiryDate: line.expiryDate } : {}),
        })),
        ...(supplierInvoiceNo.trim() ? { supplierInvoiceNo: supplierInvoiceNo.trim() } : {}),
        paidAmount,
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
      className="sm:max-w-4xl"
    >
      {/* Sized by the dialog, so the table scrolls inside instead of widening it. */}
      <div className="rounded-md border contain-inline-size">
        <Table className="min-w-2xl">
          <TableHeader>
            <TableRow>
              <TableHead>Product</TableHead>
              <TableHead className="w-48">Received</TableHead>
              <TableHead className="w-44">Cost</TableHead>
              <TableHead className="w-40">Expiry (optional)</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {lines.map((line) => (
              // Top-aligned, so the cost hint under its input does not push the other cells down.
              <TableRow key={line.id} className="[&>td]:align-top">
                <TableCell className="pt-4 whitespace-normal">
                  <span className="grid gap-1">
                    <span className="font-medium">{line.productName}</span>
                    <Badge variant="outline">
                      To {LOCATION_LABELS[destination(line)].toLowerCase()}
                    </Badge>
                  </span>
                </TableCell>
                <TableCell>
                  <QuantityInput
                    aria-label={`Received quantity of ${line.productName}`}
                    unitType={line.unitType}
                    value={line.quantity}
                    onChange={(quantity) => updateLine(line.id, { quantity })}
                  />
                </TableCell>
                <TableCell>
                  <MoneyInput
                    aria-label={`Cost of ${line.productName} ${PRICE_UNIT_LABELS[line.unitType]}`}
                    currencyLabel={currencyLabel}
                    value={line.unitCost}
                    onChange={(unitCost) => updateLine(line.id, { unitCost })}
                  />
                  <span className="text-xs text-muted-foreground">
                    {PRICE_UNIT_LABELS[line.unitType]}
                  </span>
                </TableCell>
                <TableCell>
                  <DatePicker
                    aria-label={`Expiry date of ${line.productName}`}
                    value={line.expiryDate}
                    onChange={(expiryDate) => updateLine(line.id, { expiryDate })}
                  />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <FormField label="Supplier invoice number (optional)">
          <Input
            maxLength={60}
            value={supplierInvoiceNo}
            onChange={(event) => setSupplierInvoiceNo(event.target.value)}
          />
        </FormField>
        <FormField label="Paid now" hint="The rest is added to what you owe the supplier.">
          <MoneyInput currencyLabel={currencyLabel} value={paidAmount} onChange={setPaidAmount} />
        </FormField>
      </div>
    </FormDialog>
  );
}
