import { formatMoney, formatQuantity } from '@/lib/format';

/** What the cashier should do next, per checkout error code. */
export function saleErrorMessage(error, currencyLabel) {
  switch (error.code) {
    case 'PRICE_CHANGED':
      return `Prices changed (the new total is ${formatMoney(error.details?.total ?? 0, currencyLabel)}). The cart now shows the latest prices: check it and complete the sale again.`;
    case 'INSUFFICIENT_STOCK':
      return 'Not enough stock in the shop for the highlighted items. Change or remove them.';
    case 'PRODUCT_UNAVAILABLE':
    case 'UNIT_NOT_FOUND':
      return 'Some items are no longer for sale. Remove the highlighted items.';
    case 'NETWORK_ERROR':
      return 'Could not reach the server. The cart is kept: complete the sale again to retry.';
    default:
      return error.message;
  }
}

/** Per-product problems from the last checkout, keyed by product id, to highlight cart lines. */
export function saleLineIssues(error, productsById) {
  const issues = new Map();
  if (error?.code === 'INSUFFICIENT_STOCK') {
    for (const { productId, available } of error.details ?? []) {
      const unitType = productsById.get(productId)?.unitType ?? 'piece';
      issues.set(productId, `Only ${formatQuantity(available, unitType)} in stock`);
    }
  }
  if (error?.code === 'PRODUCT_UNAVAILABLE' || error?.code === 'UNIT_NOT_FOUND') {
    for (const { productId } of error.details ?? []) {
      issues.set(productId, 'No longer for sale');
    }
  }
  return issues;
}
