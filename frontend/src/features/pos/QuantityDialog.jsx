import { useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import { FormField } from '@/components/form/FormField';
import { QuantityInput } from '@/components/form/QuantityInput';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { formatMoney, formatQuantity } from '@/lib/format';
import { lineTotal } from '@/lib/pricing';
import { formatRate } from './pos-format';

const MAX_QUANTITY = 1_000_000;
// Alt+Q from anywhere in the window goes to Custom quantity.
const QUANTITY_KEY = 'q';

/** How many of a unit the shop stock makes up, e.g. 15 kg of atta is enough for three 5 kg bags. */
function UnitsInShop({ product, unit }) {
  const count = Math.max(0, Math.floor(product.shopQuantity / unit.quantity));
  return count > 0 ? (
    <span className="text-xs text-muted-foreground tabular-nums">Enough for {count}</span>
  ) : (
    <span className="text-xs text-destructive">Not enough in shop</span>
  );
}

/**
 * Picks how much of a product to add: one of its units (each with its own price), or a typed
 * quantity priced from the rate (1.5 kg at Rs 500/kg = Rs 750). Mount it only while open.
 * Keys: Left and Right move between the units (Enter adds one), Down or Alt+Q goes to Custom
 * quantity, and Up goes back to the units.
 */
export function QuantityDialog({
  product,
  currencyLabel,
  onClose,
  onAddUnit,
  onAddQuantity,
  addLabel = 'Add to cart',
}) {
  const [quantity, setQuantity] = useState(null);
  const tooLarge = quantity > MAX_QUANTITY;
  const valid = quantity > 0 && !tooLarge;
  const unitRefs = useRef([]);
  const quantityRef = useRef(null);
  const hasUnits = product.units.length > 0;

  function handleUnitKeyDown(event, index) {
    const count = product.units.length;
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault();
      const step = event.key === 'ArrowRight' ? 1 : -1;
      unitRefs.current[(index + step + count) % count]?.focus();
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      quantityRef.current?.focus();
    }
  }

  function handleWindowKeyDown(event) {
    if (event.altKey && event.key.toLowerCase() === QUANTITY_KEY) {
      event.preventDefault();
      quantityRef.current?.focus();
    }
  }

  function handleSubmit(event) {
    event.preventDefault();
    if (valid) {
      onAddQuantity(quantity);
    }
  }

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent onKeyDown={handleWindowKeyDown}>
        <DialogHeader className="px-6 sm:pl-0">
          <DialogTitle>{product.name}</DialogTitle>
          <DialogDescription>
            {formatRate(product.salePrice, product.unitType, currencyLabel)} ·{' '}
            {formatQuantity(product.shopQuantity, product.unitType)} in shop
          </DialogDescription>
        </DialogHeader>

        {hasUnits && (
          <div role="group" aria-label="Units" className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {product.units.map((unit, index) => (
              <Button
                key={unit.id}
                ref={(element) => {
                  unitRefs.current[index] = element;
                }}
                type="button"
                variant="outline"
                className="h-auto flex-col gap-0.5 py-3"
                onClick={() => onAddUnit(unit)}
                onKeyDown={(event) => handleUnitKeyDown(event, index)}
              >
                <span>{unit.label}</span>
                <span className="text-muted-foreground tabular-nums">
                  {formatMoney(unit.price, currencyLabel)}
                </span>
                <UnitsInShop product={product} unit={unit} />
              </Button>
            ))}
          </div>
        )}

        <form className="grid gap-3" onSubmit={handleSubmit} noValidate>
          <FormField
            label="Custom quantity"
            error={tooLarge ? `At most ${formatQuantity(MAX_QUANTITY, product.unitType)}` : null}
          >
            <QuantityInput
              ref={quantityRef}
              value={quantity}
              onChange={setQuantity}
              unitType={product.unitType}
              autoFocus={!hasUnits}
              onKeyDown={(event) => {
                if (event.key === 'ArrowUp' && hasUnits) {
                  event.preventDefault();
                  unitRefs.current[0]?.focus();
                }
              }}
            />
          </FormField>
          <p className="flex items-center justify-between text-sm">
            <span>Price</span>
            <output className="text-lg font-semibold tabular-nums" aria-label="Custom quantity price">
              {valid ? formatMoney(lineTotal(quantity, product.salePrice, product.unitType), currencyLabel) : '-'}
            </output>
          </p>
          {hasUnits && (
            <p className="text-xs text-muted-foreground">
              ← → choose a pack, Enter adds it. ↓ or Alt+Q for a custom quantity, ↑ back to the packs.
            </p>
          )}
          <Button type="submit" disabled={!valid}>
            <Plus aria-hidden="true" />
            {addLabel}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
