import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { formatQuantity } from '@/lib/format';

/** What selling one short product does: the shop first, then the warehouse, then below zero. */
function describeShortage(shortage, unitType) {
  const { productName, requested, available, warehouseAvailable, shopOnly } = shortage;
  const quantity = (base) => formatQuantity(base, unitType);
  const fromShop = Math.min(requested, Math.max(available, 0));
  const rest = requested - fromShop;

  if (shopOnly) {
    return {
      belowZero: true,
      text: `${productName}: only ${quantity(fromShop)} in the shop (kept in the shop only). The shop stock goes to ${quantity(available - requested)}.`,
    };
  }
  if (warehouseAvailable >= rest) {
    return {
      belowZero: false,
      text: `${productName}: ${quantity(fromShop)} from the shop, ${quantity(rest)} from the warehouse.`,
    };
  }
  return {
    belowZero: true,
    text: `${productName}: ${quantity(fromShop)} from the shop, ${quantity(rest)} from the warehouse, which has only ${quantity(Math.max(warehouseAvailable, 0))}. The warehouse stock goes to ${quantity(warehouseAvailable - rest)}.`,
  };
}

/**
 * Asks before a sale takes stock the shop does not have: the rest comes from the warehouse, and
 * below zero when that is short too. `shortages` are the INSUFFICIENT_STOCK details of the sale.
 * `onClose` runs after Cancel and after the confirm button alike.
 */
export function ShortStockDialog({ shortages, productsById, onConfirm, onClose, onCloseAutoFocus }) {
  const rows = shortages.map((shortage) => ({
    productId: shortage.productId,
    ...describeShortage(shortage, productsById.get(shortage.productId)?.unitType ?? 'piece'),
  }));
  const belowZero = rows.some((row) => row.belowZero);

  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {belowZero ? 'Not enough stock, even in the warehouse' : 'Take from the warehouse?'}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {belowZero
              ? 'Selling anyway takes the stock below zero (minus). The next stock that comes in (purchase order, transfer or adjustment) fills the minus first.'
              : 'The shop does not have enough. The rest comes from the warehouse stock.'}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <ul className="grid gap-2 text-sm">
          {rows.map((row) => (
            <li
              key={row.productId}
              className={row.belowZero ? 'font-medium text-destructive' : undefined}
            >
              {row.text}
            </li>
          ))}
        </ul>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>
            {belowZero ? 'Sell anyway' : 'Take from warehouse'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
