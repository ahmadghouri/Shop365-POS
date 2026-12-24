import { useId } from 'react';
import { toast } from 'sonner';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { FormDialog } from '@/components/FormDialog';
import { FormField } from '@/components/form/FormField';
import { MoneyInput } from '@/components/form/MoneyInput';
import { QuantityInput } from '@/components/form/QuantityInput';
import { useCategories } from '@/features/categories/use-categories';
import { useSettings } from '@/features/settings/use-settings';
import { useFormState } from '@/hooks/use-form-state';
import { collectErrors, fieldErrorsFromApi } from '@/lib/validation';
import { PRICE_UNIT_LABELS, UNIT_TYPE_LABELS } from './product-labels';
import { toUnitDraft } from './form-rows';
import { UnitsEditor } from './UnitsEditor';
import { useCreateProduct, useUpdateProduct } from './use-products';

const NEW_PRODUCT = {
  name: '',
  sku: '',
  categoryId: '',
  unitType: 'weight',
  shopOnly: false,
  salePrice: null,
  units: [],
  warehouseThreshold: 0,
  shopThreshold: 0,
  isActive: true,
  scaleCode: '',
};

function toDraft(product) {
  return {
    name: product.name,
    sku: product.sku ?? '',
    categoryId: product.category.id,
    unitType: product.unitType,
    shopOnly: product.shopOnly,
    salePrice: product.salePrice,
    units: product.units.map(toUnitDraft),
    warehouseThreshold: product.stock.warehouse.lowStockThreshold,
    shopThreshold: product.stock.shop.lowStockThreshold,
    isActive: product.isActive,
    scaleCode: String(product.scaleCode ?? ''),
  };
}

function validate(values) {
  const unitErrors = values.units.flatMap((unit, index) => [
    [`units.${index}.label`, unit.label.trim() ? null : 'Label is required'],
    [`units.${index}.quantity`, unit.quantity > 0 ? null : 'Enter how much this unit contains'],
    [
      `units.${index}.barcode`,
      !unit.barcode.trim() && unit.extraBarcodes.some((code) => code.trim())
        ? 'Add the main barcode before extra ones'
        : null,
    ],
  ]);
  return collectErrors({
    name: values.name.trim() ? null : 'Name is required',
    categoryId: values.categoryId ? null : 'Choose a category',
    salePrice: values.salePrice === null ? 'Enter the sale price' : null,
    scaleCode:
      !values.scaleCode.trim() || /^0*[1-9]\d{0,4}$/.test(values.scaleCode.trim())
        ? null
        : 'Enter a number from 1 to 99999',
    ...Object.fromEntries(unitErrors),
  });
}

// The form keeps both thresholds flat, the server reports them under `lowStockThreshold`.
const THRESHOLD_FIELDS = {
  'lowStockThreshold.warehouse': 'warehouseThreshold',
  'lowStockThreshold.shop': 'shopThreshold',
};

// Server conflicts that belong to one field.
function errorsFromApi(error, units) {
  switch (error.code) {
    case 'SKU_TAKEN':
      return { sku: error.message };
    case 'CATEGORY_NOT_FOUND':
      return { categoryId: error.message };
    case 'WAREHOUSE_STOCK_NOT_EMPTY':
      return { shopOnly: error.message };
    case 'BARCODE_TAKEN': {
      const taken = new Set(error.details?.map((detail) => detail.barcode.toUpperCase()));
      const isTaken = (code) => taken.has(code.trim().toUpperCase());
      return Object.fromEntries(
        units.flatMap((unit, index) => [
          ...(isTaken(unit.barcode) ? [[`units.${index}.barcode`, 'This barcode is already in use']] : []),
          ...unit.extraBarcodes.flatMap((code, position) =>
            isTaken(code)
              ? [[`units.${index}.extraBarcodes.${position}`, 'This barcode is already in use']]
              : [],
          ),
        ]),
      );
    }
    default:
      return Object.fromEntries(
        Object.entries(fieldErrorsFromApi(error)).map(([field, message]) => [
          THRESHOLD_FIELDS[field] ?? field,
          message,
        ]),
      );
  }
}

