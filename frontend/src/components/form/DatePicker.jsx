import { useState } from 'react';
import { CalendarIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';

// How many years before and after this one the year dropdown offers.
const YEAR_SPAN = 10;

// 'YYYY-MM-DD' <-> local Date, so no time zone moves the day.
function toDate(value) {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day);
}

function toValue(date) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part) => String(part).padStart(2, '0'))
    .join('-');
}

/**
 * Day picker that takes and emits a 'YYYY-MM-DD' string ('' when empty).
 * Other props (id, aria-*) go to the button, so it works inside FormField.
 */
export function DatePicker({ value, onChange, placeholder = 'Pick a date', className, ...props }) {
  const [open, setOpen] = useState(false);
  const selected = value ? toDate(value) : undefined;
  const year = new Date().getFullYear();

  function pick(next) {
    onChange(next);
    setOpen(false);
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          data-empty={!value}
          className={cn(
            'w-full justify-start font-normal data-[empty=true]:text-muted-foreground',
            className,
          )}
          {...props}
        >
          <CalendarIcon />
          {value ? formatDate(value) : placeholder}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="single"
          required
          captionLayout="dropdown"
          startMonth={new Date(year - YEAR_SPAN, 0)}
          endMonth={new Date(year + YEAR_SPAN, 11)}
          selected={selected}
          defaultMonth={selected}
          onSelect={(date) => pick(toValue(date))}
        />
        {value && (
          <div className="border-t p-2">
            <Button type="button" variant="ghost" size="sm" className="w-full" onClick={() => pick('')}>
              Clear
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
