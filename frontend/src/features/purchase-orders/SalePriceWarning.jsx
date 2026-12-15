import { TriangleAlert } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { formatRate } from '@/features/pos/pos-format';
import { usePosCatalog } from '@/features/pos/use-pos';
import { lineLabel } from '@/features/products/product-labels';

/**
 * Lines whose cost per price unit (`unitCosts`, with tax, discount and kaat) is above their
 * product's sale price, as `{ line, cost, salePrice }`. Products not in the catalog are skipped.
 */
function linesAboveSalePrice(lines, unitCosts, products = []) {
  const byId = new Map(products.map((product) => [product.id, product]));
  return lines.flatMap((line, index) => {
    const cost = unitCosts[index];
    const salePrice = byId.get(line.productId)?.salePrice;
    return Number.isInteger(cost) && Number.isInteger(salePrice) && cost > salePrice
      ? [{ line, cost, salePrice }]
      : [];
  });
}

/** Warns, without blocking, when buying a line costs more than the product sells for. */
export function SalePriceWarning({ lines, unitCosts, currencyLabel }) {
  const catalog = usePosCatalog();
  const above = linesAboveSalePrice(lines, unitCosts, catalog.data);
  if (above.length === 0) {
    return null;
  }

  const rate = (paisa, line) => formatRate(paisa, line.unitType, currencyLabel);
  return (
    <Alert variant="destructive" aria-label="Cost above sale price">
      <TriangleAlert aria-hidden="true" />
      <AlertTitle>Cost above sale price</AlertTitle>
      <AlertDescription>
        <ul className="grid gap-1">
          {above.map(({ line, cost, salePrice }) => (
            <li key={`${line.productId}:${line.unitId ?? ''}`}>
              {lineLabel(line)}: cost {rate(cost, line)} is above the sale price{' '}
              {rate(salePrice, line)}, a loss of {rate(cost - salePrice, line)}.
            </li>
          ))}
        </ul>
        <p>Raise the sale price on the Price change page, or check the cost.</p>
      </AlertDescription>
    </Alert>
  );
}
