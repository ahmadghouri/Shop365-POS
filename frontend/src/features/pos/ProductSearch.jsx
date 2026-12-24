import { useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { formatQuantity } from '@/lib/format';
import { formatScaleCode, parseScaleBarcode } from '@/lib/scale-barcode';
import { unitBarcodes } from '@/lib/unit-barcodes';
import { formatRate } from './pos-format';

const MAX_RESULTS = 50;

/** Exact sku or barcode (main or extra) matches come first, then name matches. */
function searchCatalog(products, term) {
  const needle = term.trim().toLowerCase();
  if (!needle) {
    return [];
  }
  const exact = [];
  const byName = [];
  for (const product of products) {
    const codes = [product.sku, ...product.units.flatMap(unitBarcodes)];
    if (codes.some((code) => code?.toLowerCase() === needle)) {
      exact.push(product);
    } else if (product.name.toLowerCase().includes(needle)) {
      byName.push(product);
    }
  }
  return [...exact, ...byName].slice(0, MAX_RESULTS);
}

// Barcodes are unique regardless of letter case, like on the server. An extra barcode finds its unit.
function findByBarcode(products, barcode) {
  const code = barcode.toLowerCase();
  for (const product of products) {
    const unit = product.units.find((item) =>
      unitBarcodes(item).some((candidate) => candidate.toLowerCase() === code),
    );
    if (unit) {
      return { product, unit };
    }
  }
  return null;
}

/**
 * Search over the cached catalog. Enter on an exact unit barcode adds that unit at once,
 * so a USB scanner (types the code, then Enter) works without touching the mouse. Picking a
 * result found by its exact unit barcode passes that unit too: `onPick(product, unit)`.
 * With `scaleBarcode` settings, a scale label calls `onScaleScan(product, grams)`, and an unknown
 * scale code calls `onNotFound(code, message)`.
 */
export function ProductSearch({
  products,
  currencyLabel,
  inputRef,
  scaleBarcode,
  onScan,
  onScaleScan,
  onPick,
  onNotFound,
  placeholder = 'Scan a barcode or search by name or SKU (F2)',
}) {
  const [term, setTerm] = useState('');
  const results = searchCatalog(products, term);

  function handleKeyDown(event) {
    const code = term.trim();
    if (event.key === 'Escape' && term) {
      event.preventDefault();
      setTerm('');
      return;
    }
    if (event.key !== 'Enter' || !code) {
      return;
    }
    const match = findByBarcode(products, code);
    const scale = match ? null : parseScaleBarcode(code, scaleBarcode);
    if (match) {
      event.preventDefault();
      setTerm('');
      onScan(match.product, match.unit);
    } else if (scale) {
      event.preventDefault();
      setTerm('');
      const product = products.find((item) => item.scaleCode === scale.scaleCode);
      if (product) {
        onScaleScan(product, scale.quantity);
      } else {
        onNotFound(code, `No product has scale code ${formatScaleCode(scale.scaleCode, scaleBarcode)}`);
      }
    } else if (results.length === 0) {
      event.preventDefault();
      setTerm('');
      onNotFound(code);
    }
  }

  return (
    // cmdk names the input through its own `label`, which wins over an aria-label on the input.
    <Command
      label="Search products"
      shouldFilter={false}
      // Ctrl+P is the till's previous bill, not cmdk's "previous item"; arrows still move.
      vimBindings={false}
      className="h-auto overflow-visible border bg-background focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50 **:data-[slot=command-input-wrapper]:h-11 **:data-[slot=command-input-wrapper]:border-b-0"
    >
      <CommandInput
        ref={inputRef}
        value={term}
        onValueChange={setTerm}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        className="h-11 text-base text-ellipsis"
        autoFocus
      />
      {term.trim() && (
        <CommandList aria-label="Products" className="border-t">
          <CommandEmpty>No product matches “{term.trim()}”.</CommandEmpty>
          {results.map((product) => (
            // On a phone the name takes its own row, so stock and price do not squeeze it.
            <CommandItem
              key={product.id}
              value={product.id}
              className="flex-wrap"
              onSelect={() => {
                setTerm('');
                onPick(product, findByBarcode([product], term.trim())?.unit ?? null);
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
                {product.heldOnline > 0 &&
                  `, ${formatQuantity(product.heldOnline, product.unitType)} held online`}
              </span>
              <span className="ml-auto w-28 text-right font-medium tabular-nums">
                {formatRate(product.salePrice, product.unitType, currencyLabel)}
              </span>
            </CommandItem>
          ))}
        </CommandList>
      )}
    </Command>
  );
}
