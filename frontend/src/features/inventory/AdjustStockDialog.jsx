import { useState } from 'react';
import { toast } from 'sonner';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { FormDialog } from '@/components/FormDialog';
import { DatePicker } from '@/components/form/DatePicker';
import { FormField } from '@/components/form/FormField';
import { MoneyInput } from '@/components/form/MoneyInput';
import { QuantityInput } from '@/components/form/QuantityInput';
import { useAuth } from '@/features/auth/auth-context';
import { PRICE_UNIT_LABELS } from '@/features/products/product-labels';
import { useSettings } from '@/features/settings/use-settings';
import { useCreateWriteOff } from '@/features/write-offs/use-write-offs';
import { useFormState } from '@/hooks/use-form-state';
import { formatQuantity } from '@/lib/format';
import { createRequestId } from '@/lib/request-id';
import { collectErrors, fieldErrorsFromApi } from '@/lib/validation';
import { ADJUSTMENT_REASON_LABELS, LOCATION_LABELS } from './inventory-labels';
import { useAdjustStock } from './use-inventory';

// Same groups as the backend: stock-in reasons add and may carry a cost and an expiry date.
const STOCK_IN_REASONS = new Set(['opening_stock', 'stock_in']);
const REMOVAL_REASONS = new Set(['wastage', 'damage', 'expiry']);

const QUANTITY_LABELS = {
  add: 'Quantity to add',
  remove: 'Quantity to remove',
  count: 'Counted quantity on hand',
};

// How the typed quantity is applied: added, removed, or the new count.
function directionFor(reason, otherDirection) {
  if (STOCK_IN_REASONS.has(reason)) return 'add';
  if (REMOVAL_REASONS.has(reason)) return 'remove';
  if (reason === 'count_correction') return 'count';
  return otherDirection;
}

/**
 * Changes the stock of `product` at one location with a reason. Wastage, damage and expiry
 * become a write-off, which waits for approval unless the owner sends it. Mounted only while open.
 */
