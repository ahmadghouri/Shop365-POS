import { useRef, useState } from 'react';
import { CirclePause, List, ListRestart, RefreshCw, Tag, Trash2, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { FormAlert } from '@/components/form/FormAlert';
import { PrintOnce } from '@/components/PrintOnce';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/features/auth/auth-context';
import { can } from '@/features/auth/roles';
import { useOfflineBills } from '@/features/offline/use-offline-queue';
import { Cart } from '@/features/pos/Cart';
import { CheckoutPanel } from '@/features/pos/CheckoutPanel';
import { HeldBillsDialog, HoldBillDialog } from '@/features/pos/HeldBills';
import { PriceCheckDialog } from '@/features/pos/PriceCheckDialog';
import { ProductListDialog } from '@/features/pos/ProductListDialog';
import { ProductSearch } from '@/features/pos/ProductSearch';
import { QuantityDialog } from '@/features/pos/QuantityDialog';
import { PrintReceiptButton, Receipt } from '@/features/pos/Receipt';
import { saleErrorMessage, saleLineIssues } from '@/features/pos/sale-errors';
import { TillReturnDialog } from '@/features/pos/TillReturnDialog';
import {
  MAX_CART_LINES,
  cartCost,
  hasCount,
  itemDiscountError,
  priceCart,
  toSaleItems,
  useCart,
} from '@/features/pos/use-cart';
import { createHeldBill, MAX_HELD_BILLS, useHeldBills } from '@/features/pos/use-held-bills';
import { useCompleteSale, usePosCatalog } from '@/features/pos/use-pos';
import { isReceiptCode } from '@/features/sales/invoice-number';
import { ReturnSaleDialog } from '@/features/sales/ReturnSaleDialog';
import { useFetchLastSale } from '@/features/sales/use-sales';
import { useSettings } from '@/features/settings/use-settings';
import { useShortcutKeys, useShortcuts, useTypeInto } from '@/features/shortcuts/shortcuts';
import { useVoidLog } from '@/features/void-items/void-log';
import { useOnline } from '@/hooks/use-online';
import { isNetworkError } from '@/lib/api-client';
import { formatMoney } from '@/lib/format';

const NO_PRODUCTS = [];

/** Offline the till can sell only for cash to a walk-in customer. */
const canSellOffline = (payment) => payment.cashReceived !== undefined && !payment.customerId;

/** Till screen: scan or search, adjust the cart, take cash, print the receipt. */
export function PosPage() {
  const { user } = useAuth();
  const { data: settings } = useSettings();
  const catalog = usePosCatalog();
  const cart = useCart();
  const voidLog = useVoidLog();
  const completeSale = useCompleteSale();
  const offlineBills = useOfflineBills();
  const online = useOnline();
  const [savingOffline, setSavingOffline] = useState(false);
  const [pickedProduct, setPickedProduct] = useState(null);
  // The last sale, for a reprint; `printing` puts it in the print area once per print.
  const [lastSale, setLastSale] = useState(null);
  const [printing, setPrinting] = useState(null);
  // The bill shown by Ctrl+P.
  const [previousBill, setPreviousBill] = useState(null);
  const fetchLastSale = useFetchLastSale();
  const [priceCheckOpen, setPriceCheckOpen] = useState(false);
  const [productListOpen, setProductListOpen] = useState(false);
  const heldBills = useHeldBills();
  const [holdOpen, setHoldOpen] = useState(false);
  const [heldBillsOpen, setHeldBillsOpen] = useState(false);
  const [returnOpen, setReturnOpen] = useState(false);
  // The sale of a receipt scanned in Return, open for its own return.
  const [receiptSale, setReceiptSale] = useState(null);
  const searchInputRef = useRef(null);
  const clearButtonRef = useRef(null);

  const currencyLabel = settings?.currencyLabel;
  const canReturn = can(user, 'voidsAndReturns');
  const products = catalog.data ?? NO_PRODUCTS;
  const productsById = new Map(products.map((product) => [product.id, product]));
  const { lines, subtotal } = priceCart(cart.lines, productsById);
  // Item and bill discounts: cashiers up to the shop's limit, managers and the owner without one.
  const discountRules = {
    isCashier: user.role === 'cashier',
    maxPercent: settings?.maxCashierDiscountPercent ?? 0,
  };
  const issues = saleLineIssues(completeSale.error, productsById);

  const keysOf = useShortcutKeys();
  // A scan works without a click on the search box first.
  useTypeInto(searchInputRef);

  // The checkout panel and the till bar handle their own keys; see features/shortcuts.
  useShortcuts({
    search: () => searchInputRef.current?.focus(),
    priceCheck: () => setPriceCheckOpen(true),
    productList: catalog.isSuccess && (() => setProductListOpen(true)),
    clear: () => clearButtonRef.current?.click(),
    hold: openHold,
    heldBills: () => setHeldBillsOpen(true),
    tillReturn: canReturn && catalog.isSuccess && (() => setReturnOpen(true)),
    printReceipt: lastSale && !previousBill && (() => printReceipt(lastSale)),
    quantity: editLastCount,
    previousBill: viewPreviousBill,
  });

  function addToCart(product, added) {
    setPickedProduct(null);
    if (!added) {
      toast.error(`A sale can have at most ${MAX_CART_LINES} lines. Complete this sale first.`);
      return;
    }
    if (product.hasExpiredStock) {
      toast.warning(`${product.name} has expired stock in the shop. Check the expiry date.`);
    }
  }

  // A result picked by its exact unit barcode adds that unit, like a scan.
  function handlePick(product, unit) {
    if (unit) {
      addToCart(product, cart.addUnit(product, unit));
    } else if (product.unitType === 'piece' && product.units.length === 1) {
      addToCart(product, cart.addUnit(product, product.units[0]));
    } else if (product.units.length > 0 || product.unitType !== 'piece') {
      setPickedProduct(product);
    } else {
      addToCart(product, cart.addQuantity(product, 1));
    }
  }

  // A receipt scanned for a sale is a return in the making; say where returns are taken.
  function handleNotFound(code, message = `No product found for "${code}".`) {
    if (!isReceiptCode(code)) {
      toast.error(message);
    } else if (canReturn) {
      toast.info(`${code} is a receipt. Use Return (${keysOf('tillReturn')}) to take items back from it.`);
    } else {
      toast.info(`${code} is a receipt, not a product. A manager can take a return.`);
    }
  }

  function clearCart() {
    cart.clear();
    completeSale.reset();
    searchInputRef.current?.focus();
  }

  // Items taken off a bill before payment are logged (Void items report); a sale or a hold is not.
  function removeLine(lineId) {
    voidLog.record(
      'removed',
      lines.filter((line) => line.id === lineId),
      cart.requestId,
    );
    cart.remove(lineId);
  }

  // F10: the count box of the item scanned last, selected so typing replaces it.
  function editLastCount() {
    const line =
      lines.find((cartLine) => cartLine.id === cart.lastLineId && hasCount(cartLine)) ??
      lines.findLast(hasCount);
    const input = line && document.querySelector(`[data-count-line="${line.id}"]`);
    if (!input) {
      toast.info(`Scan an item first, then press ${keysOf('quantity')} to change how many.`);
      return;
    }
    input.focus();
    input.select();
  }

  function setLineCount(lineId, count) {
    voidLog.record(
      'reduced',
      lines.filter((line) => line.id === lineId),
      cart.requestId,
      count,
    );
    cart.setCount(lineId, count);
  }

  function clearBill() {
    voidLog.record('cleared', lines, cart.requestId);
    clearCart();
  }

  function deleteHeldBill(id) {
    const bill = heldBills.bills.find((held) => held.id === id);
    if (bill) {
      voidLog.record('heldDeleted', priceCart(bill.lines, productsById).lines, bill.requestId);
    }
    heldBills.remove(id);
  }

  // Offline, or when the server cannot be reached, a cash sale is saved here and synced later.
  function handleComplete(checkout) {
    const { print, ...payment } = checkout;
    if (!online) {
      sellOffline(payment, print);
      return;
    }
    submitSale(
      { clientRequestId: cart.requestId, items: toSaleItems(cart.lines), ...payment },
      payment,
      print,
    );
  }

  function submitSale(payload, payment, print, allowShortStock = false) {
    completeSale.mutate(
      { ...payload, ...(allowShortStock && { allowShortStock: true }) },
      {
        onSuccess: ({ sale }) => {
          finishSale(sale, print);
        },
        onError: (error) => {
          if (isNetworkError(error) && canSellOffline(payment)) {
            sellOffline(payment, print);
          } else if (error.code === 'INSUFFICIENT_STOCK' && !allowShortStock) {
            submitSale(payload, payment, print, true);
          }
        },
      },
    );
  }

  // The cart's request id goes with the sale, so one that did reach the server is not sold twice.
  async function sellOffline({ discount, cashReceived }, print) {
    setSavingOffline(true);
    try {
      const sale = await offlineBills.sell({
        requestId: cart.requestId,
        lines,
        subtotal,
        discount,
        cashReceived,
      });
      finishSale(sale, print);
    } catch (error) {
      toast.error(`The sale could not be saved on this till: ${error.message}`);
    } finally {
      setSavingOffline(false);
    }
  }

  // Closing a till window puts the cursor back in the search box, ready for the scanner.
  function focusSearch(event) {
    event.preventDefault();
    searchInputRef.current?.focus();
  }

  function openHold() {
    if (cart.lines.length === 0 || completeSale.isPending || savingOffline) {
      return;
    }
    if (heldBills.isFull) {
      toast.error(`${MAX_HELD_BILLS} bills are on hold. Resume or delete one first.`);
      return;
    }
    setHoldOpen(true);
  }

  function holdBill(note) {
    heldBills.hold(createHeldBill(cart, { note, heldBy: user.name }));
    setHoldOpen(false);
    clearCart();
    toast.success(`Bill on hold. Resume it from Held bills (${keysOf('heldBills')}).`);
  }

  function resumeBill(id) {
    const current = cart.lines.length > 0 ? createHeldBill(cart, { heldBy: user.name }) : null;
    cart.load(heldBills.resume(id, current));
    completeSale.reset();
    setHeldBillsOpen(false);
    if (current) {
      toast.success('The bill that was on the till is now on hold.');
    }
  }

  // A finished sale does not open a window: the till is ready for the next customer at once.
  function finishSale(sale, print) {
    cart.clear();
    completeSale.reset();
    setLastSale(sale);
    const change = sale.change > 0 ? ` Change: ${formatMoney(sale.change, currencyLabel)}.` : '';
    toast.success(`Sale ${sale.invoiceNo ?? sale.offlineNo} complete.${change}`, {
      id: 'sale-done',
      duration: 8000,
      action: { label: 'Print receipt', onClick: () => printReceipt(sale) },
    });
    if (print) {
      printReceipt(sale);
    }
    searchInputRef.current?.focus();
  }

  // Ctrl+P: the last sale on this till, or after a reload the user's newest till sale.
  async function viewPreviousBill() {
    try {
      const sale = lastSale ?? (await fetchLastSale(user.id));
      if (!sale) {
        toast.info('There is no previous bill yet.');
        return;
      }
      // Only one receipt may sit in the print area, or both would print.
      setPrinting(null);
      setPreviousBill(sale);
    } catch (error) {
      toast.error(`Could not load the previous bill: ${error.message}`);
    }
  }

  function printReceipt(sale) {
    setPrinting({ sale, key: Date.now() });
  }

  return (
    // Below lg the page scrolls, so every cart line stays visible on a phone.
    <div className="grid min-h-0 grid-cols-1 gap-4 p-4 lg:h-full lg:grid-cols-[minmax(0,1fr)_24rem]">
      <section aria-label="Sale" className="flex min-h-0 flex-col gap-4">
        {catalog.isPending && <Skeleton className="h-11 w-full" />}
        {catalog.isError && (
          <div className="flex flex-wrap items-center gap-2">
            <FormAlert message={`Could not load products: ${catalog.error.message}`} />
            <Button variant="outline" size="sm" onClick={() => catalog.refetch()}>
              <RefreshCw aria-hidden="true" />
              Try again
            </Button>
          </div>
        )}
        {catalog.isSuccess && (
          <ProductSearch
            products={products}
            currencyLabel={currencyLabel}
            inputRef={searchInputRef}
            scaleBarcode={settings?.scaleBarcode}
            onScan={(product, unit) => addToCart(product, cart.addUnit(product, unit))}
            onScaleScan={(product, quantity) =>
              addToCart(product, cart.addQuantity(product, quantity))
            }
            onPick={handlePick}
            onNotFound={handleNotFound}
            placeholder={`Scan a barcode or search by name or SKU (${keysOf('search')})`}
          />
        )}

        <div className="flex min-h-0 flex-1 flex-col rounded-lg border bg-background">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2">
            <h1 className="font-semibold">
              Cart <span className="text-muted-foreground">({lines.length})</span>
            </h1>
            <div className="flex flex-wrap gap-1">
              <Button
                variant="ghost"
                size="sm"
                disabled={lines.length === 0 || completeSale.isPending || savingOffline}
                onClick={openHold}
              >
                <CirclePause aria-hidden="true" />
                Hold ({keysOf('hold')})
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setHeldBillsOpen(true)}>
                <ListRestart aria-hidden="true" />
                Held bills ({keysOf('heldBills')})
                {heldBills.bills.length > 0 && (
                  <Badge variant="secondary">{heldBills.bills.length}</Badge>
                )}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={!catalog.isSuccess}
                onClick={() => setPriceCheckOpen(true)}
              >
                <Tag aria-hidden="true" />
                Price check ({keysOf('priceCheck')})
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={!catalog.isSuccess}
                onClick={() => setProductListOpen(true)}
              >
                <List aria-hidden="true" />
                Product list ({keysOf('productList')})
              </Button>
              {canReturn && (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={!catalog.isSuccess}
                  onClick={() => setReturnOpen(true)}
                >
                  <Undo2 aria-hidden="true" />
                  Return ({keysOf('tillReturn')})
                </Button>
              )}
              <ConfirmDialog
                title="Clear the cart?"
                description="Every item in this sale is removed."
                confirmLabel="Clear cart"
                destructive
                onConfirm={clearBill}
              >
                <Button
                  ref={clearButtonRef}
                  variant="ghost"
                  size="sm"
                  disabled={lines.length === 0}
                >
                  <Trash2 aria-hidden="true" />
                  Clear ({keysOf('clear')})
                </Button>
              </ConfirmDialog>
            </div>
          </div>
          <Cart
            lines={lines}
            currencyLabel={currencyLabel}
            issues={issues}
            onSetCount={setLineCount}
            onCountEntered={() => searchInputRef.current?.focus()}
            onRemove={removeLine}
            onSetDiscount={cart.setDiscount}
            discountRules={discountRules}
          />
        </div>
      </section>

      <section aria-label="Payment" className="rounded-lg border bg-background p-4">
        <CheckoutPanel
          key={cart.requestId}
          subtotal={subtotal}
          cost={cartCost(lines)}
          canCheckout={
            lines.length > 0 &&
            lines.every(
              (line) =>
                line.available && !itemDiscountError({ ...line, ...discountRules, currencyLabel }),
            )
          }
          isCashier={discountRules.isCashier}
          maxCashierDiscountPercent={discountRules.maxPercent}
          currencyLabel={currencyLabel}
          offline={!online}
          pending={completeSale.isPending || savingOffline}
          error={completeSale.error && saleErrorMessage(completeSale.error, currencyLabel)}
          onComplete={handleComplete}
        />
      </section>

      {pickedProduct && (
        <QuantityDialog
          key={pickedProduct.id}
          product={pickedProduct}
          currencyLabel={currencyLabel}
          onClose={() => setPickedProduct(null)}
          onAddUnit={(unit) => addToCart(pickedProduct, cart.addUnit(pickedProduct, unit))}
          onAddQuantity={(quantity) =>
            addToCart(pickedProduct, cart.addQuantity(pickedProduct, quantity))
          }
        />
      )}

      {holdOpen && (
        <HoldBillDialog
          open
          onOpenChange={setHoldOpen}
          onHold={holdBill}
          onCloseAutoFocus={focusSearch}
        />
      )}

      <HeldBillsDialog
        open={heldBillsOpen}
        onOpenChange={setHeldBillsOpen}
        bills={heldBills.bills}
        productsById={productsById}
        cartHasItems={cart.lines.length > 0}
        currencyLabel={currencyLabel}
        timeZone={settings?.timezone}
        onResume={resumeBill}
        onRemove={deleteHeldBill}
        onCloseAutoFocus={focusSearch}
      />

      {returnOpen && (
        <TillReturnDialog
          products={products}
          currencyLabel={currencyLabel}
          scaleBarcode={settings?.scaleBarcode}
          onReceipt={(sale) => {
            setReturnOpen(false);
            setReceiptSale(sale);
          }}
          onClose={() => setReturnOpen(false)}
          onCloseAutoFocus={focusSearch}
        />
      )}

      {receiptSale && (
        <ReturnSaleDialog
          sale={receiptSale}
          onClose={() => setReceiptSale(null)}
          onCloseAutoFocus={focusSearch}
        />
      )}

      <ProductListDialog
        open={productListOpen}
        onOpenChange={setProductListOpen}
        products={products}
        currencyLabel={currencyLabel}
        onPick={(product) => handlePick(product, null)}
      />

      <PriceCheckDialog
        open={priceCheckOpen}
        onOpenChange={setPriceCheckOpen}
        products={products}
        currencyLabel={currencyLabel}
        scaleBarcode={settings?.scaleBarcode}
      />

      <Dialog open={Boolean(previousBill)} onOpenChange={() => setPreviousBill(null)}>
        {previousBill && (
          <DialogContent
            className="max-h-[calc(100svh-2rem)] overflow-y-auto"
            onCloseAutoFocus={focusSearch}
          >
            <DialogHeader>
              <DialogTitle>Previous bill</DialogTitle>
              <DialogDescription>Print it again if the customer needs a copy.</DialogDescription>
            </DialogHeader>
            <Receipt sale={previousBill} settings={settings} className="rounded-md border p-3" />
            <DialogFooter>
              <PrintReceiptButton sale={previousBill} settings={settings} />
              <Button type="button" onClick={() => setPreviousBill(null)}>
                Close
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
      {printing && (
        <PrintOnce key={printing.key}>
          <Receipt sale={printing.sale} settings={settings} />
        </PrintOnce>
      )}
    </div>
  );
}
