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
import { usePosCatalog } from '@/features/pos/use-pos';
import { formatMoney } from '@/lib/format';
import { cn } from '@/lib/utils';
import { lineTotal } from '@/lib/pricing';
import { lineKey } from './form-rows';
import { PRICE_UNIT_LABELS, lineLabel } from './product-labels';

const NO_PRODUCTS = [];
const NO_UNITS = [];

/**
 * Product lines for purchase orders, transfers and supplier returns:
 * `[{ productId, productName, unitType, quantity, unitCost }]`.
 * Scanning a unit barcode, or picking the product that barcode found, adds that unit's quantity
 * (a "Box of 8" adds 8 pieces).
 * `withPacks` (purchase orders) makes a scanned or chosen unit the line's pack
 * (`unitId`, `unitLabel`), so each pack of a product gets its own line.
 * `withCost` adds a cost column (cost per kg, per L or per piece); `lastCost(line)` renders a
 * "Last cost" column after it; `costNote(line)` renders a hint under the cost input.
 * `productError(product)` returns why a product cannot be added (shown as a toast), or null.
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
}) {
  const catalog = usePosCatalog();
  const products = catalog.data ?? NO_PRODUCTS;
  const unitsOf = (productId) =>
    products.find((product) => product.id === productId)?.units ?? NO_UNITS;

  // A scan adds to an existing line; picking a listed product again changes nothing.
  function addProduct(product, unit) {
    const problem = productError?.(product);
    if (problem) {
      toast.error(problem);
      return;
    }
    const pack = withPacks && unit ? { unitId: unit.id, unitLabel: unit.label } : {};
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
    <div className="grid grid-cols-1 gap-3 contain-inline-size">
      <ProductSearch
        products={products}
        currencyLabel={currencyLabel}
        placeholder="Scan a barcode or search products to add"
        onScan={addProduct}
        onPick={addProduct}
        onNotFound={(code) => toast.error(`No active product found for "${code}".`)}
      />
      <div className="rounded-md border">
        <Table className={cn(withCost ? 'min-w-2xl' : 'min-w-md', lastCost && 'min-w-3xl')}>
          <TableHeader>
            <TableRow>
              <TableHead>Product</TableHead>
              <TableHead className="w-48">Quantity</TableHead>
              {withCost && <TableHead className="w-44">Cost</TableHead>}
              {lastCost && <TableHead className="w-32">Last cost</TableHead>}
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
                  colSpan={(withCost ? 5 : 3) + (lastCost ? 1 : 0)}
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
                    {units.length > 0 && (
                      <FilterSelect
                        label={`Pack of ${name}`}
                        value={line.unitId ?? ''}
                        options={[
                          { value: '', label: 'No pack' },
                          ...units.map((unit) => ({ value: unit.id, label: unit.label })),
                        ]}
                        onChange={(unitId) => choosePack(line, unitId)}
                        className="mt-2 w-full font-normal"
                      />
                    )}
                  </TableCell>
                  <TableCell>
                    <QuantityInput
                      aria-label={`Quantity of ${name}`}
                      unitType={line.unitType}
                      value={line.quantity}
                      onChange={(quantity) => updateLine(key, { quantity })}
                    />
                  </TableCell>
                  {withCost && (
                    <TableCell>
                      <MoneyInput
                        aria-label={`Cost of ${name} ${PRICE_UNIT_LABELS[line.unitType]}`}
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
