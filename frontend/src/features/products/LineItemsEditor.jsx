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
import { MoneyInput } from '@/components/form/MoneyInput';
import { QuantityInput } from '@/components/form/QuantityInput';
import { ProductSearch } from '@/features/pos/ProductSearch';
import { usePosCatalog } from '@/features/pos/use-pos';
import { formatMoney } from '@/lib/format';
import { lineTotal } from '@/lib/pricing';
import { PRICE_UNIT_LABELS } from './product-labels';

const NO_PRODUCTS = [];

/**
 * Product lines for purchase orders and transfers:
 * `[{ productId, productName, unitType, quantity, unitCost }]`.
 * Scanning a unit barcode adds that unit's quantity (a "Box of 8" adds 8 pieces).
 * `withCost` adds a cost column (cost per kg, per L or per piece).
 * `productError(product)` returns why a product cannot be added (shown as a toast), or null.
 */
export function LineItemsEditor({
  lines,
  onChange,
  withCost = false,
  currencyLabel,
  productError,
}) {
  const catalog = usePosCatalog();
  const products = catalog.data ?? NO_PRODUCTS;

  // A scan adds to an existing line; picking a listed product again changes nothing.
  function addProduct(product, quantity) {
    const problem = productError?.(product);
    if (problem) {
      toast.error(problem);
      return;
    }
    const existing = lines.find((line) => line.productId === product.id);
    if (existing) {
      if (quantity) {
        updateLine(product.id, { quantity: (existing.quantity ?? 0) + quantity });
      }
      return;
    }
    onChange([
      ...lines,
      {
        productId: product.id,
        productName: product.name,
        unitType: product.unitType,
        quantity,
        unitCost: null,
      },
    ]);
  }

  function updateLine(productId, changes) {
    onChange(lines.map((line) => (line.productId === productId ? { ...line, ...changes } : line)));
  }

  // Sized by its container, so a wide table scrolls inside instead of widening the page.
  return (
    <div className="grid grid-cols-1 gap-3 contain-inline-size">
      <ProductSearch
        products={products}
        currencyLabel={currencyLabel}
        placeholder="Scan a barcode or search products to add"
        onScan={(product, unit) => addProduct(product, unit.quantity)}
        onPick={(product) => addProduct(product, null)}
        onNotFound={(code) => toast.error(`No active product found for "${code}".`)}
      />
      <div className="rounded-md border">
        <Table className={withCost ? 'min-w-2xl' : 'min-w-md'}>
          <TableHeader>
            <TableRow>
              <TableHead>Product</TableHead>
              <TableHead className="w-48">Quantity</TableHead>
              {withCost && <TableHead className="w-44">Cost</TableHead>}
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
                  colSpan={withCost ? 5 : 3}
                  className="h-16 text-center text-muted-foreground"
                >
                  No products yet. Scan or search above.
                </TableCell>
              </TableRow>
            )}
            {lines.map((line) => (
              // Top-aligned, so the cost hint under its input does not push the other cells down.
              <TableRow key={line.productId} className="[&>td]:align-top">
                <TableCell className="pt-4 font-medium whitespace-normal">
                  {line.productName}
                </TableCell>
                <TableCell>
                  <QuantityInput
                    aria-label={`Quantity of ${line.productName}`}
                    unitType={line.unitType}
                    value={line.quantity}
                    onChange={(quantity) => updateLine(line.productId, { quantity })}
                  />
                </TableCell>
                {withCost && (
                  <TableCell>
                    <MoneyInput
                      aria-label={`Cost of ${line.productName} ${PRICE_UNIT_LABELS[line.unitType]}`}
                      currencyLabel={currencyLabel}
                      value={line.unitCost}
                      onChange={(unitCost) => updateLine(line.productId, { unitCost })}
                    />
                    <span className="text-xs text-muted-foreground">
                      {PRICE_UNIT_LABELS[line.unitType]}
                    </span>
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
                    aria-label={`Remove ${line.productName}`}
                    onClick={() =>
                      onChange(lines.filter((item) => item.productId !== line.productId))
                    }
                  >
                    <Trash2 aria-hidden="true" />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
