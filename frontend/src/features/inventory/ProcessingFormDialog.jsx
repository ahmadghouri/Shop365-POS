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
import { ProductSearch } from '@/features/pos/ProductSearch';
import { usePosCatalog } from '@/features/pos/use-pos';
import { linesError } from '@/features/products/form-rows';
import { lineErrorMessage } from '@/features/products/line-errors';
import { LineItemsEditor } from '@/features/products/LineItemsEditor';
import { useUpdateProduct } from '@/features/products/use-products';
import { formatQuantity } from '@/lib/format';
import { mulDivRound, PRICE_UNIT_SIZE } from '@/lib/pricing';
import { createRequestId } from '@/lib/request-id';
import { LOCATION_LABELS } from './inventory-labels';
import { totalIn } from './processing-format';
import { useCreateProcessing } from './use-inventory';

const NO_PRODUCTS = [];
const NO_RECIPE = [];
const LOCATION_OPTIONS = Object.entries(LOCATION_LABELS).map(([value, label]) => ({ value, label }));

// Radix closes on Esc before the search sees it; a non-empty search clears itself instead.
function keepOpenWhileSearching(event) {
  if (event.target.matches('[cmdk-input]') && event.target.value) {
    event.preventDefault();
  }
}

/** `quantity` base units of `a` per `per` base units of `b`, at least 1. */
const scaled = (quantity, a, b) => Math.max(1, mulDivRound(quantity, a, b));

/**
 * Sends products out of stock to be ground or mixed into another product, for example chana daal
 * into besan. The output's saved recipe (per kg, L or piece) fills the items for the quantity to
 * make. Mounted only while open.
 */
