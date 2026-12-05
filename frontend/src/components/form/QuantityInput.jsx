import { useState } from 'react';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { parseQuantity, QUANTITY_UNITS } from '@/lib/money';
import { cn } from '@/lib/utils';

// 1250 g -> "1.25" kg, 750 g -> "750" g: the text and unit shown when the value is set from outside.
function toDraft(base, units) {
  if (!Number.isSafeInteger(base) || base < 0) {
    return { text: '', unit: units[0].value };
  }

  const unit = units.find((option) => base >= option.factor) ?? units.at(-1);
  const whole = Math.floor(base / unit.factor);
  const fraction = String(base % unit.factor)
    .padStart(String(unit.factor).length - 1, '0')
    .replace(/0+$/, '');
  return { text: fraction ? `${whole}.${fraction}` : String(whole), unit: unit.value };
}

/**
 * Quantity input with a unit picker (kg/g, L/ml or pcs, from `unitType`) that emits integer
 * base units (g, ml, pcs), or null while the text is empty or invalid.
 * Other props (id, aria-*, disabled, placeholder) go to the text input, so it works inside FormField.
 */
export function QuantityInput({ value, onChange, unitType, className, ...props }) {
  const units = QUANTITY_UNITS[unitType] ?? QUANTITY_UNITS.piece;
  const current = value ?? null;
  const [draft, setDraft] = useState(() => toDraft(current, units));
  const [synced, setSynced] = useState({ value: current, unitType });

  // A value or product type set from outside replaces the typed text.
  if (current !== synced.value || unitType !== synced.unitType) {
    setSynced({ value: current, unitType });
    setDraft(toDraft(current, units));
  }

  function emit(text, unit) {
    const next = parseQuantity(text, unit);
    setDraft({ text, unit });
    setSynced({ value: next, unitType });
    onChange(next);
  }

  return (
    <div className="flex">
      <Input
        type="text"
        inputMode="decimal"
        autoComplete="off"
        value={draft.text}
        onChange={(event) => emit(event.target.value, draft.unit)}
        className={cn('rounded-r-none', className)}
        {...props}
      />
      {units.length > 1 ? (
        <Select
          value={draft.unit}
          onValueChange={(unit) => emit(draft.text, unit)}
          disabled={props.disabled}
        >
          <SelectTrigger
            aria-label="Unit"
            aria-invalid={props['aria-invalid']}
            className="w-20 rounded-l-none border-l-0"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {units.map((unit) => (
              <SelectItem key={unit.value} value={unit.value}>
                {unit.value}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : (
        <span
          className="inline-flex items-center rounded-r-md border border-l-0 border-input bg-muted px-3 text-sm text-muted-foreground"
        >
          {units[0].value}
        </span>
      )}
    </div>
  );
}
