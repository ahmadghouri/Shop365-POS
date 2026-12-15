import { formatQuantity } from '@/lib/format';
import { lineLabel } from './product-labels';

/** The product (or pack) of an error detail, named from the lines, with its stock when short. */
function describeProduct({ productId, unitId, productName, available, location }, lines) {
  const line = lines.find(
    (item) => item.productId === productId && (!unitId || item.unitId === unitId),
  );
  const name = line ? lineLabel(line) : (productName ?? 'an item');
  return available === undefined || !line
    ? name
    : `${name} (only ${formatQuantity(available, line.unitType)} in the ${location})`;
}

/**
 * An API error about product lines as a message that names the products to change.
 * `lines` are in the order they were sent, so `items.N.*` validation fields point at them.
 */
export function lineErrorMessage(error, lines) {
  const details = Array.isArray(error.details) ? error.details : [];
  if (error.code === 'VALIDATION_ERROR' && details.length > 0) {
    return details
      .map(({ field, message }) => {
        const [root, index] = field.split('.');
        const line = root === 'items' ? lines[index] : undefined;
        return line ? `${lineLabel(line)}: ${message}.` : `${message}.`;
      })
      .join(' ');
  }
  const products = details.filter((detail) => detail.productId);
  if (products.length === 0) {
    return error.message;
  }
  const names = products.map((detail) => describeProduct(detail, lines));
  return `${error.message}: ${names.join(', ')}.`;
}

/** The server's message for field `key` of line `index` (`items.N.key`), if it sent one. */
export function lineFieldError(error, index, key) {
  const details = Array.isArray(error?.details) ? error.details : [];
  return details.find((detail) => detail.field === `items.${index}.${key}`)?.message;
}
