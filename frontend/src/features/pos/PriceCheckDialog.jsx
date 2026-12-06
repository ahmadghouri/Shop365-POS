import { useState } from 'react';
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

// Radix closes on Esc before the search sees it; a non-empty search clears itself instead.
function keepOpenWhileSearching(event) {
  if (event.target.matches('[cmdk-input]') && event.target.value) {
    event.preventDefault();
  }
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
          onPick={(match) => setChecked({ product: match, unitId: null })}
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
