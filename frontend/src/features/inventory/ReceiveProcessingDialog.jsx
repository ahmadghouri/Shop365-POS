import { useState } from 'react';
import { toast } from 'sonner';
import { Input } from '@/components/ui/input';
import { FormDialog } from '@/components/FormDialog';
import { FilterSelect } from '@/components/data-table/FilterSelect';
import { DatePicker } from '@/components/form/DatePicker';
import { FormField } from '@/components/form/FormField';
import { MoneyInput } from '@/components/form/MoneyInput';
import { QuantityInput } from '@/components/form/QuantityInput';
import { useAuth } from '@/features/auth/auth-context';
import { can } from '@/features/auth/roles';
import { AccountSelect } from '@/features/money-accounts/AccountSelect';
import { formatRate } from '@/features/pos/pos-format';
import { usePosCatalog } from '@/features/pos/use-pos';
import { lineErrorMessage } from '@/features/products/line-errors';
import { useSettings } from '@/features/settings/use-settings';
import { formatMoney, formatQuantity } from '@/lib/format';
import { mulDivRound, PRICE_UNIT_SIZE } from '@/lib/pricing';
import { createRequestId } from '@/lib/request-id';
import { LOCATION_LABELS } from './inventory-labels';
import { itemsText, kaatText, totalIn } from './processing-format';
import { useReceiveProcessing } from './use-inventory';

/** Same range as the backend and the price change page, in paisa. */
const MIN_PRICE = 1;
const MAX_PRICE = 10_000_000;

/** Margin as a % of the price, one decimal, like the margins report. */
const marginPercent = (margin, price) => Math.round((margin * 1000) / price) / 10;

/**
 * Receives what came back from processing: its stock goes in at the cost of what was sent plus
 * the mill's charge, and its sale price can change at once. Mounted only while open.
 */
