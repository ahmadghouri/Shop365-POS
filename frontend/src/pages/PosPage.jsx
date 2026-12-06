import { useRef, useState } from 'react';
import { RefreshCw, Tag, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { FormAlert } from '@/components/form/FormAlert';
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
import { Cart } from '@/features/pos/Cart';
import { CheckoutPanel } from '@/features/pos/CheckoutPanel';
import { PriceCheckDialog } from '@/features/pos/PriceCheckDialog';
import { ProductSearch } from '@/features/pos/ProductSearch';
import { QuantityDialog } from '@/features/pos/QuantityDialog';
import { PrintReceiptButton, Receipt } from '@/features/pos/Receipt';
import { saleErrorMessage, saleLineIssues } from '@/features/pos/sale-errors';
import { MAX_CART_LINES, priceCart, toSaleItems, useCart } from '@/features/pos/use-cart';
import { useCompleteSale, usePosCatalog } from '@/features/pos/use-pos';
import { useSettings } from '@/features/settings/use-settings';
import { useShortcuts } from '@/features/shortcuts/shortcuts';

const NO_PRODUCTS = [];

/** Till screen: scan or search, adjust the cart, take cash, print the receipt. */
export function PosPage() {
  const { user } = useAuth();
  const { data: settings } = useSettings();
  const catalog = usePosCatalog();
  const cart = useCart();
  const completeSale = useCompleteSale();
  const [pickedProduct, setPickedProduct] = useState(null);
  const [receipt, setReceipt] = useState(null);
  const [priceCheckOpen, setPriceCheckOpen] = useState(false);
  const searchInputRef = useRef(null);
  const clearButtonRef = useRef(null);

  const currencyLabel = settings?.currencyLabel;
  const products = catalog.data ?? NO_PRODUCTS;
  const productsById = new Map(products.map((product) => [product.id, product]));
  const { lines, subtotal } = priceCart(cart.lines, productsById);
  const issues = saleLineIssues(completeSale.error, productsById);

  // The checkout panel and the till bar handle their own keys; see features/shortcuts.
  useShortcuts({
    search: () => searchInputRef.current?.focus(),
    priceCheck: () => setPriceCheckOpen(true),
    clear: () => clearButtonRef.current?.click(),
    printReceipt: receipt && (() => window.print()),
    newSale: receipt && closeReceipt,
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

  function handlePick(product) {
    if (product.units.length > 0 || product.unitType !== 'piece') {
      setPickedProduct(product);
    } else {
      addToCart(product, cart.addQuantity(product, 1));
    }
  }

  function clearCart() {
    cart.clear();
    completeSale.reset();
    searchInputRef.current?.focus();
  }

  function handleComplete({ print, ...payment }) {
    completeSale.mutate(
      { clientRequestId: cart.requestId, items: toSaleItems(cart.lines), ...payment },
      {
        onSuccess: ({ sale }) => {
          cart.clear();
          setReceipt({ sale, print });
        },
      },
    );
  }

  function closeReceipt() {
    setReceipt(null);
    completeSale.reset();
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
            onNotFound={(code, message = `No product found for "${code}".`) => toast.error(message)}
          />
        )}

        <div className="flex min-h-0 flex-1 flex-col rounded-lg border bg-background">
          <div className="flex items-center justify-between gap-2 border-b px-4 py-2">
            <h1 className="font-semibold">
              Cart <span className="text-muted-foreground">({lines.length})</span>
            </h1>
            <div className="flex gap-1">
              <Button
                variant="ghost"
                size="sm"
                disabled={!catalog.isSuccess}
                onClick={() => setPriceCheckOpen(true)}
              >
                <Tag aria-hidden="true" />
                Price check (F6)
              </Button>
              <ConfirmDialog
                title="Clear the cart?"
                description="Every item in this sale is removed."
                confirmLabel="Clear cart"
                destructive
                onConfirm={clearCart}
              >
                <Button
                  ref={clearButtonRef}
                  variant="ghost"
                  size="sm"
                  disabled={lines.length === 0}
                >
                  <Trash2 aria-hidden="true" />
                  Clear (Esc)
                </Button>
              </ConfirmDialog>
            </div>
          </div>
          <Cart
            lines={lines}
            currencyLabel={currencyLabel}
            issues={issues}
            onSetCount={cart.setCount}
            onRemove={cart.remove}
          />
        </div>
      </section>

      <section aria-label="Payment" className="rounded-lg border bg-background p-4">
        <CheckoutPanel
          key={cart.requestId}
          subtotal={subtotal}
          canCheckout={lines.length > 0 && lines.every((line) => line.available)}
          isCashier={user.role === 'cashier'}
          maxCashierDiscountPercent={settings?.maxCashierDiscountPercent ?? 0}
          currencyLabel={currencyLabel}
          pending={completeSale.isPending}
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

      <PriceCheckDialog
        open={priceCheckOpen}
        onOpenChange={setPriceCheckOpen}
        products={products}
        currencyLabel={currencyLabel}
        scaleBarcode={settings?.scaleBarcode}
      />

      <Dialog open={Boolean(receipt)} onOpenChange={closeReceipt}>
        {receipt && (
          <DialogContent
            className="max-h-[calc(100svh-2rem)] overflow-y-auto"
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              searchInputRef.current?.focus();
            }}
          >
            <DialogHeader>
              <DialogTitle>Sale complete</DialogTitle>
              <DialogDescription>Give the customer their change and receipt.</DialogDescription>
            </DialogHeader>
            <Receipt sale={receipt.sale} settings={settings} className="rounded-md border p-3" />
            <DialogFooter>
              <PrintReceiptButton
                sale={receipt.sale}
                settings={settings}
                autoPrint={receipt.print}
              />
              <Button type="button" onClick={closeReceipt}>
                New sale
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
