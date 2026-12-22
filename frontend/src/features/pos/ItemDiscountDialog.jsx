import { useState } from 'react';
import { FormDialog } from '@/components/FormDialog';
import { FormField } from '@/components/form/FormField';
import { MoneyInput } from '@/components/form/MoneyInput';
import { formatMoney } from '@/lib/format';
import { itemDiscountError } from './use-cart';

function limitHint({ grossTotal, isCashier, maxPercent }, money) {
  const price = `Price ${money(grossTotal)}.`;
  if (!isCashier) {
    return `${price} Enter 0 to take the discount off.`;
  }
  const cap = money(Math.floor((grossTotal * maxPercent) / 100));
  return `${price} You can give at most ${maxPercent}% (${cap}). Enter 0 to take it off.`;
}

/**
 * Rs off one cart line. Mount it only while open, so it starts from the line's discount.
 * `rules`: `{ isCashier, maxPercent }`; `onSave(paisa)` gets 0 to take the discount off.
 */
export function ItemDiscountDialog({ line, name, rules, currencyLabel, onSave, onClose }) {
  const [discount, setDiscount] = useState(line.discount || null);
  const [invalidText, setInvalidText] = useState(false);
  const money = (paisa) => formatMoney(paisa, currencyLabel);
  const error = invalidText
    ? 'Enter an amount like 20 or 12.50.'
    : itemDiscountError({
        discount: discount ?? 0,
        grossTotal: line.grossTotal,
        cost: line.cost,
        currencyLabel,
        ...rules,
      });

  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={`Discount on ${name}`}
      description="Rupees off this item only. The bill discount stays separate."
      submitLabel="Apply"
      onSubmit={() => {
        if (error) return;
        onSave(discount ?? 0);
        onClose();
      }}
    >
      <FormField
        label="Discount"
        error={error}
        hint={limitHint({ grossTotal: line.grossTotal, ...rules }, money)}
      >
        <MoneyInput
          showInvalid={false}
          autoFocus
          value={discount}
          onChange={(paisa, text) => {
            setDiscount(paisa);
            setInvalidText(paisa === null && text.trim() !== '');
          }}
          currencyLabel={currencyLabel}
        />
      </FormField>
    </FormDialog>
  );
}
