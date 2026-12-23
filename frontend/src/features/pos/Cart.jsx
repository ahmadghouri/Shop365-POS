import { useState } from 'react';
import { CircleAlert, Minus, Plus, ScanBarcode, Tag, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { formatMoney, formatQuantity } from '@/lib/format';
import { cn } from '@/lib/utils';
import { ItemDiscountDialog } from './ItemDiscountDialog';
import { formatRate, lineSaving } from './pos-format';
import { hasCount, itemDiscountError } from './use-cart';

const MAX_COUNT = 1_000_000;

function lineDetail(line, currencyLabel) {
  if (!line.available) {
    return 'No longer for sale. Remove it to continue.';
  }
  if (line.unit) {
    const saving = lineSaving(line, 1);
    const offer = saving > 0 ? ` (${formatMoney(saving, currencyLabel)} off)` : '';
    return `${line.unit.label} · ${formatMoney(line.unitPrice, currencyLabel)}${offer}`;
  }
  const rate = formatRate(line.unitPrice, line.unitType, currencyLabel);
  return line.unitType === 'piece'
    ? `${rate} each`
    : `${formatQuantity(line.quantity, line.unitType)} × ${rate}`;
}

/**
 * Typed counts are applied on blur or Enter; invalid input snaps back. `onEnter` runs after Enter,
 * so the till can put the cursor back in the search box for the next scan.
 */
function LineCount({ lineId, name, count, onChange, onEnter }) {
  function commit(input) {
    const next = Number(input.value);
    if (Number.isInteger(next) && next >= 1 && next <= MAX_COUNT) {
      if (next !== count) onChange(next);
    } else {
      input.value = String(count);
    }
  }

  return (
    <div className="flex items-center gap-1">
      <Button
        type="button"
        variant="outline"
        size="icon"
        className="size-8"
        aria-label={`Decrease ${name}`}
        disabled={count <= 1}
        onClick={() => onChange(count - 1)}
      >
        <Minus aria-hidden="true" />
      </Button>
      <Input
        key={count}
        defaultValue={count}
        inputMode="numeric"
        aria-label={`Count of ${name}`}
        data-count-line={lineId}
        className="h-8 w-14 text-center tabular-nums"
        onBlur={(event) => commit(event.currentTarget)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return;
          commit(event.currentTarget);
          onEnter?.();
        }}
      />
      <Button
        type="button"
        variant="outline"
        size="icon"
        className="size-8"
        aria-label={`Increase ${name}`}
        disabled={count >= MAX_COUNT}
        onClick={() => onChange(count + 1)}
      >
        <Plus aria-hidden="true" />
      </Button>
    </div>
  );
}

/**
 * Priced cart lines. `issues` maps a product id to a problem reported by the last checkout.
 * With `onSetDiscount(lineId, paisa)`, each line gets a Discount button; `discountRules`
 * (`{ isCashier, maxPercent }`) is the limit the till checks before the backend does.
 */
export function Cart({
  lines,
  currencyLabel,
  issues,
  onSetCount,
  onCountEntered,
  onRemove,
  onSetDiscount,
  discountRules,
  label = 'Cart',
  emptyMessage = 'Scan a barcode or search for a product to start a sale.',
}) {
  const [discountLineId, setDiscountLineId] = useState(null);
  const discountLine = lines.find((line) => line.id === discountLineId && line.available);

  if (lines.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center text-muted-foreground">
        <ScanBarcode className="size-8" aria-hidden="true" />
        <p>{emptyMessage}</p>
      </div>
    );
  }

  return (
    <>
      <ul aria-label={label} className="divide-y overflow-y-auto">
        {lines.map((line) => {
          const name = line.product?.name ?? line.name;
          const issue = issues.get(line.productId);
          const discountProblem =
            onSetDiscount && line.available
              ? itemDiscountError({ ...line, ...discountRules, currencyLabel })
              : null;
          return (
            <li
              key={line.id}
              aria-label={name}
              className={cn(
                'flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3',
                (issue || !line.available || discountProblem) && 'bg-destructive/10',
              )}
            >
              <div className="min-w-40 flex-1">
                <p className="font-medium wrap-break-word">{name}</p>
                <p className="text-sm text-muted-foreground">{lineDetail(line, currencyLabel)}</p>
                {line.available && line.discount > 0 && (
                  <p className="text-sm text-muted-foreground">
                    Discount {formatMoney(line.discount, currencyLabel)}, was{' '}
                    {formatMoney(line.grossTotal, currencyLabel)}
                  </p>
                )}
                {discountProblem && (
                  <p className="flex items-center gap-1 text-sm text-destructive">
                    <CircleAlert className="size-4" aria-hidden="true" />
                    {discountProblem}
                  </p>
                )}
                {issue && (
                  <p className="flex items-center gap-1 text-sm text-destructive">
                    <CircleAlert className="size-4" aria-hidden="true" />
                    {issue}
                  </p>
                )}
              </div>
              {hasCount(line) && (
                <LineCount
                  lineId={line.id}
                  name={name}
                  count={line.unitId ? line.count : line.quantity}
                  onChange={(count) => onSetCount(line.id, count)}
                  onEnter={onCountEntered}
                />
              )}
              {/* Price and remove stay together on the right when a narrow row wraps. */}
              <div className="ml-auto flex items-center gap-4">
                {onSetDiscount && line.available && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-label={`Discount on ${name}`}
                    onClick={() => setDiscountLineId(line.id)}
                  >
                    <Tag aria-hidden="true" />
                    {line.discount > 0 ? `-${formatMoney(line.discount, currencyLabel)}` : 'Discount'}
                  </Button>
                )}
                {line.available && (
                  <p className="w-28 text-right font-medium tabular-nums">
                    {formatMoney(line.lineTotal, currencyLabel)}
                  </p>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove ${name}`}
                  onClick={() => onRemove(line.id)}
                >
                  <Trash2 aria-hidden="true" />
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
      {discountLine && (
        <ItemDiscountDialog
          line={discountLine}
          name={discountLine.product?.name ?? discountLine.name}
          rules={discountRules}
          currencyLabel={currencyLabel}
          onSave={(discount) => onSetDiscount(discountLine.id, discount)}
          onClose={() => setDiscountLineId(null)}
        />
      )}
    </>
  );
}
