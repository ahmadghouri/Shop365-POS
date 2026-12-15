import { useId, useState } from 'react';
import { toast } from 'sonner';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { FormDialog } from '@/components/FormDialog';
import { FilterSelect } from '@/components/data-table/FilterSelect';
import { FormField } from '@/components/form/FormField';
import { QuantityInput } from '@/components/form/QuantityInput';
import { useAuth } from '@/features/auth/auth-context';
import { can } from '@/features/auth/roles';
import { formatRate } from '@/features/pos/pos-format';
import { ProductSearch } from '@/features/pos/ProductSearch';
import { usePosCatalog } from '@/features/pos/use-pos';
import { lineErrorMessage } from '@/features/products/line-errors';
import { useUpdateProduct } from '@/features/products/use-products';
import { useSettings } from '@/features/settings/use-settings';
import { formatMoney, formatQuantity } from '@/lib/format';
import { lineTotal, mulDivRound, PRICE_UNIT_SIZE } from '@/lib/pricing';
import { createRequestId } from '@/lib/request-id';
import { LOCATION_LABELS } from './inventory-labels';
import { useConvertStock } from './use-inventory';

const NO_PRODUCTS = [];

// Radix closes on Esc before the search sees it; a non-empty search clears itself instead.
function keepOpenWhileSearching(event) {
  if (event.target.matches('[cmdk-input]') && event.target.value) {
    event.preventDefault();
  }
}

/** Target quantity from the saved recipe (base units of B per price unit of A). */
const recipeQuantity = (recipe, quantity, unitType) =>
  recipe && quantity > 0 ? mulDivRound(quantity, recipe.quantity, PRICE_UNIT_SIZE[unitType]) : null;

/**
 * Turns stock of `product` into another product at one location, for example one "Atta 50 kg bag"
 * into 50 kg of loose atta. The saved recipe pre-fills the target. Mounted only while open.
 */
