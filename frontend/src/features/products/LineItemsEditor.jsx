import { useEffect, useRef } from 'react';
import { Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { FilterSelect } from '@/components/data-table/FilterSelect';
import { MoneyInput } from '@/components/form/MoneyInput';
import { QuantityInput } from '@/components/form/QuantityInput';
import { ProductSearch } from '@/features/pos/ProductSearch';
import { formatRate } from '@/features/pos/pos-format';
import { usePosCatalog } from '@/features/pos/use-pos';
import { formatMoney } from '@/lib/format';
import { cn } from '@/lib/utils';
import { PRICE_UNIT_SIZE, lineTotal } from '@/lib/pricing';
import { lineKey } from './form-rows';
import { PRICE_UNIT_LABELS, lineLabel } from './product-labels';

const NO_PRODUCTS = [];
const NO_UNITS = [];
// What a line without a pack counts in.
const NO_PACK_LABELS = { piece: 'Single piece', weight: 'Loose (by kg)', volume: 'Loose (by L)' };

/** Whether a product's packs give anything to choose: not when its only one is a plain kg, L or piece. */
const hasPackChoice = (units, unitType) =>
  units.length > 1 || (units.length === 1 && units[0].quantity !== PRICE_UNIT_SIZE[unitType]);

/**
 * Product lines for purchase orders, transfers and supplier returns:
 * `[{ productId, productName, unitType, quantity, unitCost }]`.
 * Scanning a unit barcode, or picking the product that barcode found, adds that unit's quantity
 * (a "Box of 8" adds 8 pieces).
 * `withPacks` (purchase orders) makes a scanned or chosen unit the line's pack
 * (`unitId`, `unitLabel`), so each pack of a product gets its own line.
 * `withCost` adds a cost column (cost per kg, per L or per piece); `lastCost(line)` renders a
 * "Last cost" column after it; `costNote(line)` renders a hint under the cost input.
 * `withRetail` (purchase orders) adds a "Retail price" column: the product's sale price per kg,
 * per L or per piece, and the chosen pack's price.
 * `productError(product)` returns why a product cannot be added (shown as a toast), or null.
 * Keyboard: a new line's first empty field takes the focus; Left and Right arrows at the edge
 * of the text move between quantity and cost, and Enter moves on, from the last field back to
 * the search.
 */
export function LineItemsEditor({
  lines,
  onChange,
  withCost = false,
  withPacks = false,
  currencyLabel,
  productError,
  lastCost,
  costNote,
  withRetail = false,
}) {
  const catalog = usePosCatalog();
  const products = catalog.data ?? NO_PRODUCTS;
  const productOf = (productId) => products.find((product) => product.id === productId);
  const unitsOf = (productId) => productOf(productId)?.units ?? NO_UNITS;
  const fields = withCost ? ['quantity', 'cost'] : ['quantity'];
  const rootRef = useRef(null);
  const searchRef = useRef(null);
  // `{ key, field }` to focus once that line is on screen.
  const focusTarget = useRef(null);

  function fieldInput(key, field) {
    const inputs = rootRef.current?.querySelectorAll('[data-field]') ?? [];
    return [...inputs].find((input) => input.dataset.lineKey === key && input.dataset.field === field);
  }

  function focusField(key, field) {
    const input = fieldInput(key, field);
    input?.focus();
    input?.select();
    return Boolean(input);
  }

  // Runs after every render: the new line appears once the parent saves `lines`.
  useEffect(() => {
    const target = focusTarget.current;
    if (target && focusField(target.key, target.field)) {
      focusTarget.current = null;
    }
  });

  function handleFieldKeyDown(event, key, field) {
    const input = event.currentTarget;
    const index = fields.indexOf(field);
    const next = fields[index + 1];
    const previous = fields[index - 1];
    if (event.key === 'ArrowRight' && next && input.selectionEnd === input.value.length) {
      event.preventDefault();
      focusField(key, next);
    } else if (event.key === 'ArrowLeft' && previous && input.selectionStart === 0) {
      event.preventDefault();
      focusField(key, previous);
    } else if (event.key === 'Enter') {
      // Enter moves on instead of sending the form half filled.
      event.preventDefault();
      if (next) {
        focusField(key, next);
      } else {
        searchRef.current?.focus();
      }
    }
  }

  const fieldProps = (key, field) => ({
    'data-line-key': key,
    'data-field': field,
    onKeyDown: (event) => handleFieldKeyDown(event, key, field),
  });

  // A scan adds to an existing line; picking a listed product again changes nothing.
  function addProduct(product, unit) {
    const problem = productError?.(product);
    if (problem) {
      toast.error(problem);
      return;
    }
    // A product whose only unit is a plain piece, kg or L has no pack to keep apart.
    const asPack = withPacks && unit && hasPackChoice(product.units, product.unitType);
    const pack = asPack ? { unitId: unit.id, unitLabel: unit.label } : {};
    const quantity = unit?.quantity ?? null;
    const key = lineKey({ productId: product.id, ...pack });
    const existing = lines.find((line) => lineKey(line) === key);
    if (existing) {
      if (quantity) {
        updateLine(key, { quantity: (existing.quantity ?? 0) + quantity });
      }
      return;
    }
    onChange([
      ...lines,
      {
        productId: product.id,
        productName: product.name,
        unitType: product.unitType,
        ...pack,
        quantity,
        unitCost: null,
      },
    ]);
    // The new line's first empty field; a scanned pack already has its quantity.
    const field = quantity ? (withCost ? 'cost' : null) : 'quantity';
    if (field) {
      focusTarget.current = { key, field };
    }
  }

  function updateLine(key, changes) {
    onChange(lines.map((line) => (lineKey(line) === key ? { ...line, ...changes } : line)));
  }

  function choosePack(line, unitId) {
    const unit = unitsOf(line.productId).find((candidate) => candidate.id === unitId);
    const changes = { unitId: unit?.id ?? null, unitLabel: unit?.label ?? null };
    const taken = lines.find(
      (other) => other !== line && lineKey(other) === lineKey({ ...line, ...changes }),
    );
    if (taken) {
      toast.error(`${lineLabel(taken)} is already on the list.`);
      return;
    }
    updateLine(lineKey(line), changes);
  }

  // Sized by its container, so a wide table scrolls inside instead of widening the page.
  return (
    <div ref={rootRef} className="grid grid-cols-1 gap-3 contain-inline-size">
      <ProductSearch
        inputRef={searchRef}
        products={products}
        currencyLabel={currencyLabel}
        placeholder="Scan a barcode or search products to add"
        onScan={addProduct}
        onPick={addProduct}
        onNotFound={(code) => toast.error(`No active product found for "${code}".`)}
      />
      <div className="rounded-md border">
        <Table
          className={cn(
            withCost ? 'min-w-2xl' : 'min-w-md',
            lastCost && 'min-w-3xl',
            lastCost && withRetail && 'min-w-4xl',
          )}
        >
          <TableHeader>
            <TableRow>
              <TableHead>Product</TableHead>
              <TableHead className="w-48">Quantity</TableHead>
              {withCost && <TableHead className="w-44">Cost</TableHead>}
              {lastCost && <TableHead className="w-32">Last cost</TableHead>}
              {withRetail && <TableHead className="w-32">Retail price</TableHead>}
              {withCost && <TableHead className="text-right">Total</TableHead>}
              <TableHead>
                <span className="sr-only">Remove</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {lines.length === 0 && (
              <TableRow>
                <TableCell
                  colSpan={(withCost ? 5 : 3) + (lastCost ? 1 : 0) + (withRetail ? 1 : 0)}
                  className="h-16 text-center text-muted-foreground"
                >
                  No products yet. Scan or search above.
                </TableCell>
              </TableRow>
            )}
            {lines.map((line) => {
              const key = lineKey(line);
              const name = lineLabel(line);
              const units = withPacks ? unitsOf(line.productId) : NO_UNITS;
              return (
                // Top-aligned, so the cost hint under its input does not push the other cells down.
                <TableRow key={key} className="[&>td]:align-top">
                  <TableCell className="pt-4 font-medium whitespace-normal">
                    {name}
                    {(line.unitId || hasPackChoice(units, line.unitType)) && (
                      <FilterSelect
                        label={`Pack of ${name}`}
                        value={line.unitId ?? ''}
                        options={[
                          { value: '', label: NO_PACK_LABELS[line.unitType] },
                          ...units.map((unit) => ({ value: unit.id, label: unit.label })),
                        ]}
                        onChange={(unitId) => choosePack(line, unitId)}
                        className="mt-1.5 w-auto max-w-full min-w-32 px-2 text-xs font-normal text-muted-foreground data-[size=default]:h-7"
                      />
                    )}
                  </TableCell>
                  <TableCell>
                    <QuantityInput
                      aria-label={`Quantity of ${name}`}
                      {...fieldProps(key, 'quantity')}
                      unitType={line.unitType}
                      value={line.quantity}
                      onChange={(quantity) => updateLine(key, { quantity })}
                    />
                  </TableCell>
                  {withCost && (
                    <TableCell>
                      <MoneyInput
                        aria-label={`Cost of ${name} ${PRICE_UNIT_LABELS[line.unitType]}`}
                        decimals={4}
                        {...fieldProps(key, 'cost')}
                        currencyLabel={currencyLabel}
                        value={line.unitCost}
                        onChange={(unitCost) => updateLine(key, { unitCost })}
                      />
                      <span className="block text-xs text-muted-foreground">
                        {PRICE_UNIT_LABELS[line.unitType]}
                      </span>
                      {costNote?.(line)}
                    </TableCell>
                  )}
                  {lastCost && <TableCell className="pt-4">{lastCost(line)}</TableCell>}
                  {withRetail && (
                    <TableCell className="pt-4 tabular-nums">
                      <RetailPrice
                        product={productOf(line.productId)}
                        unitId={line.unitId}
                        currencyLabel={currencyLabel}
                      />
                    </TableCell>
                  )}
                  {withCost && (
                    <TableCell className="pt-4 text-right tabular-nums">
                      {line.quantity > 0 && line.unitCost !== null
                        ? formatMoney(
                            lineTotal(line.quantity, line.unitCost, line.unitType),
                            currencyLabel,
                          )
                        : '-'}
                    </TableCell>
                  )}
                  <TableCell className="text-right">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Remove ${name}`}
                      onClick={() => onChange(lines.filter((item) => lineKey(item) !== key))}
                    >
                      <Trash2 aria-hidden="true" />
                    </Button>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

/** A product's sale price per price unit, and the chosen pack's price under it. */
function RetailPrice({ product, unitId, currencyLabel }) {
  if (!product) {
    return '-';
  }
  const pack = unitId ? product.units.find((unit) => unit.id === unitId) : null;
  return (
    <>
      {formatRate(product.salePrice, product.unitType, currencyLabel)}
      {pack && (
        <span className="block text-xs text-muted-foreground">
          {pack.label}: {formatMoney(pack.price, currencyLabel)}
        </span>
      )}
    </>
  );
}
