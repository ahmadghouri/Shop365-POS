import { Barcode, Plus, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { FormField } from '@/components/form/FormField';
import { MoneyInput } from '@/components/form/MoneyInput';
import { QuantityInput } from '@/components/form/QuantityInput';
import { formatMoney } from '@/lib/format';
import { lineTotal } from '@/lib/pricing';
import { toUnitDraft } from './form-rows';
import { useGenerateBarcode } from './use-products';

/** Same limits as the backend `MAX_UNITS` and `MAX_EXTRA_BARCODES`. */
const MAX_UNITS = 20;
const MAX_EXTRA_BARCODES = 10;

const PRESETS = Object.freeze({
  weight: [
    { label: '250 g', quantity: 250 },
    { label: '500 g', quantity: 500 },
    { label: '1 kg', quantity: 1000 },
  ],
  volume: [
    { label: '250 ml', quantity: 250 },
    { label: '500 ml', quantity: 500 },
    { label: '1 L', quantity: 1000 },
  ],
  piece: [],
});

/**
 * More barcodes that scan as this unit, such as an old and a new pack. Labels keep the main one.
 */
function ExtraBarcodes({ unitName, codes, errorFor, onChange }) {
  const isFull = codes.length >= MAX_EXTRA_BARCODES;
  const listError = errorFor('extraBarcodes');

  return (
    <div className="grid gap-2 sm:col-span-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-auto text-sm font-medium">Extra barcodes</span>
        <Button
          type="button"
          variant="link"
          size="sm"
          className="h-auto p-0"
          disabled={isFull}
          onClick={() => onChange([...codes, ''])}
        >
          <Plus aria-hidden="true" />
          Add extra barcode
        </Button>
      </div>
      {codes.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          None. Add one when another pack of the same size has a different barcode.
        </p>
      ) : (
        codes.map((code, position) => {
          const error = errorFor(`extraBarcodes.${position}`);
          const name = `extra barcode ${position + 1} of ${unitName}`;
          return (
            <div key={position} className="grid gap-1">
              <div className="flex gap-2">
                <Input
                  maxLength={32}
                  autoComplete="off"
                  placeholder="Scan or type"
                  aria-label={`Extra barcode ${position + 1} of ${unitName}`}
                  aria-invalid={error ? true : undefined}
                  value={code}
                  onChange={(event) =>
                    onChange(codes.map((item, at) => (at === position ? event.target.value : item)))
                  }
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove ${name}`}
                  onClick={() => onChange(codes.filter((_, at) => at !== position))}
                >
                  <X aria-hidden="true" />
                </Button>
              </div>
              {error && <p className="text-sm text-destructive">{error}</p>}
            </div>
          );
        })
      )}
      {listError && <p className="text-sm text-destructive">{listError}</p>}
    </div>
  );
}

function UnitRow({ unit, index, unitType, salePrice, currencyLabel, errors, onChange, onRemove }) {
  const generateBarcode = useGenerateBarcode();
  const autoPrice =
    salePrice !== null && unit.quantity > 0 ? lineTotal(unit.quantity, salePrice, unitType) : null;
  const errorFor = (field) => errors[`units.${index}.${field}`];

  async function handleGenerate() {
    try {
      onChange({ barcode: await generateBarcode.mutateAsync() });
    } catch (error) {
      toast.error(error.message);
    }
  }

  return (
    <fieldset className="grid items-start gap-3 rounded-md border p-3 sm:grid-cols-2">
      <legend className="sr-only">Unit {index + 1}</legend>
      <FormField label="Label" error={errorFor('label')}>
        <Input
          maxLength={40}
          placeholder="500 g, Box of 8, Promo"
          value={unit.label}
          onChange={(event) => onChange({ label: event.target.value })}
        />
      </FormField>
      <FormField label="Contains" error={errorFor('quantity')}>
        <QuantityInput
          unitType={unitType}
          value={unit.quantity}
          onChange={(quantity) => onChange({ quantity })}
        />
      </FormField>
      <FormField
        label="Barcode"
        error={errorFor('barcode')}
        labelAction={
          <Button
            type="button"
            variant="link"
            size="sm"
            className="h-auto p-0"
            disabled={generateBarcode.isPending}
            onClick={handleGenerate}
          >
            <Barcode aria-hidden="true" />
            Generate
          </Button>
        }
      >
        <Input
          maxLength={32}
          autoComplete="off"
          placeholder="Scan or generate"
          value={unit.barcode}
          onChange={(event) => onChange({ barcode: event.target.value })}
        />
      </FormField>
      <FormField
        label="Price"
        error={errorFor('priceOverride')}
        hint={
          unit.priceOverride === null || autoPrice === null
            ? 'Empty: follows the sale price.'
            : `Fixed price. Auto would be ${formatMoney(autoPrice, currencyLabel)}.`
        }
        labelAction={
          unit.priceOverride !== null && (
            <Button
              type="button"
              variant="link"
              size="sm"
              className="h-auto p-0"
              onClick={() => onChange({ priceOverride: null })}
            >
              Use auto price
            </Button>
          )
        }
      >
        <MoneyInput
          currencyLabel={currencyLabel}
          placeholder={
            autoPrice === null ? 'Auto' : `Auto: ${formatMoney(autoPrice, currencyLabel)}`
          }
          value={unit.priceOverride}
          onChange={(priceOverride) => onChange({ priceOverride })}
        />
      </FormField>
      <ExtraBarcodes
        unitName={unit.label || `unit ${index + 1}`}
        codes={unit.extraBarcodes}
        errorFor={errorFor}
        onChange={(extraBarcodes) => onChange({ extraBarcodes })}
      />
      <div className="sm:col-span-2">
        <Button type="button" variant="ghost" size="sm" onClick={onRemove}>
          <Trash2 aria-hidden="true" />
          Remove unit {unit.label || index + 1}
        </Button>
      </div>
    </fieldset>
  );
}

/**
 * Sale units of one product (250 g, Box of 8, a promo barcode). A unit without a fixed price
 * costs its quantity at the sale price; all units share the product's stock.
 * `onChange` gets an updater of the current list, so a late barcode response keeps other edits.
 */
export function UnitsEditor({ units, onChange, unitType, salePrice, currencyLabel, errors }) {
  const labels = new Set(units.map((unit) => unit.label.trim().toLowerCase()));
  const presets = PRESETS[unitType].filter((preset) => !labels.has(preset.label.toLowerCase()));
  const isFull = units.length >= MAX_UNITS;

  function add(unit) {
    onChange((current) => [...current, toUnitDraft(unit)]);
  }

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="mr-auto text-sm font-medium">Sale units and barcodes</h3>
        {presets.map((preset) => (
          <Button
            key={preset.label}
            type="button"
            variant="outline"
            size="sm"
            disabled={isFull}
            onClick={() => add(preset)}
          >
            <Plus aria-hidden="true" />
            {preset.label}
          </Button>
        ))}
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={isFull}
          onClick={() => add(unitType === 'piece' ? { quantity: 1 } : {})}
        >
          <Plus aria-hidden="true" />
          Add unit
        </Button>
      </div>
      {units.length === 0 && (
        <p className="text-sm text-muted-foreground">
          No units yet. Add one for each size or barcode you sell. Saved without any barcode, the product gets one by itself.
        </p>
      )}
      {units.map((unit, index) => (
        <UnitRow
          key={unit.key}
          unit={unit}
          index={index}
          unitType={unitType}
          salePrice={salePrice}
          currencyLabel={currencyLabel}
          errors={errors}
          onChange={(changes) =>
            onChange((current) =>
              current.map((item) => (item.key === unit.key ? { ...item, ...changes } : item)),
            )
          }
          onRemove={() => onChange((current) => current.filter((item) => item.key !== unit.key))}
        />
      ))}
    </div>
  );
}
