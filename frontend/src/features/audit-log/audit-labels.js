import { ROLE_LABELS } from '@/features/auth/roles';
import { ADJUSTMENT_REASON_LABELS, LOCATION_LABELS } from '@/features/inventory/inventory-labels';
import { formatTaxRate } from '@/features/purchase-orders/purchase-taxes';
import { PAYMENT_METHOD_LABELS } from '@/features/sales/payment-methods';
import { formatMoney, formatQuantity } from '@/lib/format';

export const ACTION_LABELS = Object.freeze({
  'product.create': 'Product created',
  'product.update': 'Product changed',
  'product.delete': 'Product deleted',
  'category.create': 'Category created',
  'category.update': 'Category changed',
  'stock.adjust': 'Stock adjusted',
  'stock.transfer': 'Stock transferred',
  'stock.count': 'Stock counted',
  'stock.convert': 'Stock converted',
  'processing.create': 'Sent for processing',
  'processing.receive': 'Processing received',
  'processing.cancel': 'Processing cancelled',
  'supplier_return.create': 'Supplier return',
  'purchase_order.receive': 'Order received',
  'supplier_payment.create': 'Supplier paid',
  'supplier_payment.void': 'Supplier payment voided',
  'sale.void': 'Sale voided',
  'sale.return': 'Sale return',
  'sale.offline_price': 'Offline sale at an older price',
  'user.create': 'Staff created',
  'user.update': 'Staff changed',
  'user.role': 'Role changed',
  'user.password': 'Password set',
  'user.permissions': 'Permissions changed',
  'settings.update': 'Settings changed',
  'customer.create': 'Customer created',
  'customer.update': 'Customer changed',
  'customer_payment.create': 'Khata payment',
  'customer_payment.void': 'Khata payment voided',
  'money_account.create': 'Money account created',
  'money_account.update': 'Money account changed',
  'money_in.create': 'Money in',
  'money_transfer.create': 'Money moved',
  'account_entry.void': 'Money entry voided',
  'expense.create': 'Expense added',
  'expense.void': 'Expense voided',
  'cash_count.approve': 'Cash count approved',
  'cash_count.reject': 'Cash count rejected',
  'write_off.create': 'Write-off asked',
  'write_off.approve': 'Write-off approved',
  'write_off.reject': 'Write-off rejected',
  'write_off.cancel': 'Write-off cancelled',
  'write_off.reverse': 'Write-off reversed',
  'online_store.connect': 'Online store connected',
  'online_store.disconnect': 'Online store disconnected',
  'online_store.link': 'Product linked to Shop365',
  'online_store.unlink': 'Product unlinked from Shop365',
  'online_order.accept': 'Online order accepted',
  'online_order.packing': 'Online order packing',
  'online_order.reject': 'Online order rejected',
  'online_order.rider': 'Online order given to a rider',
  'online_order.platform': 'Online order sent to Shop365 riders',
  'online_order.sale': 'Online order recorded as a sale',
  'online_store.money_accounts': 'Online money accounts changed',
});

export const ENTITY_TYPE_LABELS = Object.freeze({
  product: 'Product',
  category: 'Category',
  transfer: 'Transfer',
  stock_count: 'Stock count',
  conversion: 'Conversion',
  processing: 'Processing',
  supplier_return: 'Supplier return',
  purchase_order: 'Purchase order',
  supplier_payment: 'Supplier payment',
  sale: 'Sale',
  user: 'Staff',
  settings: 'Settings',
  customer: 'Customer',
  customer_payment: 'Khata payment',
  money_account: 'Money account',
  account_entry: 'Money entry',
  expense: 'Expense',
  cash_count: 'Cash count',
  write_off: 'Write-off',
  online_store: 'Online store',
  online_order: 'Online order',
});

