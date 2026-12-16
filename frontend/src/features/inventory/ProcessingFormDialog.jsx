import { useId, useState } from 'react';
import { toast } from 'sonner';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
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
const ONE_ITEM_ONLY = 'One item sends one product. Remove the others, or choose Mix of items.';

/** Base units of the lines measured in `unitType` (a masala by the kg does not count its oil). */
const usedIn = (lines, unitType) =>
  lines
    .filter((line) => line.unitType === unitType)
    .reduce((total, line) => total + (line.quantity ?? 0), 0);

// Radix closes on Esc before the search sees it; a non-empty search clears itself instead.
function keepOpenWhileSearching(event) {
  if (event.target.matches('[cmdk-input]') && event.target.value) {
    event.preventDefault();
  }
}

/** `quantity` base units of `a` per `per` base units of `b`, at least 1. */
const scaled = (quantity, a, b) => Math.max(1, mulDivRound(quantity, a, b));

/**
 * Sends products out of stock to be made into another product: one item (chana daal into besan),
 * or a mix of items (garam masala) with a quantity to make that is kept with the order. A mix's
 * saved recipe (per kg, L or piece) fills its items for that quantity, and its items cannot come
 * to more than it. Mounted only while open.
 */
export function ProcessingFormDialog({ onClose }) {
  const recipeId = useId();
  const { user } = useAuth();
  const catalog = usePosCatalog();
  const createProcessing = useCreateProcessing();
  const updateProduct = useUpdateProduct();
  // One id per opening, so a retried request is not applied twice.
  const [clientRequestId] = useState(createRequestId);
  const [kind, setKind] = useState('single');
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
  const used = output ? usedIn(lines, output.unitType) : 0;
  // Weight and volume only: pieces are not limited (3 soaps can make 1 gift pack).
  const limited = kind === 'mix' && output && output.unitType !== 'piece';
  const overMake = limited && makeQuantity > 0 && used > makeQuantity;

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

  // A mix with a saved recipe starts at 1 kg, L or piece of the product, with its items.
  function startMix(product) {
    if (product.processingRecipe.length === 0) {
      setMakeQuantity(null);
      return;
    }
    const quantity = PRICE_UNIT_SIZE[product.unitType];
    setMakeQuantity(quantity);
    setLines(recipeLines(product, quantity));
  }

  function pickOutput(product) {
    setOutput(product);
    setSaveRecipe(false);
    // A recipe of several items is a mix.
    const nextKind = product.processingRecipe.length > 1 ? 'mix' : kind;
    setKind(nextKind);
    if (nextKind === 'mix') {
      startMix(product);
    }
  }

  // Items already listed stay; a recipe fills only an empty list.
  function changeKind(nextKind) {
    setKind(nextKind);
    if (nextKind === 'mix' && output && lines.length === 0 && !(makeQuantity > 0)) {
      startMix(output);
    }
  }

  // The recipe's items follow the new quantity; items added by hand stay as typed.
  function changeMakeQuantity(quantity) {
    setMakeQuantity(quantity);
    if (!(quantity > 0) || recipe.length === 0) {
      return;
    }
    const fromRecipe = recipeLines(output, quantity);
    const byId = new Map(fromRecipe.map((line) => [line.productId, line]));
    const listed = new Set(lines.map((line) => line.productId));
    setLines([
      ...lines.map((line) => byId.get(line.productId) ?? line),
      ...fromRecipe.filter((line) => !listed.has(line.productId)),
    ]);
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
    const isNew = !lines.some((line) => line.productId === product.id);
    if (kind === 'single' && isNew && lines.length > 0) {
      return 'One item sends one product. Choose Mix of items to send more.';
    }
    return from === 'warehouse' && product.shopOnly
      ? `${product.name} is kept in the shop only, so send it from the shop.`
      : null;
  }

  async function handleSubmit() {
    const problem =
      linesError(lines) ??
      (output ? null : 'Choose the product to make.') ??
      (kind === 'mix' && !(makeQuantity > 0) ? 'Enter the quantity to make.' : null) ??
      (kind === 'single' && lines.length > 1 ? ONE_ITEM_ONLY : null) ??
      (kind === 'mix' && lines.length < 2
        ? 'A mix needs at least 2 items. Add another, or choose One item.'
        : null) ??
      (overMake ? 'The items add up to more than the quantity to make. Lower them.' : null);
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
        kind,
        ...(kind === 'mix' ? { plannedQuantity: makeQuantity } : {}),
        ...(processor.trim() ? { processor: processor.trim() } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      toast.success(`${processingOrder.processingNumber} was sent for processing.`);
      if (saveRecipe && kind === 'mix') {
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
      <Tabs value={kind} onValueChange={changeKind}>
        <TabsList aria-label="What to make">
          <TabsTrigger value="single">One item</TabsTrigger>
          <TabsTrigger value="mix">Mix of items</TabsTrigger>
        </TabsList>
      </Tabs>
      <p className="-mt-2 text-sm text-muted-foreground">
        {kind === 'single'
          ? 'One product made into another, for example chana daal into besan.'
          : 'Several products mixed into one, for example a masala. By weight or volume, the items cannot come to more than the quantity to make.'}
      </p>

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
      {kind === 'mix' && output && (
        <FormField
          label="Quantity to make"
          hint={
            recipe.length > 0
              ? 'The saved recipe fills the items for this quantity. You can still change them.'
              : limited
                ? 'The items together cannot be more than this. It is kept with the order.'
                : 'It is kept with the order.'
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
        {limited && makeQuantity > 0 && (
          <p
            role={overMake ? 'alert' : undefined}
            className={overMake ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'}
          >
            {overMake
              ? `The items come to ${formatQuantity(used, output.unitType)}, more than the ${formatQuantity(makeQuantity, output.unitType)} to make. Lower them.`
              : `Items ${formatQuantity(used, output.unitType)} of the ${formatQuantity(makeQuantity, output.unitType)} to make.`}
          </p>
        )}
      </div>

      <FormField label="Note (optional)">
        <Input maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} />
      </FormField>

      {kind === 'mix' && can(user, 'catalog') && output && lines.length > 0 && (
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
