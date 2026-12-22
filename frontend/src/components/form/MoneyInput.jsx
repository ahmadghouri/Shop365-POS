import { useId, useState } from 'react';
import { Input } from '@/components/ui/input';
import { parseCost, parseMoney } from '@/lib/money';
import { cn } from '@/lib/utils';

// 1250 -> "12.50", 1200 -> "12"; with 4 decimals 4444.3 -> "44.443": the text shown when the
// value is set from outside.
function toText(paisa, decimals) {
  if (!Number.isFinite(paisa) || paisa < 0) return '';
  const scale = decimals === 4 ? 10_000 : 100;
  const units = Math.round((paisa * scale) / 100);
  if (!Number.isSafeInteger(units)) return '';
  const whole = Math.floor(units / scale);
  const fraction = units % scale;
  if (!fraction) return String(whole);
  const digits = String(fraction).padStart(decimals, '0');
  // Trailing zeros beyond the second decimal add nothing: "44.4430" -> "44.443".
  return `${whole}.${digits.replace(/0+$/, '').padEnd(2, '0')}`;
}

const INVALID_MESSAGES = {
  2: 'Use a number with up to 2 decimals, like 44.50.',
  4: 'Use a number with up to 4 decimals, like 44.4430.',
};

/**
 * Amount input that emits paisa, or null while the text is empty or invalid:
 * `onChange(paisa, text)`, where `text` tells an invalid amount from an empty one.
 * `decimals` is 2 for amounts and prices, or 4 for unit costs (paisa with 2 decimals then).
 * Invalid text shows a message under the input; `showInvalid={false}` leaves that to the form.
 * Other props (id, aria-*, disabled, placeholder) go to the input, so it works inside FormField.
 */
export function MoneyInput({
  value,
  onChange,
  currencyLabel = 'Rs',
  decimals = 2,
  showInvalid = true,
  className,
  ...props
}) {
  const current = value ?? null;
  const [text, setText] = useState(() => toText(current, decimals));
  const [syncedValue, setSyncedValue] = useState(current);
  const messageId = useId();

  // A value set from outside (reset, edit another record) replaces the typed text.
  if (current !== syncedValue) {
    setSyncedValue(current);
    setText(toText(current, decimals));
  }

  const parse = decimals === 4 ? parseCost : parseMoney;

  function handleChange(event) {
    const next = parse(event.target.value);
    setText(event.target.value);
    setSyncedValue(next);
    onChange(next, event.target.value);
  }

  const invalid = showInvalid && text.trim() !== '' && parse(text) === null;
  return (
    <>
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
          {...(invalid && { 'aria-invalid': true, 'aria-describedby': messageId })}
          {...props}
        />
      </div>
      {invalid && (
        <p id={messageId} className="mt-1 text-xs text-destructive">
          {INVALID_MESSAGES[decimals]}
        </p>
      )}
    </>
  );
}
