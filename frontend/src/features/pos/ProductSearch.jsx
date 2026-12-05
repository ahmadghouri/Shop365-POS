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
import { formatRate } from './pos-format';

const MAX_RESULTS = 50;

/** Exact sku or barcode matches come first, then name matches. */
function searchCatalog(products, term) {
  const needle = term.trim().toLowerCase();
  if (!needle) {
    return [];
  }
  const exact = [];
  const byName = [];
  for (const product of products) {
    const codes = [product.sku, ...product.units.map((unit) => unit.barcode)];
    if (codes.some((code) => code?.toLowerCase() === needle)) {
      exact.push(product);
    } else if (product.name.toLowerCase().includes(needle)) {
      byName.push(product);
    }
  }
  return [...exact, ...byName].slice(0, MAX_RESULTS);
}

function findByBarcode(products, barcode) {
  for (const product of products) {
    const unit = product.units.find((item) => item.barcode === barcode);
    if (unit) {
      return { product, unit };
    }
  }
  return null;
}

/**
 * Search over the cached catalog. Enter on an exact unit barcode adds that unit at once,
 * so a USB scanner (types the code, then Enter) works without touching the mouse.
 */
export function ProductSearch({
  products,
  currencyLabel,
  inputRef,
  onScan,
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
    if (match) {
      event.preventDefault();
      setTerm('');
      onScan(match.product, match.unit);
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
      className="h-auto overflow-visible border bg-background focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50 **:data-[slot=command-input-wrapper]:h-11 **:data-[slot=command-input-wrapper]:border-b-0"
    >
      <CommandInput
        ref={inputRef}
        value={term}
        onValueChange={setTerm}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        className="h-11 text-base"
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
      )}
    </Command>
  );
}
