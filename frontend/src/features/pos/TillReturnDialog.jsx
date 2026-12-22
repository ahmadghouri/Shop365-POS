import { useState } from 'react';
import { toast } from 'sonner';
import { FormDialog } from '@/components/FormDialog';
import { FormField } from '@/components/form/FormField';
import { Input } from '@/components/ui/input';
import { useOfflineBills } from '@/features/offline/use-offline-queue';
import { isReceiptCode, toInvoiceNo } from '@/features/sales/invoice-number';
import { returnableQuantity } from '@/features/sales/sale-lines';
import {
  useCreateReturnWithoutReceipt,
  useFetchSale,
  useFindSaleByInvoice,
} from '@/features/sales/use-sales';
import { MAX_REASON_LENGTH } from '@/features/sales/VoidSaleDialog';
import { useOnline } from '@/hooks/use-online';
import { isNetworkError } from '@/lib/api-client';
import { formatMoney } from '@/lib/format';
import { roundToCash } from '@/lib/pricing';
import { Cart } from './Cart';
import { ProductSearch } from './ProductSearch';
import { QuantityDialog } from './QuantityDialog';
import { keepOpenWhileSearching } from './search-escape';
import { MAX_CART_LINES, priceCart, toSaleItems, useCart } from './use-cart';

const NO_ISSUES = new Map();
const RECEIPT_NEEDS_INTERNET =
  'Returns from a receipt need the internet. Without it, scan or search the items to refund them.';

/**
 * Takes items back at the till. A scanned receipt (INV-... or OFF-...) hands its sale to `onReceipt`;
 * items scanned or searched without a receipt are refunded in cash at today's prices and go back on
 * the shop stock. Offline, such a refund is saved on this till and synced later. Mount it only while
 * open.
 */