// Fields stored in paisa.
const MONEY_FIELDS = new Set([
  'salePrice',
  'avgCost',
  'lastCost',
  'amount',
  'refund',
  'receivedTotal',
  'creditLimit',
  'payment',
  'openingBalance',
  'handedOver',
  'total',
]);

const FIELD_LABELS = Object.freeze({
  url: 'Shop365 address',
  keyHint: 'Shop365 key',
  shop365Item: 'Shop365 item',
  onlineSize: 'Size',
  buffer: 'Kept for the shop',
  fixedQuantity: 'Fixed online quantity',
  cancelReason: 'Reject reason',
  invoiceNo: 'Invoice',
  account: 'Money account',
  cash_on_delivery: 'Cash on delivery account',
  jazzcash: 'JazzCash account',
  meezan_bank: 'Meezan Bank account',
  salePrice: 'Price',
  avgCost: 'Average cost',
  lastCost: 'Last cost',
  sku: 'SKU',
  department: 'Department',
  isActive: 'Active',
  'stock.shop': 'Shop stock',
  'stock.warehouse': 'Warehouse stock',
  maxCashierDiscountPercent: 'Max cashier discount %',
  taxes: 'Purchase taxes',
  discount: 'Purchase discount',
  paymentMethod: 'Payment',
});

const VALUE_LABELS = Object.freeze({
  role: ROLE_LABELS,
  location: LOCATION_LABELS,
  paymentMethod: PAYMENT_METHOD_LABELS,
  reason: ADJUSTMENT_REASON_LABELS,
});

/** "supplierPayments" -> "Supplier payments", "stock_count" -> "Stock count". */
export const humanize = (key) => {
  const words = key.replace(/[._]/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** Label of a changed field, e.g. "Price" or "Permission: Supplier payments". */
export function fieldLabel(field) {
  if (field.startsWith('permissions.')) {
    return `Permission: ${humanize(field.slice('permissions.'.length))}`;
  }
  return FIELD_LABELS[field] ?? humanize(field);
}

/** A stored value as text: money in the shop currency, Yes/No, unit labels or role names. */
export function formatValue(field, value, currencyLabel, unitType) {
  if (value === null || value === undefined || value === '') return '-';
  if (unitType) return formatQuantity(value, unitType);
  if (MONEY_FIELDS.has(field)) return formatMoney(value, currencyLabel);
  if (typeof value === 'boolean') {
    const [yes, no] = field.startsWith('permissions.') ? ['On', 'Off'] : ['Yes', 'No'];
    return value ? yes : no;
  }
  if (field === 'units') return value.map((unit) => unit.label).join(', ') || '-';
  if (field === 'expenseCategories') return value.join(', ');
  if (field === 'taxes') {
    return value
      .map((tax) => `${tax.name} ${formatTaxRate(tax, currencyLabel)}: ${formatMoney(tax.amount, currencyLabel)}`)
      .join(', ');
  }
  if (field === 'discount' && value.type) {
    return `${formatTaxRate(value, currencyLabel)}: ${formatMoney(value.amount, currencyLabel)}`;
  }
  if (typeof value === 'object') return JSON.stringify(value);
  return VALUE_LABELS[field]?.[value] ?? String(value);
}

// Actions whose changes are prices keyed by item name: "Daal Mash 500 g: Rs 250 → Rs 240".
const PRICE_ACTIONS = new Set(['sale.offline_price']);

/** "Price: Rs 480 → Rs 500", or "Amount: Rs 1,000" for a value without a previous one. */
export function formatChange({ field, from, to, unitType }, currencyLabel, action) {
  const isPrice = PRICE_ACTIONS.has(action);
  const label = isPrice ? field : fieldLabel(field);
  const format = (value) =>
    isPrice ? formatMoney(value, currencyLabel) : formatValue(field, value, currencyLabel, unitType);
  const next = format(to);
  return from === null || from === undefined
    ? `${label}: ${next}`
    : `${label}: ${format(from)} → ${next}`;
}