export function AdjustStockDialog({ product, onClose }) {
  const { user } = useAuth();
  const { data: settings } = useSettings();
  const adjustStock = useAdjustStock();
  const createWriteOff = useCreateWriteOff();
  // One id per opening, so a retried request is not applied twice.
  const [clientRequestId] = useState(createRequestId);
  const { values, setValues, errors, setErrors, handleChange } = useFormState({
    location: product.shopOnly ? 'shop' : 'warehouse',
    reason: 'stock_in',
    otherDirection: 'add',
    quantity: null,
    unitCost: null,
    expiryDate: '',
    note: '',
  });
  const direction = directionFor(values.reason, values.otherDirection);
  const isStockIn = STOCK_IN_REASONS.has(values.reason);
  const isWriteOff = REMOVAL_REASONS.has(values.reason);
  const needsApproval = isWriteOff && user.role !== 'super_admin';
  const saving = isWriteOff ? createWriteOff : adjustStock;
  const locations = product.shopOnly ? ['shop'] : Object.keys(LOCATION_LABELS);
  const set = (changes) => setValues((current) => ({ ...current, ...changes }));

  async function handleSubmit() {
    const clientErrors = collectErrors({
      quantity:
        values.quantity === null || (direction !== 'count' && values.quantity === 0)
          ? 'Enter a quantity'
          : null,
    });
    if (clientErrors) {
      setErrors(clientErrors);
      return;
    }

    if (isWriteOff) {
      await sendWriteOff();
      return;
    }
    try {
      const { stock } = await adjustStock.mutateAsync({
        clientRequestId,
        productId: product.id,
        location: values.location,
        mode: direction === 'count' ? 'count' : 'delta',
        quantity: direction === 'remove' ? -values.quantity : values.quantity,
        reason: values.reason,
        ...(isStockIn && values.unitCost !== null ? { unitCost: values.unitCost } : {}),
        ...(isStockIn && values.expiryDate ? { expiryDate: values.expiryDate } : {}),
        ...(values.note.trim() ? { note: values.note.trim() } : {}),
      });
      const balance = formatQuantity(stock.quantity, product.unitType);
      toast.success(`${product.name}: ${balance} now in the ${values.location}.`);
      onClose();
    } catch (error) {
      setErrors(fieldErrorsFromApi(error));
    }
  }

  async function sendWriteOff() {
    try {
      const { writeOff } = await createWriteOff.mutateAsync({
        clientRequestId,
        items: [
          {
            productId: product.id,
            location: values.location,
            quantity: values.quantity,
            reason: values.reason,
          },
        ],
        ...(values.note.trim() ? { note: values.note.trim() } : {}),
      });
      toast.success(
        writeOff.status === 'approved'
          ? `${product.name}: ${formatQuantity(values.quantity, product.unitType)} written off (${writeOff.writeOffNumber}).`
          : `${writeOff.writeOffNumber} is sent for approval. The stock changes once it is approved.`,
      );
      onClose();
    } catch (error) {
      setErrors(fieldErrorsFromApi(error));
    }
  }

  return (
    <FormDialog
      open
      onOpenChange={onClose}
      title={`Adjust stock: ${product.name}`}
      description={`Now: ${locations
        .map(
          (location) =>
            `${LOCATION_LABELS[location]} ${formatQuantity(product.stock[location].quantity, product.unitType)}`,
        )
        .join(', ')}`}
      submitLabel={needsApproval ? 'Send for approval' : 'Save adjustment'}
      pendingLabel="Saving..."
      pending={saving.isPending}
      error={saving.error}
      onSubmit={handleSubmit}
    >
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <Select value={values.location} onValueChange={(location) => set({ location })}>
          <FormField label="Location">
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
          </FormField>
          <SelectContent>
            {locations.map((location) => (
              <SelectItem key={location} value={location}>
                {LOCATION_LABELS[location]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={values.reason} onValueChange={(reason) => set({ reason })}>
          <FormField label="Reason">
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
          </FormField>
          <SelectContent>
            {Object.entries(ADJUSTMENT_REASON_LABELS).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {values.reason === 'other' && (
          <Select
            value={values.otherDirection}
            onValueChange={(otherDirection) => set({ otherDirection })}
          >
            <FormField label="Change">
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
            </FormField>
            <SelectContent>
              <SelectItem value="add">Add stock</SelectItem>
              <SelectItem value="remove">Remove stock</SelectItem>
            </SelectContent>
          </Select>
        )}
        <FormField label={QUANTITY_LABELS[direction]} error={errors.quantity}>
          <QuantityInput
            unitType={product.unitType}
            value={values.quantity}
            onChange={(quantity) => {
              set({ quantity });
              setErrors({});
            }}
          />
        </FormField>
        {isStockIn && (
          <FormField
            label={`Cost ${PRICE_UNIT_LABELS[product.unitType]} (optional)`}
            error={errors.unitCost}
          >
            <MoneyInput
              currencyLabel={settings?.currencyLabel}
              decimals={4}
              value={values.unitCost}
              onChange={(unitCost) => set({ unitCost })}
            />
          </FormField>
        )}
        {isStockIn && (
          <FormField label="Expiry date (optional)" error={errors.expiryDate}>
            <DatePicker
              value={values.expiryDate}
              onChange={(expiryDate) => {
                set({ expiryDate });
                setErrors((current) => ({ ...current, expiryDate: undefined }));
              }}
            />
          </FormField>
        )}
        <FormField label="Note (optional)" error={errors.note} className="sm:col-span-2">
          <Input name="note" maxLength={500} value={values.note} onChange={handleChange} />
        </FormField>
        {needsApproval && (
          <p className="text-sm text-muted-foreground sm:col-span-2">
            {ADJUSTMENT_REASON_LABELS[values.reason]} goes to a manager or the owner as a
            write-off. The stock changes only when it is approved.
          </p>
        )}
      </div>
    </FormDialog>
  );
}
