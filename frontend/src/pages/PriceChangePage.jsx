import { useEffect, useMemo, useRef, useState } from 'react';
import { Tag, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { BackLink } from '@/components/BackLink';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { FormAlert } from '@/components/form/FormAlert';
import { MoneyInput } from '@/components/form/MoneyInput';
import { PageHeader } from '@/components/PageHeader';
import { useAuth } from '@/features/auth/auth-context';
import { can } from '@/features/auth/roles';
import { ProductSearch } from '@/features/pos/ProductSearch';
import { usePosCatalog } from '@/features/pos/use-pos';
import { lineKey } from '@/features/products/form-rows';
import { lineErrorMessage } from '@/features/products/line-errors';
import { PRICE_UNIT_LABELS, lineLabel } from '@/features/products/product-labels';
import { useChangePrices, useProductCosts } from '@/features/products/use-products';
import { useSettings } from '@/features/settings/use-settings';
import { formatMoney } from '@/lib/format';
import { PRICE_UNIT_SIZE, lineTotal } from '@/lib/pricing';
import { createRequestId } from '@/lib/request-id';
import { cn } from '@/lib/utils';

/** Same limits as the backend: items in one price change, and the price range in paisa. */
const MAX_ITEMS = 200;
const MIN_PRICE = 1;
const MAX_PRICE = 10_000_000;
const NO_PRODUCTS = [];
const inputId = (key) => `new-price-${key}`;
const pricesText = (count) => `${count} ${count === 1 ? 'price' : 'prices'}`;
// `invalid` marks typed text that is not an amount; an amount can still be out of range.
const hasError = (row) =>
  row.invalid || (row.newPrice !== null && (row.newPrice < MIN_PRICE || row.newPrice > MAX_PRICE));
const isChanged = (row) =>
  !row.gone && row.newPrice !== null && !hasError(row) && row.newPrice !== row.currentPrice;
// "Daal Mash per kg" for the product's own price, "Daal Mash · 500 g" for a unit.
const rowLabel = (row) =>
  row.unitId ? lineLabel(row) : `${row.productName} ${PRICE_UNIT_LABELS[row.unitType]}`;

/**
 * The row with the catalog's current name and price, since a saved list can be days old. A row
 * the server just reported as changed keeps that newer price. `gone` marks a product or unit no
 * longer for sale.
 */
function withCatalog(row, productsById) {
  const product = productsById.get(row.productId);
  const unit = row.unitId ? product?.units.find((item) => item.id === row.unitId) : null;
  if (!product || (row.unitId && !unit)) {
    return { ...row, gone: true };
  }
  return {
    ...row,
    gone: false,
    productName: product.name,
    unitLabel: unit?.label ?? null,
    barcode: row.barcode ?? (unit ? unit.barcode : ownPriceBarcode(product)) ?? null,
    currentPrice: row.conflict ? row.currentPrice : (unit?.price ?? product.salePrice),
  };
}

/**
 * The cost of what one row prices: the average cost per price unit, times the unit's size for a
 * unit. Undefined when the cost is hidden, still loading or not known yet (0).
 */
function rowCost(row, productsById, costs) {
  const avgCost = costs.get(row.productId);
  if (!avgCost) {
    return undefined;
  }
  const units = productsById.get(row.productId)?.units ?? [];
  const unit = row.unitId && units.find((item) => item.id === row.unitId);
  return unit ? lineTotal(unit.quantity, avgCost, row.unitType) : avgCost;
}

/** The update dialog's text, with a warning when some new prices are below cost. */
function confirmText(belowCostCount) {
  const tillText = 'The new prices apply at the till straight away.';
  if (belowCostCount === 0) {
    return tillText;
  }
  const loss =
    belowCostCount === 1 ? '1 price is below cost' : `${belowCostCount} prices are below cost`;
  return `${loss} and will sell at a loss. ${tillText}`;
}

/**
 * The barcode of the product's own price: that of a unit sold at it (1 piece, 1 kg, 1 L without a
 * price of its own), which has no row of its own.
 */
const ownPriceBarcode = (product) =>
  product.units.find((unit) => unit.barcode && !pricedUnit(product, unit))?.barcode ?? null;

const isBelowCost = (row) => isChanged(row) && row.cost !== undefined && row.newPrice < row.cost;

/** The list saved in this browser for `storageKey`. Unreadable data reads as none. */
function readRows(storageKey) {
  try {
    const rows = JSON.parse(localStorage.getItem(storageKey));
    if (!Array.isArray(rows)) {
      return [];
    }
    // Text that is not an amount is not saved, so its field starts empty.
    return rows
      .filter((row) => typeof row?.productId === 'string')
      .map((row) => ({ ...row, invalid: false }));
  } catch {
    return [];
  }
}

/** Rows kept in localStorage until applied or cleared, so a refresh keeps the list. */
function useSavedRows(storageKey) {
  const [rows, setRows] = useState(() => readRows(storageKey));

  useEffect(() => {
    if (rows.length > 0) {
      localStorage.setItem(storageKey, JSON.stringify(rows));
    } else {
      localStorage.removeItem(storageKey);
    }
  }, [storageKey, rows]);

  return [rows, setRows];
}

/** "+Rs 5 (+10%)" or "−Rs 5 (−10%)"; without the percent when the current price is 0. */
function formatChange(from, to, currencyLabel) {
  const sign = to > from ? '+' : '−';
  const difference = Math.abs(to - from);
  const amount = `${sign}${formatMoney(difference, currencyLabel)}`;
  if (from === 0) {
    return amount;
  }
  return `${amount} (${sign}${Number(((difference * 100) / from).toFixed(1))}%)`;
}

const hasOwnPrice = (unit) => Number.isInteger(unit.priceOverride);

/**
 * The unit whose price a scanned unit stands for: none (the product's own price) when it is one
 * price unit (1 piece, 1 kg, 1 L) following the sale price, like a single item's barcode.
 */
const pricedUnit = (product, unit) =>
  unit && (hasOwnPrice(unit) || unit.quantity !== PRICE_UNIT_SIZE[product.unitType]) ? unit : null;

/**
 * What a new sale price changes in the product's other units without their own price, such as
 * "500 g Rs 250 → Rs 275"; a unit given its own new price in `rows` does not follow it.
 */
function autoUnitChanges(product, newPrice, rows, currencyLabel) {
  return product.units.flatMap((unit) => {
    const from = lineTotal(unit.quantity, product.salePrice, product.unitType);
    const to = lineTotal(unit.quantity, newPrice, product.unitType);
    const ownPrice = rows.some((row) => row.unitId === unit.id && isChanged(row));
    return !pricedUnit(product, unit) || hasOwnPrice(unit) || ownPrice || to === from
      ? []
      : [`${unit.label} ${formatMoney(from, currencyLabel)} → ${formatMoney(to, currencyLabel)}`];
  });
}

/**
 * Builds a list of prices to change (by scan or search), then changes them all in one request.
 * A row is a product's own price (`unitId` null) or one unit's price.
 */
export function PriceChangePage() {
  const { user } = useAuth();
  const { data: settings } = useSettings();
  const currencyLabel = settings?.currencyLabel;
  const catalog = usePosCatalog();
  const products = catalog.data ?? NO_PRODUCTS;
  const productsById = useMemo(
    () => new Map(products.map((product) => [product.id, product])),
    [products],
  );
  const changePrices = useChangePrices();
  const [savedRows, setRows] = useSavedRows(`price-change-list:${user.id}`);
  const costs = useProductCosts([...new Set(savedRows.map((row) => row.productId))], {
    enabled: can(user, 'reports'),
  });
  // Shown and sent with the catalog's prices once it has loaded.
  const rows = savedRows.map((row) => {
    const current = catalog.data ? withCatalog(row, productsById) : row;
    return { ...current, cost: rowCost(current, productsById, costs) };
  });
  // The last update tried: a retry of the same prices reuses its id, so a lost reply is not
  // applied twice; changed prices get a new id, so they are not answered with the old update.
  const attemptRef = useRef(null);
  // The row last added or found again: highlighted, with its new price focused.
  const [focused, setFocused] = useState(null);
  const [error, setError] = useState(null);
  const searchRef = useRef(null);
  const changed = rows.filter(isChanged);
  const belowCost = changed.filter(isBelowCost);
  const pending = changePrices.isPending;

  useEffect(() => {
    const input = focused && document.getElementById(inputId(focused.key));
    input?.scrollIntoView({ block: 'center' });
    input?.focus();
  }, [focused]);

  /**
   * Adds a row per entry of `units` (null for the product's own price) that is not listed yet,
   * new rows on top in the given order, and focuses the first one.
   */
  function addRows(product, units, scannedBarcode = null) {
    const listed = new Set(savedRows.map(lineKey));
    const added = [];
    for (const unit of units) {
      const key = lineKey({ productId: product.id, unitId: unit?.id });
      if (listed.has(key)) {
        continue;
      }
      listed.add(key);
      added.push({
        productId: product.id,
        productName: product.name,
        unitType: product.unitType,
        unitId: unit?.id ?? null,
        unitLabel: unit?.label ?? null,
        barcode: scannedBarcode ?? (unit ? unit.barcode : ownPriceBarcode(product)) ?? null,
        currentPrice: unit ? unit.price : product.salePrice,
        newPrice: null,
        invalid: false,
        conflict: false,
      });
    }
    if (savedRows.length + added.length > MAX_ITEMS) {
      toast.error(`The list holds up to ${MAX_ITEMS} items. Update these prices first.`);
      return;
    }
    if (added.length > 0) {
      setRows([...added, ...savedRows]);
    }
    setFocused({ key: lineKey({ productId: product.id, unitId: units[0]?.id }) });
  }

  /** A scanned barcode (or a pick found by one) adds just that item. */
  const addScanned = (product, scanned) =>
    addRows(product, [pricedUnit(product, scanned)], scanned?.barcode ?? null);

  /** A product picked by name adds its own price and every unit with a price of its own row. */
  function addPicked(product, unit) {
    if (unit) {
      addScanned(product, unit);
      return;
    }
    const units = product.units.map((item) => pricedUnit(product, item)).filter(Boolean);
    addRows(product, [null, ...units]);
  }

  const updateRow = (key, changes) =>
    setRows((current) =>
      current.map((row) => (lineKey(row) === key ? { ...row, ...changes } : row)),
    );

  function clearList() {
    setRows([]);
    setError(null);
  }

  async function handleUpdate() {
    setError(null);
    try {
      const items = changed.map(({ productId, unitId, newPrice, currentPrice }) => ({
        productId,
        unitId,
        price: newPrice,
        expectedPrice: currentPrice,
      }));
      const body = JSON.stringify(items);
      if (attemptRef.current?.body !== body) {
        attemptRef.current = { body, id: createRequestId() };
      }
      const { priceChange } = await changePrices.mutateAsync({
        clientRequestId: attemptRef.current.id,
        items,
      });
      toast.success(`Updated ${pricesText(priceChange.items.length)} (${priceChange.number}).`);
      setRows([]);
      attemptRef.current = null;
    } catch (problem) {
      if (problem.code !== 'PRICES_CHANGED') {
        setError(lineErrorMessage(problem, changed));
        return;
      }
      // Nothing was saved: the rows take the prices now on the server and keep the typed ones.
      const prices = new Map(problem.details.map((item) => [lineKey(item), item.currentPrice]));
      setRows((current) =>
        current.map((row) => {
          const key = lineKey(row);
          return prices.has(key)
            ? { ...row, currentPrice: prices.get(key), conflict: true }
            : { ...row, conflict: false };
        }),
      );
      setError(problem.message);
    }
  }

  return (
    <div className="grid gap-6">
      <BackLink to="/products">Products</BackLink>
      <PageHeader
        title="Price change"
        description="Scan an item, or search a product to list its price and all its units. Type the new prices, then update them all at once."
      />
      <FormAlert message={error} />

      {/* Sized by its container, so a wide table scrolls inside instead of widening the page. */}
      <div className="grid grid-cols-1 gap-3 contain-inline-size">
        <ProductSearch
          products={products}
          currencyLabel={currencyLabel}
          inputRef={searchRef}
          placeholder="Scan a barcode or search products to add"
          onScan={addScanned}
          onPick={addPicked}
          onNotFound={(code) => toast.error(`No active product found for "${code}".`)}
        />
        <div className="rounded-md border">
          <Table className="min-w-3xl">
            <TableHeader>
              <TableRow>
                <TableHead>Item</TableHead>
                <TableHead>Barcode</TableHead>
                <TableHead className="text-right">Current price</TableHead>
                <TableHead className="w-44">New price</TableHead>
                <TableHead className="text-right">Change</TableHead>
                <TableHead>
                  <span className="sr-only">Remove</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 && (
                <TableRow>
                  <TableCell
                    colSpan={6}
                    className="h-16 text-center whitespace-normal text-muted-foreground"
                  >
                    Scan a barcode or search a product to add it with all its units.
                  </TableCell>
                </TableRow>
              )}
              {rows.map((row) => {
                const key = lineKey(row);
                const label = rowLabel(row);
                const product = !row.unitId && isChanged(row) && productsById.get(row.productId);
                const follows = product
                  ? autoUnitChanges(product, row.newPrice, rows, currencyLabel)
                  : [];
                return (
                  // Top-aligned, so a message under a price does not push the other cells down.
                  <TableRow
                    key={key}
                    data-state={key === focused?.key ? 'selected' : undefined}
                    className={cn('[&>td]:align-top', row.conflict && 'bg-destructive/10')}
                  >
                    <TableCell className="pt-4 whitespace-normal">
                      <span className="font-medium">{row.productName}</span>
                      <span className="block text-xs text-muted-foreground">
                        {row.unitLabel ?? PRICE_UNIT_LABELS[row.unitType]}
                      </span>
                      {follows.length > 0 && (
                        <span className="block text-xs text-muted-foreground">
                          Also changes: {follows.join(', ')}
                        </span>
                      )}
                      {row.gone && (
                        <span className="block text-xs text-destructive">
                          No longer for sale. Remove it from the list.
                        </span>
                      )}
                      {row.conflict && (
                        <span className="block text-xs text-destructive">
                          Price changed by someone else. Check and update again.
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="pt-4 tabular-nums">{row.barcode}</TableCell>
                    <TableCell className="pt-4 text-right tabular-nums">
                      {formatMoney(row.currentPrice, currencyLabel)}
                    </TableCell>
                    <TableCell>
                      {/* Enter goes back to the search, so the next item can be scanned. */}
                      <MoneyInput
                        id={inputId(key)}
                        aria-label={`New price of ${label}`}
                        aria-invalid={hasError(row) || undefined}
                        aria-describedby={hasError(row) ? `${inputId(key)}-error` : undefined}
                        currencyLabel={currencyLabel}
                        showInvalid={false}
                        value={row.newPrice}
                        onChange={(newPrice, text) =>
                          updateRow(key, {
                            newPrice,
                            invalid: newPrice === null && text.trim() !== '',
                          })
                        }
                        onKeyDown={(event) => event.key === 'Enter' && searchRef.current?.focus()}
                      />
                      {hasError(row) && (
                        <p id={`${inputId(key)}-error`} className="mt-1 text-xs text-destructive">
                          Enter a price from {formatMoney(MIN_PRICE, currencyLabel)} to{' '}
                          {formatMoney(MAX_PRICE, currencyLabel)}.
                        </p>
                      )}
                    </TableCell>
                    <TableCell className="pt-4 text-right tabular-nums">
                      {isChanged(row) &&
                        formatChange(row.currentPrice, row.newPrice, currencyLabel)}
                      {isBelowCost(row) && (
                        <span className="block text-xs whitespace-normal text-destructive">
                          Below cost {formatMoney(row.cost, currencyLabel)}, a loss of{' '}
                          {formatMoney(row.cost - row.newPrice, currencyLabel)}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`Remove ${label}`}
                        onClick={() =>
                          setRows((current) => current.filter((item) => lineKey(item) !== key))
                        }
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

      <div className="flex flex-wrap justify-end gap-2">
        <ConfirmDialog
          title="Clear the list?"
          description="All items and typed prices are removed. No price is changed."
          confirmLabel="Clear list"
          destructive
          onConfirm={clearList}
        >
          <Button variant="outline" disabled={rows.length === 0 || pending}>
            Clear list
          </Button>
        </ConfirmDialog>
        <ConfirmDialog
          title={`Update ${pricesText(changed.length)}?`}
          description={confirmText(belowCost.length)}
          confirmLabel="Update prices"
          onConfirm={handleUpdate}
        >
          <Button disabled={changed.length === 0 || rows.some(hasError) || pending}>
            {pending ? <Spinner label="Updating prices" /> : <Tag aria-hidden="true" />}
            Update {pricesText(changed.length)}
          </Button>
        </ConfirmDialog>
      </div>
    </div>
  );
}
