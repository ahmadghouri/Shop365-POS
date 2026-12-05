import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';

// Radix Select does not allow an empty item value, so this stands for "no filter" ('').
const NO_FILTER = '_any';

/** List filter. `options`: `[{ value, label }]`, where the value '' means no filter. */
export function FilterSelect({ label, value, options, onChange, className }) {
  return (
    <Select
      value={value || NO_FILTER}
      onValueChange={(next) => onChange(next === NO_FILTER ? '' : next)}
    >
      <SelectTrigger className={cn('w-40', className)} aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value || NO_FILTER} value={option.value || NO_FILTER}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
