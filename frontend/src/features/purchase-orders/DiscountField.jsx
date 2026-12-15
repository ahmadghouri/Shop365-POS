import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { FormField } from '@/components/form/FormField';
import { MoneyInput } from '@/components/form/MoneyInput';

/**
 * The supplier bill discount (see `toDiscountRow`), on the order form and on receiving. It comes
 * off the goods before the taxes. Leave it empty for no discount.
 */
export function DiscountField({ discount, onChange, currencyLabel }) {
  return (
    <section className="grid items-end gap-3 sm:grid-cols-[12rem_10rem]" aria-label="Discount">
      <FormField label="Discount type">
        <Select value={discount.type} onValueChange={(type) => onChange({ ...discount, type })}>
          <SelectTrigger className="w-full" aria-label="Discount type">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="percent">Percent of the goods</SelectItem>
            <SelectItem value="fixed">Fixed amount</SelectItem>
          </SelectContent>
        </Select>
      </FormField>
      {/* MoneyInput keeps two decimals, so a percent arrives in basis points (10% -> 1000). */}
      <FormField label={discount.type === 'percent' ? 'Discount percent' : 'Discount amount'}>
        <MoneyInput
          aria-label="Discount value"
          currencyLabel={discount.type === 'percent' ? '%' : currencyLabel}
          value={discount.value}
          onChange={(value) => onChange({ ...discount, value })}
        />
      </FormField>
    </section>
  );
}
