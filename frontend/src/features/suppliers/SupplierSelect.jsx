import { useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Command,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { useAllSuppliers } from './use-suppliers';

// A list item needs a value, so "all" stands for no filter.
const ALL = 'all';

/** Whether `name` holds every word of `term`, in any order and letter case. */
function matches(name, term) {
  const text = name.toLowerCase();
  return term
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
}

/**
 * Searchable supplier picker that emits a supplier id. With `allLabel` it is a filter where ''
 * means any supplier. Other props (id, aria-*) go to the button, so it works inside FormField.
 */
export function SupplierSelect({
  value,
  onChange,
  status = 'active',
  allLabel,
  className,
  ...props
}) {
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState('');
  const { data: suppliers = [], isPending, isError } = useAllSuppliers({ status });
  const search = term.trim();
  const shown = search ? suppliers.filter(({ name }) => matches(name, search)) : suppliers;
  const selected = suppliers.find((supplier) => supplier.id === value);
  const emptyLabel = allLabel && !value ? allLabel : 'Choose a supplier';

  function handleOpenChange(next) {
    setOpen(next);
    setTerm('');
  }

  function choose(supplierId) {
    onChange(supplierId);
    handleOpenChange(false);
  }

  const option = (id, label) => {
    const isChosen = id === (value || ALL);
    return (
      <CommandItem key={id} value={id} onSelect={() => choose(id === ALL ? '' : id)}>
        <span className="min-w-0 flex-1">{label}</span>
        {isChosen && <Check aria-hidden="true" />}
      </CommandItem>
    );
  };

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          className={cn(
            'justify-between px-3 font-normal',
            !selected && !allLabel && 'text-muted-foreground',
            className,
          )}
          {...props}
        >
          <span className="truncate">{selected?.name ?? emptyLabel}</span>
          <ChevronDown aria-hidden="true" className="opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-80 p-0" align="start">
        <Command label="Find a supplier" shouldFilter={false} defaultValue={value || undefined}>
          <CommandInput value={term} onValueChange={setTerm} placeholder="Search suppliers" />
          <CommandList aria-label="Suppliers">
            {allLabel && !search && option(ALL, allLabel)}
            {shown.map((supplier) => option(supplier.id, supplier.name))}
            {shown.length === 0 && (
              <p className="py-4 text-center text-sm text-muted-foreground">
                {isPending
                  ? 'Loading...'
                  : isError
                    ? 'Suppliers could not be loaded.'
                    : 'No supplier found.'}
              </p>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