export function ConvertStockDialog({ product, onClose }) {
  const ids = useId();
  const { user } = useAuth();
  const { data: settings } = useSettings();
  const catalog = usePosCatalog();
  const convertStock = useConvertStock();
  const updateProduct = useUpdateProduct();
  // One id per opening, so a retried request is not applied twice.
  const [clientRequestId] = useState(createRequestId);
  const recipe = product.conversion;
  const startQuantity = product.unitType === 'piece' ? 1 : null;
  const [location, setLocation] = useState(product.shopOnly ? 'shop' : 'warehouse');
  const [fromQuantity, setFromQuantity] = useState(startQuantity);
  const [targetId, setTargetId] = useState(recipe?.toProductId ?? null);
  const [toQuantity, setToQuantity] = useState(() =>
    recipeQuantity(recipe, startQuantity, product.unitType),
  );
  const [saveRecipe, setSaveRecipe] = useState(false);
  const [note, setNote] = useState('');
  const [message, setMessage] = useState(null);

  const products = catalog.data ?? NO_PRODUCTS;
  const target = products.find((item) => item.id === targetId) ?? null;
  const choices = products.filter(
    (item) => item.id !== product.id && (location === 'shop' || !item.shopOnly),
  );
  const locations = product.shopOnly ? ['shop'] : Object.keys(LOCATION_LABELS);
  const money = (paisa) => formatMoney(paisa, settings?.currencyLabel);
  // `avgCost` is only sent to users who may see cost.
  const value =
    fromQuantity > 0 && product.avgCost !== undefined
      ? lineTotal(fromQuantity, product.avgCost, product.unitType)
      : null;
  const targetCost =
    target && value !== null && toQuantity > 0
      ? mulDivRound(value, PRICE_UNIT_SIZE[target.unitType], toQuantity)
      : null;

  function changeFromQuantity(quantity) {
    setFromQuantity(quantity);
    if (recipe && targetId === recipe.toProductId) {
      setToQuantity(recipeQuantity(recipe, quantity, product.unitType));
    }
  }

  function pickTarget(picked) {
    setTargetId(picked.id);
    setToQuantity(
      picked.id === recipe?.toProductId
        ? recipeQuantity(recipe, fromQuantity, product.unitType)
        : null,
    );
  }

  async function handleSubmit() {
    if (!(fromQuantity > 0) || !target || !(toQuantity > 0)) {
      setMessage('Enter both quantities and choose the product to convert into.');
      return;
    }
    setMessage(null);

    try {
      const { conversion } = await convertStock.mutateAsync({
        clientRequestId,
        location,
        from: { productId: product.id, quantity: fromQuantity },
        to: { productId: target.id, quantity: toQuantity },
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      toast.success(`Conversion ${conversion.conversionNumber} is done.`);
      if (saveRecipe) {
        const quantity = mulDivRound(toQuantity, PRICE_UNIT_SIZE[product.unitType], fromQuantity);
        await updateProduct
          .mutateAsync({ productId: product.id, conversion: { toProductId: target.id, quantity } })
          .catch((error) => toast.error(`The recipe was not saved: ${error.message}`));
      }
      onClose();
    } catch (error) {
      setMessage(
        lineErrorMessage(error, [
          { productId: product.id, productName: product.name, unitType: product.unitType },
        ]),
      );
    }
  }

  return (
    <FormDialog
      open
      onOpenChange={onClose}
      title={`Convert stock: ${product.name}`}
      description={`Now: ${locations
        .map(
          (place) =>
            `${LOCATION_LABELS[place]} ${formatQuantity(product.stock[place].quantity, product.unitType)}`,
        )
        .join(', ')}`}
      submitLabel="Convert"
      pendingLabel="Converting..."
      pending={convertStock.isPending || updateProduct.isPending}
      error={message}
      onSubmit={handleSubmit}
      onEscapeKeyDown={keepOpenWhileSearching}
      className="sm:max-w-xl"
    >
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <FormField label="Location">
          <FilterSelect
            label="Location"
            value={location}
            options={locations.map((place) => ({ value: place, label: LOCATION_LABELS[place] }))}
            onChange={setLocation}
            className="w-full"
          />
        </FormField>
        <FormField label={`Quantity of ${product.name}`}>
          <QuantityInput unitType={product.unitType} value={fromQuantity} onChange={changeFromQuantity} />
        </FormField>
      </div>

      <div className="grid gap-2">
        <Label>Convert into</Label>
        {target && <p className="font-medium">{target.name}</p>}
        <ProductSearch
          products={choices}
          placeholder={target ? 'Search to choose another product' : 'Search the product to convert into'}
          onScan={pickTarget}
          onPick={pickTarget}
          onNotFound={(code) => toast.error(`No product found for "${code}".`)}
        />
      </div>

      {target && (
        <FormField label={`Quantity of ${target.name}`}>
          <QuantityInput unitType={target.unitType} value={toQuantity} onChange={setToQuantity} />
        </FormField>
      )}

      {can(user, 'reports') && (
        <dl className="grid gap-1 rounded-md border p-3 text-sm" aria-label="Cost preview">
          <div className="flex justify-between gap-2">
            <dt className="text-muted-foreground">
              Value moved (at {formatRate(product.avgCost, product.unitType, settings?.currencyLabel)})
            </dt>
            <dd className="tabular-nums">{value === null ? '-' : money(value)}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-muted-foreground">Cost of {target?.name ?? 'the new stock'}</dt>
            <dd className="tabular-nums">
              {targetCost === null
                ? '-'
                : formatRate(targetCost, target.unitType, settings?.currencyLabel)}
            </dd>
          </div>
        </dl>
      )}

      <FormField label="Note (optional)">
        <Input maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} />
      </FormField>

      {can(user, 'catalog') && target && (
        <div className="flex items-center gap-2">
          <Checkbox
            id={`${ids}-recipe`}
            checked={saveRecipe}
            onCheckedChange={(checked) => setSaveRecipe(checked === true)}
          />
          <Label htmlFor={`${ids}-recipe`}>Remember this conversion for {product.name}</Label>
        </div>
      )}
    </FormDialog>
  );
}