export function ReceiveProcessingDialog({ order, onClose }) {
  const { user } = useAuth();
  const { data: settings } = useSettings();
  const currencyLabel = settings?.currencyLabel;
  const catalog = usePosCatalog();
  const receiveProcessing = useReceiveProcessing();
  // One id per opening, so a retried request is not applied twice.
  const [clientRequestId] = useState(createRequestId);
  const [receivedQuantity, setReceivedQuantity] = useState(null);
  const [toLocation, setToLocation] = useState(order.fromLocation);
  const [processingCost, setProcessingCost] = useState(null);
  const [accountId, setAccountId] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [salePrice, setSalePrice] = useState(null);
  const [note, setNote] = useState('');
  const [message, setMessage] = useState(null);

  const { output } = order;
  const from = LOCATION_LABELS[order.fromLocation].toLowerCase();
  const product = catalog.data?.find((item) => item.id === output.productId);
  const location = product?.shopOnly ? 'shop' : toLocation;
  const locations = product?.shopOnly ? ['shop'] : Object.keys(LOCATION_LABELS);
  const charge = processingCost ?? 0;
  const sent = totalIn(order.inputs, output.unitType);
  const kaat = sent !== null && receivedQuantity !== null ? sent - receivedQuantity : null;
  const rate = (paisa) => formatRate(paisa, output.unitType, currencyLabel);
  // `inputValue` is only sent to users who may see cost.
  const showCost = can(user, 'reports') && order.inputValue !== undefined;
  const totalCost = showCost ? order.inputValue + charge : null;
  const unitCost =
    totalCost !== null && receivedQuantity > 0
      ? mulDivRound(totalCost, PRICE_UNIT_SIZE[output.unitType], receivedQuantity)
      : null;
  const price = salePrice ?? product?.salePrice;

  // Kaat and the received quantity are one number seen two ways: typing either fills the other.
  const changeKaat = (typed) => setReceivedQuantity(typed === null ? null : sent - typed);

  async function handleSubmit() {
    if (!(receivedQuantity > 0)) {
      setMessage(
        receivedQuantity === null
          ? `Enter the quantity of ${output.productName} that came back.`
          : `Kaat must be less than the ${formatQuantity(sent, output.unitType)} sent.`,
      );
      return;
    }
    if (salePrice !== null && (salePrice < MIN_PRICE || salePrice > MAX_PRICE)) {
      setMessage(
        `Enter a sale price from ${formatMoney(MIN_PRICE, currencyLabel)} to ${formatMoney(MAX_PRICE, currencyLabel)}.`,
      );
      return;
    }
    setMessage(null);

    try {
      await receiveProcessing.mutateAsync({
        processingId: order.id,
        clientRequestId,
        receivedQuantity,
        toLocation: location,
        ...(charge > 0 ? { processingCost: charge } : {}),
        ...(charge > 0 && accountId ? { accountId } : {}),
        ...(expiryDate ? { expiryDate } : {}),
        ...(salePrice !== null ? { salePrice } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      toast.success(`${order.processingNumber} was received into stock.`);
      onClose();
    } catch (error) {
      setMessage(lineErrorMessage(error, [output]));
    }
  }

  return (
    <FormDialog
      open
      onOpenChange={onClose}
      title={`Receive ${order.processingNumber}`}
      description={`Sent from the ${from}: ${itemsText(order.inputs)}. Made into ${output.productName}.`}
      submitLabel="Receive"
      pendingLabel="Receiving..."
      pending={receiveProcessing.isPending}
      error={message}
      onSubmit={handleSubmit}
      className="sm:max-w-xl"
    >
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <FormField
          label="Received quantity"
          hint={
            [
              order.plannedQuantity &&
                `To make: ${formatQuantity(order.plannedQuantity, output.unitType)}`,
              kaat < 0 && `Extra weight ${kaatText(kaat, sent, output.unitType)}`,
            ]
              .filter(Boolean)
              .join('. ') || null
          }
        >
          <QuantityInput
            unitType={output.unitType}
            value={receivedQuantity}
            onChange={setReceivedQuantity}
          />
        </FormField>
        {/* Only when every item sent is in the output's unit type, so the kaat is a quantity of it. */}
        {sent !== null && (
          <FormField
            label="Kaat"
            hint={
              kaat > 0
                ? `${kaatText(kaat, sent, output.unitType)} of the ${formatQuantity(sent, output.unitType)} sent`
                : `Weight lost at the mill, out of the ${formatQuantity(sent, output.unitType)} sent.`
            }
          >
            <QuantityInput
              unitType={output.unitType}
              value={kaat !== null && kaat >= 0 ? kaat : null}
              onChange={changeKaat}
            />
          </FormField>
        )}
        <FormField label="To">
          <FilterSelect
            label="To"
            value={location}
            options={locations.map((place) => ({ value: place, label: LOCATION_LABELS[place] }))}
            onChange={setToLocation}
            className="w-full"
          />
        </FormField>
        <FormField label="Processing charge (optional)" hint="What the mill charged.">
          <MoneyInput
            currencyLabel={currencyLabel}
            value={processingCost}
            onChange={setProcessingCost}
          />
        </FormField>
        {can(user, 'accounts') && charge > 0 && (
          <FormField label="Paid from">
            <AccountSelect
              className="w-full"
              allLabel="Not paid from an account"
              value={accountId}
              onChange={setAccountId}
            />
          </FormField>
        )}
        <FormField label="Expiry date (optional)">
          <DatePicker value={expiryDate} onChange={setExpiryDate} />
        </FormField>
        {can(user, 'catalog') && (
          <FormField
            label="New sale price (optional)"
            hint={[product && `Now ${rate(product.salePrice)}.`, 'Leave empty to keep it.']
              .filter(Boolean)
              .join(' ')}
          >
            <MoneyInput currencyLabel={currencyLabel} value={salePrice} onChange={setSalePrice} />
          </FormField>
        )}
      </div>

      {showCost && (
        <dl className="grid gap-1 rounded-md border p-3 text-sm" aria-label="Cost preview">
          <div className="flex justify-between gap-2">
            <dt className="text-muted-foreground">Value sent</dt>
            <dd className="tabular-nums">{formatMoney(order.inputValue, currencyLabel)}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-muted-foreground">Processing charge</dt>
            <dd className="tabular-nums">{formatMoney(charge, currencyLabel)}</dd>
          </div>
          <div className="flex justify-between gap-2 font-medium">
            <dt>Total cost</dt>
            <dd className="tabular-nums">{formatMoney(totalCost, currencyLabel)}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-muted-foreground">Cost of {output.productName}</dt>
            <dd className="tabular-nums">{unitCost === null ? '-' : rate(unitCost)}</dd>
          </div>
          {unitCost !== null && price > 0 && (
            <div className="flex justify-between gap-2">
              <dt className="text-muted-foreground">Margin at {rate(price)}</dt>
              <dd className="tabular-nums">
                {rate(price - unitCost)} ({marginPercent(price - unitCost, price)}%)
              </dd>
            </div>
          )}
        </dl>
      )}

      <FormField label="Note (optional)">
        <Input maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} />
      </FormField>
    </FormDialog>
  );
}
