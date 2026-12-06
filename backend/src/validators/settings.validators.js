const { z } = require('zod');

/** Canonical time zone name ("asia/karachi" -> "Asia/Karachi"), or null when `Intl` does not know it. */
function resolveTimeZone(timeZone) {
  try {
    return new Intl.DateTimeFormat(undefined, { timeZone }).resolvedOptions().timeZone;
  } catch {
    return null;
  }
}

const text = (label, max) =>
  z
    .string({ error: `${label} must be text` })
    .trim()
    .max(max, `${label} must be at most ${max} characters`);

const timezone = z
  .string({ error: 'Time zone must be text' })
  .trim()
  .refine((value) => resolveTimeZone(value) !== null, {
    message: 'Enter a valid time zone, for example Asia/Karachi',
  })
  .transform(resolveTimeZone);

const maxCashierDiscountPercent = z
  .number({ error: 'Discount limit must be a number' })
  .int('Discount limit must be a whole number')
  .min(0, 'Discount limit cannot be negative')
  .max(100, 'Discount limit cannot be more than 100');

// Prefix 20 is left to the in-store barcodes the app generates.
const scaleBarcode = z
  .object({
    enabled: z.boolean({ error: 'Scale barcodes on or off must be true or false' }),
    prefix: z
      .string({ error: 'Scale prefix must be text' })
      .regex(/^2[1-9]$/, 'Scale prefix must be 2 digits from 21 to 29'),
    codeDigits: z
      .int('Product code digits must be a whole number')
      .min(4, 'Product code digits must be 4, 5 or 6')
      .max(6, 'Product code digits must be 4, 5 or 6'),
    valueType: z.enum(['weight'], { error: 'Scale labels can only hold a weight' }).default('weight'),
  })
  .strict();

const updateSettingsBody = z
  .object({
    shopName: text('Shop name', 80).min(1, 'Shop name is required').optional(),
    address: text('Address', 200).optional(),
    phone: text('Phone', 30).optional(),
    currencyLabel: text('Currency label', 8).min(1, 'Currency label is required').optional(),
    timezone: timezone.optional(),
    receiptFooter: text('Receipt footer', 200).optional(),
    maxCashierDiscountPercent: maxCashierDiscountPercent.optional(),
    scaleBarcode: scaleBarcode.optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Provide at least one setting to change',
  });

module.exports = { updateSettingsBody };
