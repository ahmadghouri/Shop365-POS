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
import { PrintArea } from '@/components/PrintArea';
import { useSettings } from '@/features/settings/use-settings';
import { formatMoney } from '@/lib/format';
import { BarcodeSticker } from './BarcodeSticker';
import {
  DEFAULT_STICKER_SIZE,
  STICKER_LIMITS,
  normalizeStickerSize,
  readStickerSize,
  saveStickerSize,
  stickerPageCss,
} from './sticker-layout';

const MAX_COPIES = 100;

const unitKey = (product, unit) => `${product.id}:${unit.id}`;

/**
 * Prints barcode stickers (price optional), one per label, for the barcoded units of `product`,
 * or of every product in `products`. Mounted while open.
 */
export function BarcodeLabelsDialog({ product, products = [product], onClose }) {
  const { data: settings } = useSettings();
  const rows = products.flatMap((item) =>
    item.units.filter((unit) => unit.barcode).map((unit) => ({ product: item, unit })),
  );
  const [copies, setCopies] = useState(() =>
    Object.fromEntries(rows.map((row) => [unitKey(row.product, row.unit), 1])),
  );
  // Off by default: prices change often, so a printed price can go stale.
  const [showPrice, setShowPrice] = useState(false);
  // Raw input text, so typing is not clamped mid-way; `stickerSize` is the usable value.
  const [sizeInput, setSizeInput] = useState(readStickerSize);
  const stickerSize = normalizeStickerSize(sizeInput) ?? DEFAULT_STICKER_SIZE;

  const labels = rows.flatMap((row) =>
    Array.from({ length: copies[unitKey(row.product, row.unit)] ?? 0 }, () => row),
  );
  const title =
    products.length === 1
      ? `Print labels for ${products[0].name}`
      : `Print labels for ${products.length} products`;

  function print() {
    setSizeInput(stickerSize);
    saveStickerSize(stickerSize);
    window.print();
  }

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {rows.length
              ? 'Choose how many labels to print for each unit. Each label prints on its own sticker.'
              : `No unit of ${products.length === 1 ? 'this product' : 'these products'} has a barcode yet. Edit the product to add or generate one.`}
          </DialogDescription>
        </DialogHeader>
        <ul className="grid gap-3">
          {rows.map(({ product: item, unit }) => {
            const key = unitKey(item, unit);
            const name = products.length === 1 ? unit.label : `${item.name} ${unit.label}`;
            return (
              <li key={key} className="flex items-center justify-between gap-3">
                <span className="grid">
                  <span className="font-medium">
                    {name} · {formatMoney(unit.price, settings?.currencyLabel)}
                  </span>
                  <span className="text-sm text-muted-foreground tabular-nums">{unit.barcode}</span>
                </span>
                <Input
                  type="number"
                  min={0}
                  max={MAX_COPIES}
                  className="w-20"
                  aria-label={`Copies of ${name}`}
                  value={copies[key]}
                  onChange={(event) => {
                    const count = Math.trunc(Number(event.target.value)) || 0;
                    setCopies((current) => ({
                      ...current,
                      [key]: Math.min(Math.max(count, 0), MAX_COPIES),
                    }));
                  }}
                />
              </li>
            );
          })}
        </ul>
        {rows.length > 0 && (
          <>
            <fieldset className="grid gap-2">
              <legend className="mb-2 text-sm font-medium">Label size (mm)</legend>
              <div className="flex flex-wrap items-center gap-3">
                {[
                  ['width', 'Width'],
                  ['height', 'Height'],
                ].map(([dimension, label]) => (
                  <div key={dimension} className="flex items-center gap-2">
                    <Label htmlFor={`label-${dimension}`}>{label}</Label>
                    <Input
                      id={`label-${dimension}`}
                      type="number"
                      min={STICKER_LIMITS[dimension].min}
                      max={STICKER_LIMITS[dimension].max}
                      className="w-20"
                      value={sizeInput[dimension]}
                      onChange={(event) =>
                        setSizeInput((current) => ({ ...current, [dimension]: event.target.value }))
                      }
                      onBlur={() => setSizeInput(stickerSize)}
                    />
                  </div>
                ))}
              </div>
            </fieldset>
            <div className="flex items-center gap-2">
              <Checkbox
                id="labels-show-price"
                checked={showPrice}
                onCheckedChange={(checked) => setShowPrice(checked === true)}
              />
              <Label htmlFor="labels-show-price">Show price on labels</Label>
            </div>
          </>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Close
          </Button>
          <Button type="button" disabled={labels.length === 0} onClick={print}>
            <Printer aria-hidden="true" />
            Print {labels.length} {labels.length === 1 ? 'label' : 'labels'}
          </Button>
        </DialogFooter>
        {labels.length > 0 && (
          <PrintArea>
            <style>{stickerPageCss(stickerSize)}</style>
            {labels.map(({ product: item, unit }, index) => (
              <BarcodeSticker
                key={index}
                name={item.name}
                unit={unit}
                size={stickerSize}
                showPrice={showPrice}
                currencyLabel={settings?.currencyLabel}
              />
            ))}
          </PrintArea>
        )}
      </DialogContent>
    </Dialog>
  );
}
