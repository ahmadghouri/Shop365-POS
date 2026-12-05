const { Schema, model } = require('mongoose');

// The only allowed `key`: the unique index keeps the collection to one document.
const SETTINGS_KEY = 'app';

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
    updatedAt: settings.updatedAt,
  };
}

const Settings = model('Settings', settingsSchema);

module.exports = { Settings, SETTINGS_KEY, toPublicSettings };
