import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useSupplierList } from './use-suppliers';

// Radix Select does not allow an empty item value, so "all" stands for no filter.
const ALL = 'all';
const SUPPLIER_LIMIT = 100;

/**
 * Supplier picker that emits a supplier id. With `allLabel` it is a filter where '' means any
 * supplier. Other props (id, aria-*) go to the trigger, so it works inside FormField.
 */
export function SupplierSelect({ value, onChange, status = 'active', allLabel, ...props }) {
  const { data } = useSupplierList({ status, limit: SUPPLIER_LIMIT });
  const suppliers = data?.suppliers ?? [];

  return (
    <Select
      value={value || (allLabel ? ALL : '')}
      onValueChange={(next) => onChange(next === ALL ? '' : next)}
    >
      <SelectTrigger {...props}>
        <SelectValue placeholder="Choose a supplier" />
      </SelectTrigger>
      <SelectContent>
        {allLabel && <SelectItem value={ALL}>{allLabel}</SelectItem>}
        {suppliers.map((supplier) => (
          <SelectItem key={supplier.id} value={supplier.id}>
            {supplier.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