export function ProcessingFormDialog({ onClose }) {
  const recipeId = useId();
  const { user } = useAuth();
  const catalog = usePosCatalog();
  const createProcessing = useCreateProcessing();
  const updateProduct = useUpdateProduct();
  // One id per opening, so a retried request is not applied twice.
  const [clientRequestId] = useState(createRequestId);
  const [from, setFrom] = useState('warehouse');
  const [lines, setLines] = useState([]);
  const [output, setOutput] = useState(null);
  const [makeQuantity, setMakeQuantity] = useState(null);
  const [saveRecipe, setSaveRecipe] = useState(false);
  const [processor, setProcessor] = useState('');
  const [note, setNote] = useState('');
  const [message, setMessage] = useState(null);
  const choices = (catalog.data ?? NO_PRODUCTS).filter(
    (product) => !lines.some((line) => line.productId === product.id),
  );
  const total = lines.length > 0 ? totalIn(lines, lines[0].unitType) : null;
  const recipe = output?.processingRecipe ?? NO_RECIPE;

  // The recipe's items for `quantity` of `product`; items no longer for sale are left out.
  function recipeLines(product, quantity) {
    const perUnit = PRICE_UNIT_SIZE[product.unitType];
    return product.processingRecipe.flatMap((item) => {
      const input = catalog.data?.find((candidate) => candidate.id === item.productId);
      return input
        ? [
            {
              productId: input.id,
              productName: input.name,
              unitType: input.unitType,
              quantity: scaled(item.quantity, quantity, perUnit),
              unitCost: null,
            },
          ]
        : [];
    });
  }

  function pickOutput(product) {
    setOutput(product);
    setSaveRecipe(false);
    if (product.processingRecipe.length === 0) {
      setMakeQuantity(null);
      return;
    }
    const quantity = PRICE_UNIT_SIZE[product.unitType];
    setMakeQuantity(quantity);
    setLines(recipeLines(product, quantity));
  }

  function changeMakeQuantity(quantity) {
    setMakeQuantity(quantity);
    if (quantity > 0 && recipe.length > 0) {
      setLines(recipeLines(output, quantity));
    }
  }

  // Saved per price unit of the output, so any quantity to make can be worked out from it.
  function storeRecipe() {
    const perUnit = PRICE_UNIT_SIZE[output.unitType];
    const processingRecipe = lines.map(({ productId, quantity }) => ({
      productId,
      quantity: scaled(quantity, perUnit, makeQuantity),
    }));
    return updateProduct
      .mutateAsync({ productId: output.id, processingRecipe })
      .then(() => toast.success(`The recipe of ${output.name} is saved.`))
      .catch((error) => toast.error(`The recipe was not saved: ${error.message}`));
  }

  function inputError(product) {
    if (product.id === output?.id) {
      return `${product.name} is what the items are made into.`;
    }
    return from === 'warehouse' && product.shopOnly
      ? `${product.name} is kept in the shop only, so send it from the shop.`
      : null;
  }

  async function handleSubmit() {
    const problem =
      linesError(lines) ??
      (output ? null : 'Choose the product to make.') ??
      (saveRecipe && !(makeQuantity > 0) ? 'Enter the quantity to make, to save the recipe.' : null);
    if (problem) {
      setMessage(problem);
      return;
    }
    setMessage(null);

    try {
      const { processingOrder } = await createProcessing.mutateAsync({
        clientRequestId,
        fromLocation: from,
        inputs: lines.map(({ productId, quantity }) => ({ productId, quantity })),
        outputProductId: output.id,
        ...(processor.trim() ? { processor: processor.trim() } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      toast.success(`${processingOrder.processingNumber} was sent for processing.`);
      if (saveRecipe) {
        await storeRecipe();
      }
      onClose();
    } catch (error) {
      setMessage(lineErrorMessage(error, lines));
    }
  }

  return (
    <FormDialog
      open
      onOpenChange={onClose}
      title="New processing"
      description="The items leave stock now. Receive what comes back, or cancel to put them back."
      submitLabel="Send for processing"
      pendingLabel="Sending..."
      pending={createProcessing.isPending}
      error={message}
      onSubmit={handleSubmit}
      onEscapeKeyDown={keepOpenWhileSearching}
      className="sm:max-w-3xl"
    >
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <FormField label="From">
          <FilterSelect
            label="From"
            value={from}
            options={LOCATION_OPTIONS}
            onChange={setFrom}
            className="w-full"
          />
        </FormField>
        <FormField label="Mill or processed by (optional)">
          <Input
            maxLength={120}
            value={processor}
            onChange={(event) => setProcessor(event.target.value)}
          />
        </FormField>
      </div>

      {/* Above the items: the last search to mount gets the focus, and scans belong to the items. */}
      <div className="grid gap-2">
        <Label>Make into</Label>
        {output && <p className="font-medium">{output.name}</p>}
        <ProductSearch
          products={choices}
          placeholder={output ? 'Search to choose another product' : 'Search the product to make'}
          onScan={pickOutput}
          onPick={pickOutput}
          onNotFound={(code) => toast.error(`No product found for "${code}".`)}
        />
      </div>
      {output && (
        <FormField
          label="Quantity to make"
          hint={
            recipe.length > 0
              ? 'The saved recipe fills the items for this quantity. You can still change them.'
              : 'Needed only to save these items as a recipe.'
          }
        >
          <QuantityInput
            unitType={output.unitType}
            value={makeQuantity}
            onChange={changeMakeQuantity}
          />
        </FormField>
      )}

      <div className="grid gap-2">
        <Label>Items to send</Label>
        <LineItemsEditor lines={lines} onChange={setLines} productError={inputError} />
        {total !== null && (
          <p className="text-sm text-muted-foreground">
            Total {formatQuantity(total, lines[0].unitType)}
          </p>
        )}
      </div>

      <FormField label="Note (optional)">
        <Input maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} />
      </FormField>

      {can(user, 'catalog') && output && lines.length > 0 && (
        <div className="flex items-center gap-2">
          <Checkbox
            id={recipeId}
            checked={saveRecipe}
            onCheckedChange={(checked) => setSaveRecipe(checked === true)}
          />
          <Label htmlFor={recipeId}>
            {recipe.length > 0
              ? `Update the recipe of ${output.name} with these items`
              : `Save these items as the recipe for ${output.name}`}
          </Label>
        </div>
      )}
    </FormDialog>
  );
}
