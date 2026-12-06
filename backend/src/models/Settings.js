const { Schema, model } = require('mongoose');

// The only allowed `key`: the unique index keeps the collection to one document.
const SETTINGS_KEY = 'app';

// Scale labels: prefix + product scale code (`codeDigits`) + grams + EAN-13 check digit.
const SCALE_BARCODE_DEFAULTS = Object.freeze({
  enabled: false,
  prefix: '27',
  codeDigits: 5,
  valueType: 'weight',
});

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
    maxCashierDiscountPercent: { type: Number, min: 0, max: 100, default: 0 },
    scaleBarcode: {
      enabled: { type: Boolean, default: SCALE_BARCODE_DEFAULTS.enabled },
      prefix: { type: String, match: /^2[1-9]$/, default: SCALE_BARCODE_DEFAULTS.prefix },
      codeDigits: { type: Number, min: 4, max: 6, default: SCALE_BARCODE_DEFAULTS.codeDigits },
      valueType: { type: String, enum: ['weight'], default: SCALE_BARCODE_DEFAULTS.valueType },
    },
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
    maxCashierDiscountPercent: settings.maxCashierDiscountPercent,
    // Documents saved before scale barcodes existed have no `scaleBarcode`.
    scaleBarcode: { ...SCALE_BARCODE_DEFAULTS, ...settings.scaleBarcode },
    updatedAt: settings.updatedAt,
  };
}

const Settings = model('Settings', settingsSchema);

module.exports = { Settings, SETTINGS_KEY, toPublicSettings };
