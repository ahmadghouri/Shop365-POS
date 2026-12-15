import { useState } from 'react';
import { Input } from '@/components/ui/input';
import { parseMoney } from '@/lib/money';
import { cn } from '@/lib/utils';

// 1250 -> "12.50", 1200 -> "12": the text shown when the value is set from outside.
function toText(paisa) {
  if (!Number.isSafeInteger(paisa) || paisa < 0) return '';
  const whole = Math.floor(paisa / 100);
  const fraction = paisa % 100;
  return fraction ? `${whole}.${String(fraction).padStart(2, '0')}` : String(whole);
}

/**
 * Amount input that emits integer paisa, or null while the text is empty or invalid:
 * `onChange(paisa, text)`, where `text` tells an invalid amount from an empty one.
 * Other props (id, aria-*, disabled, placeholder) go to the input, so it works inside FormField.
 */
export function MoneyInput({ value, onChange, currencyLabel = 'Rs', className, ...props }) {
  const current = value ?? null;
  const [text, setText] = useState(() => toText(current));
  const [syncedValue, setSyncedValue] = useState(current);

  // A value set from outside (reset, edit another record) replaces the typed text.
  if (current !== syncedValue) {
    setSyncedValue(current);
    setText(toText(current));
  }

  function handleChange(event) {
    const next = parseMoney(event.target.value);
    setText(event.target.value);
    setSyncedValue(next);
    onChange(next, event.target.value);
  }

  return (
    <div className="flex">
      <span
        aria-hidden="true"
        className="inline-flex items-center rounded-l-md border border-r-0 border-input bg-muted px-3 text-sm text-muted-foreground"
      >
        {currencyLabel}
      </span>
      <Input
        type="text"
        inputMode="decimal"
        autoComplete="off"
        value={text}
        onChange={handleChange}
        className={cn('rounded-l-none', className)}
        {...props}
      />
    </div>
  );
}
