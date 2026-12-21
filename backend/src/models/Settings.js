const { Schema, model } = require('mongoose');
const { PAYMENT_METHODS } = require('./Sale');

// The only allowed `key`: the unique index keeps the collection to one document.
const SETTINGS_KEY = 'app';

// Scale labels: prefix + product scale code (`codeDigits`) + grams + EAN-13 check digit.
const SCALE_BARCODE_DEFAULTS = Object.freeze({
  enabled: false,
  prefix: '27',
  codeDigits: 5,
  valueType: 'weight',
});

const DEFAULT_EXPENSE_CATEGORIES = Object.freeze([
  'Office',
  'Staff',
  'Rent',
  'Electricity and bills',
  'Transport',
  'Other',
]);

// Automatic reorder drafts order the last 30 days' sales plus this percent.
const DEFAULT_REORDER_EXTRA_PERCENT = 20;

/** Shop-wide settings, stored as a single document created with defaults on first read. */
const settingsSchema = new Schema(
  {
    key: { type: String, enum: [SETTINGS_KEY], required: true, unique: true },
    shopName: { type: String, required: true, trim: true, maxlength: 80, default: 'My Grocery' },
    address: { type: String, trim: true, maxlength: 200, default: '' },
    phone: { type: String, trim: true, maxlength: 30, default: '' },
    currencyLabel: { type: String, required: true, trim: true, maxlength: 8, default: 'Rs' },
    timezone: { type: String, required: true, default: 'Asia/Karachi' },
    receiptFooter: { type: String, trim: true, maxlength: 200, default: 'Thank you for shopping!' },
    // Terms and conditions on every receipt, one per line; empty prints none.
    receiptTerms: { type: String, trim: true, maxlength: 600, default: '' },
    maxCashierDiscountPercent: { type: Number, min: 0, max: 100, default: 0 },
    reorderExtraPercent: { type: Number, min: 0, max: 200, default: DEFAULT_REORDER_EXTRA_PERCENT },
    scaleBarcode: {
      enabled: { type: Boolean, default: SCALE_BARCODE_DEFAULTS.enabled },
      prefix: { type: String, match: /^2[1-9]$/, default: SCALE_BARCODE_DEFAULTS.prefix },
      codeDigits: { type: Number, min: 4, max: 6, default: SCALE_BARCODE_DEFAULTS.codeDigits },
      valueType: { type: String, enum: ['weight'], default: SCALE_BARCODE_DEFAULTS.valueType },
    },
    // Expenses store the category text, so a rename or removal here leaves them as they were.
    expenseCategories: {
      type: [{ type: String, trim: true, maxlength: 40 }],
      default: () => [...DEFAULT_EXPENSE_CATEGORIES],
    },
    // The money account each payment method's sales go into when a cashier closes; null: none.
    salesAccounts: Object.fromEntries(
      PAYMENT_METHODS.map((method) => [
        method,
        { type: Schema.Types.ObjectId, ref: 'MoneyAccount', default: null },
      ]),
    ),
  },
  { timestamps: true },
);

function toPublicSettings(settings) {
  return {
    shopName: settings.shopName,
    address: settings.address,
    phone: settings.phone,
    currencyLabel: settings.currencyLabel,
    timezone: settings.timezone,
    receiptFooter: settings.receiptFooter,
    // Documents saved before receipt terms existed have none.
    receiptTerms: settings.receiptTerms ?? '',
    maxCashierDiscountPercent: settings.maxCashierDiscountPercent,
    // Documents saved before the reorder percent existed have none.
    reorderExtraPercent: settings.reorderExtraPercent ?? DEFAULT_REORDER_EXTRA_PERCENT,
    // Documents saved before scale barcodes existed have no `scaleBarcode`.
    scaleBarcode: { ...SCALE_BARCODE_DEFAULTS, ...settings.scaleBarcode },
    // Documents saved before expenses existed have no categories.
    expenseCategories: settings.expenseCategories ?? [...DEFAULT_EXPENSE_CATEGORIES],
    salesAccounts: Object.fromEntries(
      PAYMENT_METHODS.map((method) => {
        const accountId = settings.salesAccounts?.[method];
        return [method, accountId ? String(accountId) : null];
      }),
    ),
    updatedAt: settings.updatedAt,
  };
}

const Settings = model('Settings', settingsSchema);

module.exports = { Settings, SETTINGS_KEY, toPublicSettings };
