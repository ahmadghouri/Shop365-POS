import { useState } from 'react';
import { Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Barcode } from '@/components/Barcode';
import { PrintArea } from '@/components/PrintArea';
import { useSettings } from '@/features/settings/use-settings';
import { formatMoney } from '@/lib/format';

const MAX_COPIES = 100;

/** Prints barcode labels (price optional) for the barcoded units of `product`. Mounted while open. */
export function BarcodeLabelsDialog({ product, onClose }) {
  const { data: settings } = useSettings();
  const units = product.units.filter((unit) => unit.barcode);
  const [copies, setCopies] = useState(() => Object.fromEntries(units.map((unit) => [unit.id, 1])));
  // Off by default: prices change often, so a printed price can go stale.
  const [showPrice, setShowPrice] = useState(false);
  const labels = units.flatMap((unit) => Array.from({ length: copies[unit.id] }, () => unit));

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Print labels for {product.name}</DialogTitle>
          <DialogDescription>
            {units.length
              ? 'Choose how many labels to print for each unit.'
              : 'No unit of this product has a barcode yet. Edit the product to add or generate one.'}
          </DialogDescription>
        </DialogHeader>
        <ul className="grid gap-3">
          {units.map((unit) => (
            <li key={unit.id} className="flex items-center justify-between gap-3">
              <span className="grid">
                <span className="font-medium">
                  {unit.label} · {formatMoney(unit.price, settings?.currencyLabel)}
                </span>
                <span className="text-sm text-muted-foreground tabular-nums">{unit.barcode}</span>
              </span>
              <Input
                type="number"
                min={0}
                max={MAX_COPIES}
                className="w-20"
                aria-label={`Copies of ${unit.label}`}
                value={copies[unit.id]}
                onChange={(event) => {
                  const count = Math.trunc(Number(event.target.value)) || 0;
                  setCopies((current) => ({
                    ...current,
                    [unit.id]: Math.min(Math.max(count, 0), MAX_COPIES),
                  }));
                }}
              />
            </li>
          ))}
        </ul>
        {units.length > 0 && (
          <div className="flex items-center gap-2">
            <Checkbox
              id="labels-show-price"
              checked={showPrice}
              onCheckedChange={(checked) => setShowPrice(checked === true)}
            />
            <Label htmlFor="labels-show-price">Show price on labels</Label>
          </div>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Close
          </Button>
          <Button type="button" disabled={labels.length === 0} onClick={() => window.print()}>
            <Printer aria-hidden="true" />
            Print {labels.length} {labels.length === 1 ? 'label' : 'labels'}
          </Button>
        </DialogFooter>
        <PrintArea className="flex flex-wrap gap-2 text-black">
          {labels.map((unit, index) => (
            <div
              key={index}
              className="grid w-[50mm] justify-items-center gap-0.5 border p-1 text-center"
            >
              <span className="w-full truncate text-xs font-semibold">
                {product.name} {unit.label}
              </span>
              {showPrice && (
                <span className="text-sm font-bold">
                  {formatMoney(unit.price, settings?.currencyLabel)}
                </span>
              )}
              <Barcode code={unit.barcode} />
            </div>
          ))}
        </PrintArea>
      </DialogContent>
    </Dialog>
  );
}
