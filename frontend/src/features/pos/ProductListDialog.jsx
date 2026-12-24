import { useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { formatQuantity } from '@/lib/format';
import { unitBarcodes } from '@/lib/unit-barcodes';
import { formatRate } from './pos-format';
import { keepOpenWhileSearching } from './search-escape';

// Thousands of rows would make the window slow; typing narrows the list instead.
const MAX_ROWS = 200;

const byName = (a, b) => a.name.localeCompare(b.name);

/** Products whose name, SKU or a barcode contains `term`, by name. */
function filterProducts(products, term) {
  const needle = term.trim().toLowerCase();
  const matches = needle
    ? products.filter(
        (product) =>
          product.name.toLowerCase().includes(needle) ||
          product.sku?.toLowerCase().includes(needle) ||
          product.units.some((unit) =>
            unitBarcodes(unit).some((code) => code.toLowerCase().includes(needle)),
          ),
      )
    : products;
  return [...matches].sort(byName);
}

/**
 * F8 on the till: the whole catalog with price and shop stock. Picking a product adds it to the
 * sale through `onPick(product)`, like a search result.
 */
export function ProductListDialog({ open, onOpenChange, products, currencyLabel, onPick }) {
  const [term, setTerm] = useState('');
  const matches = filterProducts(products, term);
  const rows = matches.slice(0, MAX_ROWS);

  function handleOpenChange(next) {
    setTerm('');
    onOpenChange(next);
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className="flex max-h-[calc(100svh-2rem)] flex-col sm:max-w-3xl"
        onEscapeKeyDown={keepOpenWhileSearching}
      >
        <DialogHeader>
          <DialogTitle>Product list</DialogTitle>
          <DialogDescription>
            Type to narrow the list. Press Enter or click a product to add it to the sale.
          </DialogDescription>
        </DialogHeader>
        <Command
          label="Filter products"
          shouldFilter={false}
          vimBindings={false}
          className="min-h-0 flex-1 border"
        >
          <CommandInput
            value={term}
            onValueChange={setTerm}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && term) {
                event.preventDefault();
                setTerm('');
              }
            }}
            placeholder="Name, SKU or barcode"
            className="h-11 text-base"
            autoFocus
          />
          <CommandList aria-label="Product list" className="max-h-none flex-1 border-t">
            <CommandEmpty>No product matches “{term.trim()}”.</CommandEmpty>
            {rows.map((product) => (
              <CommandItem
                key={product.id}
                value={product.id}
                className="flex-wrap"
                onSelect={() => {
                  handleOpenChange(false);
                  onPick(product);
                }}
              >
                <span className="min-w-0 flex-1 wrap-break-word max-sm:basis-full">
                  {product.name}
                  {product.hasExpiredStock && (
                    <TriangleAlert
                      className="ml-2 inline size-4 text-destructive"
                      aria-label="Has expired stock"
                    />
                  )}
                </span>
                <span className="text-muted-foreground tabular-nums">
                  {formatQuantity(product.shopQuantity, product.unitType)} in shop
                </span>
                <span className="ml-auto w-28 text-right font-medium tabular-nums">
                  {formatRate(product.salePrice, product.unitType, currencyLabel)}
                </span>
              </CommandItem>
            ))}
          </CommandList>
        </Command>
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {matches.length > rows.length
            ? `Showing ${rows.length} of ${matches.length} products. Type to narrow the list.`
            : `${matches.length} ${matches.length === 1 ? 'product' : 'products'}`}
        </p>
      </DialogContent>
    </Dialog>
  );
}
