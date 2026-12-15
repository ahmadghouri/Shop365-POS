import { useState } from 'react';
import { ChevronsUpDown, UserPlus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Command,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { formatMoney } from '@/lib/format';
import { CustomerFormDialog } from './CustomerFormDialog';
import { useCustomerList } from './use-customers';

const RESULT_LIMIT = 10;

/**
 * Till customer combobox: search active customers by name or phone, or quick-add one.
 * `value` is the chosen customer (or null); `onChange` receives a customer or null. `buttonRef`
 * goes to the button that opens the search.
 */
export function CustomerPicker({ value, onChange, currencyLabel, id, buttonRef }) {
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState('');
  const [adding, setAdding] = useState(null);
  const search = useDebouncedValue(term.trim(), 250);
  const customersQuery = useCustomerList(
    { search: search || undefined, status: 'active', limit: RESULT_LIMIT },
    { enabled: open },
  );
  const customers = customersQuery.data?.customers ?? [];

  function choose(customer) {
    onChange(customer);
    setOpen(false);
    setTerm('');
  }

  function startAdding() {
    const digits = /^[\d\s+-]+$/.test(term.trim());
    setAdding(digits ? { phone: term.trim() } : { name: term.trim() });
    setOpen(false);
  }

  return (
    <div className="flex gap-2">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            ref={buttonRef}
            id={id}
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            className="min-w-0 flex-1 justify-between font-normal"
          >
            <span className="truncate">
              {value ? `${value.name}${value.phone ? ` (${value.phone})` : ''}` : 'Walk-in customer'}
            </span>
            <ChevronsUpDown aria-hidden="true" className="opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-80 p-0" align="start">
          <Command label="Find a customer" shouldFilter={false}>
            <CommandInput
              value={term}
              onValueChange={setTerm}
              placeholder="Search by name or phone"
            />
            <CommandList aria-label="Customers">
              {customers.length === 0 && (
                <p className="py-4 text-center text-sm text-muted-foreground">
                  {customersQuery.isFetching ? 'Searching...' : 'No customer found.'}
                </p>
              )}
              {customers.map((customer) => (
                <CommandItem key={customer.id} value={customer.id} onSelect={() => choose(customer)}>
                  <span className="min-w-0 flex-1 truncate">
                    {customer.name}
                    {customer.phone && (
                      <span className="text-muted-foreground"> {customer.phone}</span>
                    )}
                  </span>
                  {customer.balance > 0 && (
                    <span className="text-muted-foreground tabular-nums">
                      owes {formatMoney(customer.balance, currencyLabel)}
                    </span>
                  )}
                </CommandItem>
              ))}
              <CommandItem value="__add" onSelect={startAdding}>
                <UserPlus aria-hidden="true" />
                Add new customer
              </CommandItem>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {value && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Remove customer"
          onClick={() => onChange(null)}
        >
          <X aria-hidden="true" />
        </Button>
      )}
      {adding && (
        <CustomerFormDialog initial={adding} onClose={() => setAdding(null)} onSaved={choose} />
      )}
    </div>
  );
}
