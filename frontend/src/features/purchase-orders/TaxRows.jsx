import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { FormField } from '@/components/form/FormField';
import { MoneyInput } from '@/components/form/MoneyInput';
import { MAX_TAXES, toTaxRow } from './purchase-taxes';

/** Editable tax rows of a supplier bill (see `toTaxRow`), on the order form and on receiving. */
export function TaxRows({ taxes, onChange, currencyLabel }) {
  const update = (key, changes) =>
    onChange(taxes.map((tax) => (tax.key === key ? { ...tax, ...changes } : tax)));

  return (
    <section className="grid gap-3" aria-label="Taxes">
      {taxes.map((tax, index) => (
        <div key={tax.key} className="grid items-end gap-3 sm:grid-cols-[1fr_12rem_10rem_auto]">
          <FormField label={`Tax ${index + 1} name`}>
            <Input
              maxLength={40}
              placeholder="GST"
              value={tax.name}
              onChange={(event) => update(tax.key, { name: event.target.value })}
            />
          </FormField>
          <FormField label="Type">
            <Select value={tax.type} onValueChange={(type) => update(tax.key, { type })}>
              <SelectTrigger className="w-full" aria-label={`Tax ${index + 1} type`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="percent">Percent of the goods</SelectItem>
                <SelectItem value="fixed">Fixed amount</SelectItem>
              </SelectContent>
            </Select>
          </FormField>
          {/* MoneyInput keeps two decimals, so a percent arrives in basis points (17.5% -> 1750). */}
          <FormField label={tax.type === 'percent' ? 'Percent' : 'Amount'}>
            <MoneyInput
              aria-label={`Tax ${index + 1} value`}
              currencyLabel={tax.type === 'percent' ? '%' : currencyLabel}
              value={tax.value}
              onChange={(value) => update(tax.key, { value })}
            />
          </FormField>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Remove tax ${index + 1}`}
            onClick={() => onChange(taxes.filter((item) => item.key !== tax.key))}
          >
            <Trash2 aria-hidden="true" />
          </Button>
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        className="justify-self-start"
        disabled={taxes.length >= MAX_TAXES}
        onClick={() => onChange([...taxes, toTaxRow()])}
      >
        <Plus aria-hidden="true" />
        Add tax
      </Button>
    </section>
  );
}
