import { DatePicker } from '@/components/form/DatePicker';
import { FormField } from '@/components/form/FormField';

/** From/To day pickers. Moving one end past the other moves both, so the range stays valid. */
export function DateRangeFilter({ dateFrom, dateTo, onChange }) {
  return (
    <div className="flex flex-wrap items-end gap-2">
      <FormField label="From">
        <DatePicker
          className="w-40"
          value={dateFrom}
          onChange={(value) =>
            onChange(value && value > dateTo ? { dateFrom: value, dateTo: value } : { dateFrom: value })
          }
        />
      </FormField>
      <FormField label="To">
        <DatePicker
          className="w-40"
          value={dateTo}
          onChange={(value) =>
            onChange(value && value < dateFrom ? { dateFrom: value, dateTo: value } : { dateTo: value })
          }
        />
      </FormField>
    </div>
  );
}