export function TillReturnDialog({
  products,
  currencyLabel,
  scaleBarcode,
  onReceipt,
  onClose,
  onCloseAutoFocus,
}) {
  const cart = useCart();
  const createReturn = useCreateReturnWithoutReceipt();
  const findSale = useFindSaleByInvoice();
  const fetchSale = useFetchSale();
  const offlineBills = useOfflineBills();
  const online = useOnline();
  const [pickedProduct, setPickedProduct] = useState(null);
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState(null);
  const productsById = new Map(products.map((product) => [product.id, product]));
  const { lines, subtotal } = priceCart(cart.lines, productsById);
  const refund = roundToCash(subtotal).total;

  function add(added) {
    setPickedProduct(null);
    setMessage(added ? null : `A return can have at most ${MAX_CART_LINES} lines.`);
  }

  // A result picked by its exact unit barcode adds that unit, like a scan.
  function handlePick(product, unit) {
    if (unit) {
      add(cart.addUnit(product, unit));
    } else if (product.unitType === 'piece' && product.units.length === 1) {
      add(cart.addUnit(product, product.units[0]));
    } else if (product.units.length > 0 || product.unitType !== 'piece') {
      setPickedProduct(product);
    } else {
      add(cart.addQuantity(product, 1));
    }
  }

  async function openReceipt(invoiceNo) {
    if (!online) {
      setMessage(RECEIPT_NEEDS_INTERNET);
      return;
    }
    setMessage(null);
    try {
      const found = await findSale(invoiceNo);
      const sale = found?.status === 'completed' ? await fetchSale(found.id) : null;
      if (!found) {
        setMessage(`No sale found for ${invoiceNo}.`);
      } else if (!sale) {
        setMessage(`${invoiceNo} was voided, so nothing on it can be returned.`);
      } else if (!sale.items.some((item) => returnableQuantity(item) > 0)) {
        setMessage(`Everything on ${invoiceNo} has already been returned.`);
      } else {
        onReceipt(sale);
      }
    } catch (error) {
      setMessage(isNetworkError(error) ? RECEIPT_NEEDS_INTERNET : error.message);
    }
  }

  function handleNotFound(code, notFound = `No product found for "${code}".`) {
    if (isReceiptCode(code)) {
      openReceipt(toInvoiceNo(code));
    } else {
      setMessage(notFound);
    }
  }

  async function handleSubmit() {
    if (lines.length === 0) {
      setMessage('Scan or search the items the customer brings back.');
      return;
    }
    if (lines.some((line) => !line.available)) {
      setMessage('Remove the items that are no longer for sale.');
      return;
    }
    setMessage(null);

    try {
      toast.success(await (online ? refundOnline() : refundOffline()));
      onClose();
    } catch (error) {
      setMessage(error.message);
    }
  }

  async function refundOnline() {
    try {
      const { sale } = await createReturn.mutateAsync({
        clientRequestId: cart.requestId,
        items: toSaleItems(cart.lines),
        expectedTotal: refund,
        reason: reason.trim() || undefined,
      });
      return (
        `${sale.invoiceNo}: give ${formatMoney(sale.total, currencyLabel)} back in cash. ` +
        'The items are back on the shop stock.'
      );
    } catch (error) {
      // Without a response from the server, the refund is saved as when offline.
      if (isNetworkError(error)) {
        return refundOffline();
      }
      throw error;
    }
  }

  // The cart's request id goes with the refund, so one that did reach the server is not repeated.
  async function refundOffline() {
    await offlineBills.refund({ requestId: cart.requestId, lines, subtotal, reason: reason.trim() });
    return (
      `Refund saved on this till: give ${formatMoney(refund, currencyLabel)} back in cash. ` +
      'It syncs when the internet is back.'
    );
  }

  return (
    <>
      <FormDialog
        open
        onOpenChange={onClose}
        title="Return items"
        description="Scan the receipt to return from that sale. Without a receipt, scan or search each item: it is refunded in cash at today's price and goes back on the shop stock."
        submitLabel={`Refund ${formatMoney(refund, currencyLabel)}`}
        pendingLabel="Saving..."
        pending={createReturn.isPending}
        error={message}
        onSubmit={handleSubmit}
        onEscapeKeyDown={keepOpenWhileSearching}
        onCloseAutoFocus={onCloseAutoFocus}
        className="sm:max-w-2xl"
      >
        <ProductSearch
          products={products}
          currencyLabel={currencyLabel}
          scaleBarcode={scaleBarcode}
          placeholder="Scan the receipt or an item, or search by name"
          onScan={(product, unit) => add(cart.addUnit(product, unit))}
          onScaleScan={(product, quantity) => add(cart.addQuantity(product, quantity))}
          onPick={handlePick}
          onNotFound={handleNotFound}
        />
        <div className="flex min-h-32 flex-col rounded-md border">
          <Cart
            lines={lines}
            currencyLabel={currencyLabel}
            issues={NO_ISSUES}
            onSetCount={cart.setCount}
            onRemove={cart.remove}
            label="Returned items"
            emptyMessage="Nothing added yet."
          />
        </div>
        <p className="flex items-center justify-between text-lg font-semibold">
          <span>Refund in cash</span>
          <output aria-label="Refund in cash" className="tabular-nums">
            {formatMoney(refund, currencyLabel)}
          </output>
        </p>
        <FormField label="Reason (optional)">
          <Input
            maxLength={MAX_REASON_LENGTH}
            placeholder="Returned without a receipt"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        </FormField>
      </FormDialog>

      {pickedProduct && (
        <QuantityDialog
          key={pickedProduct.id}
          product={pickedProduct}
          currencyLabel={currencyLabel}
          addLabel="Add to return"
          onClose={() => setPickedProduct(null)}
          onAddUnit={(unit) => add(cart.addUnit(pickedProduct, unit))}
          onAddQuantity={(quantity) => add(cart.addQuantity(pickedProduct, quantity))}
        />
      )}
    </>
  );
}
