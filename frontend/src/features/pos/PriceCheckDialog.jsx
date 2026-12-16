import { useEffect, useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import { FormField } from '@/components/form/FormField';
import { QuantityInput } from '@/components/form/QuantityInput';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { formatMoney, formatQuantity } from '@/lib/format';
import { lineTotal } from '@/lib/pricing';
import { cn } from '@/lib/utils';
import { formatRate } from './pos-format';
import { ProductSearch } from './ProductSearch';
import { keepOpenWhileSearching } from './search-escape';

// Held down to see the cost; let go and it hides again.
export const SHOW_COST_KEY = 'F7';

/** True while `key` is held down (and the window has focus), only while `enabled`. */
function useKeyHeld(key, enabled) {
  const [held, setHeld] = useState(false);

  useEffect(() => {
    if (!enabled) return undefined;
    const press = (event) => {
      if (event.key !== key) return;
      event.preventDefault();
      setHeld(true);
    };
    const release = (event) => {
      if (event.key === key) setHeld(false);
    };
    const reset = () => setHeld(false);
    window.addEventListener('keydown', press);
    window.addEventListener('keyup', release);
    window.addEventListener('blur', reset);
    return () => {
      window.removeEventListener('keydown', press);
      window.removeEventListener('keyup', release);
      window.removeEventListener('blur', reset);
      setHeld(false);
    };
  }, [key, enabled]);

  return held;
}

/**
 * The product's cost, one small line, only while F7 is held down, so a customer at the counter
 * does not see it. Shown only to people whose catalog has the cost (`tillCost`).
 */
function HeldCost({ product, currencyLabel }) {
  const shown = useKeyHeld(SHOW_COST_KEY, true);
  if (!shown) {
    return null;
  }
  return (
    <p aria-label="Cost" className="text-sm text-muted-foreground tabular-nums">
      Cost{' '}
      {product.avgCost > 0
        ? formatRate(product.avgCost, product.unitType, currencyLabel)
        : 'not known yet'}
    </p>
  );
}

/** Prices any typed amount from the rate, such as 1.7 kg at Rs 480/kg. */
function CustomPrice({ product, currencyLabel, initialQuantity = null }) {
  const [quantity, setQuantity] = useState(initialQuantity);

  return (
    <div className="grid gap-2 border-t pt-3">
      <FormField label="Custom quantity">
        <QuantityInput value={quantity} onChange={setQuantity} unitType={product.unitType} />
      </FormField>
      <p className="flex items-center justify-between">
        <span>Price</span>
        <output className="text-2xl font-bold tabular-nums" aria-label="Custom quantity price">
          {quantity > 0
            ? formatMoney(lineTotal(quantity, product.salePrice, product.unitType), currencyLabel)
            : '-'}
        </output>
      </p>
    </div>
  );
}

/** Shows a product's prices for a customer who asks; nothing is added to the cart. */
export function PriceCheckDialog({ open, onOpenChange, products, currencyLabel, scaleBarcode }) {
  const [checked, setChecked] = useState(null);
  const product = checked?.product;

  function handleOpenChange(next) {
    setChecked(null);
    onOpenChange(next);
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className="max-h-[calc(100svh-2rem)] overflow-y-auto"
        onEscapeKeyDown={keepOpenWhileSearching}
      >
        <DialogHeader className="px-6 sm:pl-0">
          <DialogTitle>Price check</DialogTitle>
          <DialogDescription>
            Scan a barcode or type a name. Nothing is added to the sale.
          </DialogDescription>
        </DialogHeader>

        <ProductSearch
          products={products}
          currencyLabel={currencyLabel}
          placeholder="Scan a barcode or search by name or SKU"
          scaleBarcode={scaleBarcode}
          onScan={(match, unit) => setChecked({ product: match, unitId: unit.id })}
          onScaleScan={(match, quantity) => setChecked({ product: match, unitId: null, quantity })}
          onPick={(match, unit) => setChecked({ product: match, unitId: unit?.id ?? null })}
          onNotFound={(code, message = `No product found for “${code}”.`) =>
            setChecked({ notFound: message })
          }
        />

        {checked?.notFound && (
          <p role="status" className="text-center text-destructive">
            {checked.notFound}
          </p>
        )}

        {product && (
          <section aria-label="Price" className="grid gap-3 rounded-lg border p-4">
            <div className="grid gap-1">
              <p className="text-lg font-semibold wrap-break-word">{product.name}</p>
              <p className="text-3xl font-bold tabular-nums">
                {formatRate(product.salePrice, product.unitType, currencyLabel)}
              </p>
              <p className="text-sm text-muted-foreground">
                {formatQuantity(product.shopQuantity, product.unitType)} in shop
              </p>
              {product.hasExpiredStock && (
                <p className="flex items-center gap-2 text-sm text-destructive">
                  <TriangleAlert className="size-4" aria-hidden="true" />
                  Has expired stock in the shop.
                </p>
              )}
            </div>
            {product.units.length > 0 && (
              <ul aria-label="Units" className="grid gap-1 border-t pt-3">
                {product.units.map((unit) => (
                  // The scanned unit is highlighted, so the customer sees the price of that pack.
                  <li
                    key={unit.id}
                    className={cn(
                      'flex justify-between gap-3 rounded-md px-2 py-1',
                      unit.id === checked.unitId && 'bg-accent font-semibold',
                    )}
                  >
                    <span>{unit.label}</span>
                    <span className="tabular-nums">{formatMoney(unit.price, currencyLabel)}</span>
                  </li>
                ))}
              </ul>
            )}
            {/* The catalog has the cost only for people allowed to see it at the till. */}
            {product.avgCost !== undefined && (
              <HeldCost key={product.id} product={product} currencyLabel={currencyLabel} />
            )}
            {/* A scale label pre-fills its weight. */}
            <CustomPrice
              key={`${product.id}:${checked.quantity ?? ''}`}
              product={product}
              currencyLabel={currencyLabel}
              initialQuantity={checked.quantity}
            />
          </section>
        )}
      </DialogContent>
    </Dialog>
  );
}