/** Adds a product, or edits `product` when given. Mounted only while open. */
export function ProductFormDialog({ product, onClose }) {
  const isNew = !product;
  const ids = useId();
  const { data: settings } = useSettings();
  const currencyLabel = settings?.currencyLabel;
  const categoriesQuery = useCategories();
  const createProduct = useCreateProduct();
  const updateProduct = useUpdateProduct();
  const mutation = isNew ? createProduct : updateProduct;
  const {
    values: form,
    setValues,
    errors,
    setErrors,
  } = useFormState(isNew ? NEW_PRODUCT : toDraft(product));
  const categories = (categoriesQuery.data ?? []).filter(
    (category) => category.isActive || category.id === product?.category.id,
  );
  // Hidden scale codes are left as they are on the server.
  const showScaleCode = Boolean(settings?.scaleBarcode?.enabled) && form.unitType === 'weight';

  function set(changes) {
    // A function value updates the field's current value (the unit list takes updaters).
    setValues((current) => {
      const next = { ...current };
      for (const [field, value] of Object.entries(changes)) {
        next[field] = typeof value === 'function' ? value(current[field]) : value;
      }
      return next;
    });
    // A changed field (or unit list) drops its own errors.
    const changed = Object.keys(changes);
    setErrors((current) =>
      Object.fromEntries(
        Object.entries(current).filter(
          ([field]) => !changed.some((key) => field === key || field.startsWith(`${key}.`)),
        ),
      ),
    );
  }

  async function handleSubmit() {
    const clientErrors = validate(form);
    if (clientErrors) {
      setErrors(clientErrors);
      return;
    }

    const fields = {
      name: form.name.trim(),
      categoryId: form.categoryId,
      shopOnly: form.shopOnly,
      salePrice: form.salePrice,
      units: form.units.map((unit) => ({
        ...(unit.id ? { id: unit.id } : {}),
        label: unit.label.trim(),
        quantity: unit.quantity,
        barcode: unit.barcode.trim() || null,
        extraBarcodes: unit.extraBarcodes.map((code) => code.trim()).filter(Boolean),
        priceOverride: unit.priceOverride,
      })),
      lowStockThreshold: {
        warehouse: form.shopOnly ? 0 : (form.warehouseThreshold ?? 0),
        shop: form.shopThreshold ?? 0,
      },
      ...(showScaleCode && { scaleCode: form.scaleCode.trim() ? Number(form.scaleCode) : null }),
    };
    try {
      if (isNew) {
        await createProduct.mutateAsync({
          ...fields,
          sku: form.sku.trim() || undefined,
          unitType: form.unitType,
        });
        toast.success(`${fields.name} was added.`);
      } else {
        await updateProduct.mutateAsync({
          productId: product.id,
          ...fields,
          sku: form.sku.trim() || null,
          isActive: form.isActive,
        });
        toast.success(`${fields.name} was saved.`);
      }
      onClose();
    } catch (error) {
      setErrors(errorsFromApi(error, form.units));
    }
  }

  return (
    <FormDialog
      open
      onOpenChange={onClose}
      title={isNew ? 'Add product' : `Edit ${product.name}`}
      submitLabel={isNew ? 'Add product' : 'Save'}
      pendingLabel="Saving..."
      pending={mutation.isPending}
      error={mutation.error}
      onSubmit={handleSubmit}
      className="sm:max-w-2xl"
    >
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <FormField label="Name" error={errors.name} className="sm:col-span-2">
          <Input
            maxLength={120}
            autoComplete="off"
            value={form.name}
            onChange={(event) => set({ name: event.target.value })}
          />
        </FormField>
        <FormField label="SKU (optional)" error={errors.sku}>
          <Input
            maxLength={40}
            autoComplete="off"
            value={form.sku}
            onChange={(event) => set({ sku: event.target.value })}
          />
        </FormField>
        <Select value={form.categoryId} onValueChange={(categoryId) => set({ categoryId })}>
          <FormField label="Category" error={errors.categoryId}>
            <SelectTrigger className="w-full">
              <SelectValue placeholder="Choose a category" />
            </SelectTrigger>
          </FormField>
          <SelectContent>
            {categories.map((category) => (
              <SelectItem key={category.id} value={category.id}>
                {category.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={form.unitType}
          disabled={!isNew}
          onValueChange={(unitType) => set({ unitType, units: [], scaleCode: '' })}
        >
          <FormField
            label="Sold"
            hint={isNew ? 'Cannot be changed later.' : 'Fixed when the product was added.'}
          >
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
          </FormField>
          <SelectContent>
            {Object.entries(UNIT_TYPE_LABELS).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <FormField
          label={`Sale price ${PRICE_UNIT_LABELS[form.unitType]}`}
          error={errors.salePrice}
        >
          <MoneyInput
            currencyLabel={currencyLabel}
            value={form.salePrice}
            onChange={(salePrice) => set({ salePrice })}
          />
        </FormField>
        {showScaleCode && (
          <FormField
            label="Scale code (optional)"
            hint="The product number set on the label scale."
            error={errors.scaleCode}
          >
            <Input
              inputMode="numeric"
              maxLength={5}
              autoComplete="off"
              value={form.scaleCode}
              onChange={(event) => set({ scaleCode: event.target.value })}
            />
          </FormField>
        )}
        {!form.shopOnly && (
          <FormField label="Low stock alert: warehouse" error={errors.warehouseThreshold}>
            <QuantityInput
              unitType={form.unitType}
              value={form.warehouseThreshold}
              onChange={(warehouseThreshold) => set({ warehouseThreshold })}
            />
          </FormField>
        )}
        <FormField label="Low stock alert: shop" error={errors.shopThreshold}>
          <QuantityInput
            unitType={form.unitType}
            value={form.shopThreshold}
            onChange={(shopThreshold) => set({ shopThreshold })}
          />
        </FormField>
        <div className="grid gap-1 sm:col-span-2">
          <div className="flex items-center gap-2">
            <Checkbox
              id={`${ids}-shop-only`}
              checked={form.shopOnly}
              onCheckedChange={(checked) => set({ shopOnly: checked === true })}
            />
            <Label htmlFor={`${ids}-shop-only`}>
              Shop only (fresh items such as meat, never kept in the warehouse)
            </Label>
          </div>
          {errors.shopOnly && <p className="text-sm text-destructive">{errors.shopOnly}</p>}
        </div>
        {!isNew && (
          <div className="flex items-center gap-2 sm:col-span-2">
            <Checkbox
              id={`${ids}-active`}
              checked={form.isActive}
              onCheckedChange={(checked) => set({ isActive: checked === true })}
            />
            <Label htmlFor={`${ids}-active`}>Active (shown at the till)</Label>
          </div>
        )}
      </div>
      <UnitsEditor
        units={form.units}
        onChange={(update) => set({ units: update })}
        unitType={form.unitType}
        salePrice={form.salePrice}
        currencyLabel={currencyLabel}
        errors={errors}
      />
    </FormDialog>
  );
}
