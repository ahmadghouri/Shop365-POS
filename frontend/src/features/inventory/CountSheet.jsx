import { useState } from 'react';
import { CircleCheck, Save, X } from 'lucide-react';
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
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { FormAlert } from '@/components/form/FormAlert';
import { QuantityInput } from '@/components/form/QuantityInput';
import { useAuth } from '@/features/auth/auth-context';
import { can } from '@/features/auth/roles';
import { ProductSearch } from '@/features/pos/ProductSearch';
import { usePosCatalog } from '@/features/pos/use-pos';
import { formatQuantity } from '@/lib/format';
import { useCancelStockCount, useCompleteStockCount, useSaveCountLines } from './use-inventory';

const MAX_LINES_PER_SAVE = 500;
const NO_PRODUCTS = [];
const inputId = (productId) => `count-${productId}`;

const signed = (quantity, unitType) =>
  `${quantity > 0 ? '+' : ''}${formatQuantity(quantity, unitType)}`;

/**
 * The counting table of an open count. Scanning a unit barcode adds that unit's quantity to
 * the product's line; typing sets it. Unsaved lines are kept here until Save or Complete.
 */
export function CountSheet({ count }) {
  const { user } = useAuth();
  const canCount = can(user, 'stock');
  const catalog = usePosCatalog();
  const saveLines = useSaveCountLines(count.id);
  const completeCount = useCompleteStockCount();
  const cancelCount = useCancelStockCount();
  // Product id -> counted quantity (null clears) for lines changed since the last save.
  const [drafts, setDrafts] = useState({});
  const [lastScan, setLastScan] = useState(null);
  const [confirming, setConfirming] = useState(null);
  const [error, setError] = useState(null);
  const pending = saveLines.isPending || completeCount.isPending || cancelCount.isPending;

  const lineIds = new Set(count.items.map((item) => item.productId));
  const products = (catalog.data ?? NO_PRODUCTS).filter((product) => lineIds.has(product.id));
  const changed = Object.keys(drafts).length;
  const countedOf = (item) =>
    Object.hasOwn(drafts, item.productId) ? drafts[item.productId] : item.countedQuantity;

  function setCounted(productId, quantity) {
    setDrafts((current) => ({ ...current, [productId]: quantity }));
  }

  function handleScan(product, unit) {
    const item = count.items.find((line) => line.productId === product.id);
    const total = (countedOf(item) ?? 0) + unit.quantity;
    setCounted(product.id, total);
    setLastScan(
      `${product.name}: +${formatQuantity(unit.quantity, product.unitType)} = ${formatQuantity(total, product.unitType)}`,
    );
  }

  async function saveDrafts() {
    const items = Object.entries(drafts).map(([productId, countedQuantity]) => ({
      productId,
      countedQuantity,
    }));
    for (let start = 0; start < items.length; start += MAX_LINES_PER_SAVE) {
      await saveLines.mutateAsync(items.slice(start, start + MAX_LINES_PER_SAVE));
    }
    setDrafts({});
  }

  async function run(action) {
    setError(null);
    try {
      await action();
    } catch (problem) {
      setError(problem.message);
    }
  }

  const handleSave = () => run(async () => {
    await saveDrafts();
    toast.success('Count saved.');
  });

  const handleComplete = () => run(async () => {
    await saveDrafts();
    await completeCount.mutateAsync(count.id);
    toast.success(`Count ${count.countNumber} is complete. Stock now matches the counted lines.`);
  });

  const handleCancel = () => run(async () => {
    await cancelCount.mutateAsync(count.id);
    toast.success(`Count ${count.countNumber} is cancelled.`);
  });

  return (
    <div className="grid gap-4">
      <FormAlert message={error} />
      {canCount && (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" disabled={pending || changed === 0} onClick={handleSave}>
            <Save aria-hidden="true" />
            Save{changed > 0 ? ` (${changed})` : ''}
          </Button>
          <Button disabled={pending} onClick={() => setConfirming('complete')}>
            <CircleCheck aria-hidden="true" />
            Complete count
          </Button>
          <Button variant="ghost" disabled={pending} onClick={() => setConfirming('cancel')}>
            <X aria-hidden="true" />
            Cancel count
          </Button>
        </div>
      )}

      {canCount && (
        <div className="grid gap-1">
          <ProductSearch
            products={products}
            placeholder="Scan or search a product to count"
            onScan={handleScan}
            onPick={(product) => document.getElementById(inputId(product.id))?.focus()}
            onNotFound={(code) => toast.error(`"${code}" is not part of this count.`)}
          />
          <p className="min-h-5 text-sm text-muted-foreground" aria-live="polite">
            {lastScan}
          </p>
        </div>
      )}

      <div className="grid grid-cols-1 rounded-md border">
        <Table className="min-w-xl">
          <TableHeader>
            <TableRow>
              <TableHead>Product</TableHead>
              <TableHead className="text-right">In stock</TableHead>
              <TableHead className="w-48">Counted</TableHead>
              <TableHead className="text-right">Difference</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {count.items.length === 0 && (
              <TableRow>
                <TableCell colSpan={4} className="h-24 text-center whitespace-normal text-muted-foreground">
                  No active products in this location and category.
                </TableCell>
              </TableRow>
            )}
            {count.items.map((item) => {
              const counted = countedOf(item);
              return (
                <TableRow key={item.productId}>
                  <TableCell className="font-medium whitespace-normal">
                    {item.productName}
                    {Object.hasOwn(drafts, item.productId) && (
                      <span className="ml-2 text-xs text-muted-foreground">(not saved)</span>
                    )}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatQuantity(item.systemQuantity, item.unitType)}
                  </TableCell>
                  <TableCell>
                    <QuantityInput
                      id={inputId(item.productId)}
                      aria-label={`Counted ${item.productName}`}
                      unitType={item.unitType}
                      value={counted}
                      disabled={!canCount}
                      onChange={(quantity) => setCounted(item.productId, quantity)}
                    />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {counted === null ? '-' : signed(counted - item.systemQuantity, item.unitType)}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      <ConfirmDialog
        open={confirming === 'complete'}
        onOpenChange={(open) => !open && setConfirming(null)}
        title="Complete this count?"
        description="Each counted line that differs from the stock now is corrected to the counted quantity. Lines left empty do not change."
        confirmLabel="Complete count"
        onConfirm={handleComplete}
      />
      <ConfirmDialog
        open={confirming === 'cancel'}
        onOpenChange={(open) => !open && setConfirming(null)}
        title="Cancel this count?"
        description="The counted quantities are kept for reference, and stock does not change."
        confirmLabel="Cancel count"
        cancelLabel="Keep counting"
        destructive
        onConfirm={handleCancel}
      />
    </div>
  );
}
