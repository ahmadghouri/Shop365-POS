const { z } = require('zod');
const { UNIT_TYPES, MAX_UNITS, MAX_EXTRA_BARCODES, MAX_SCALE_CODE } = require('../models/Product');
const { RECEIPT_NUMBER_PATTERN } = require('../models/Sale');
const { LOCATIONS } = require('../models/Stock');
const { objectId, paginationQuery, unitCostField } = require('./common.validators');

const MAX_PRICE = 10_000_000;
const MAX_QUANTITY = 1_000_000;
const MAX_PRICE_CHANGE_ITEMS = 200;
const BARCODE_PATTERN = /^[A-Za-z0-9-]{4,32}$/;

const text = (label, max) =>
  z
    .string({ error: `${label} is required` })
    .trim()
    .min(1, `${label} is required`)
    .max(max, `${label} must be at most ${max} characters`);

const money = (label) =>
  z
    .int(`${label} must be in whole paisa`)
    .min(0, `${label} cannot be negative`)
    .max(MAX_PRICE, `${label} is too large`);

const threshold = z
  .int('Threshold must be a whole number')
  .min(0, 'Threshold cannot be negative')
  .max(MAX_QUANTITY, 'Threshold is too large');

const isActive = z.boolean({ error: 'isActive must be true or false' });
const shopOnly = z.boolean({ error: 'shopOnly must be true or false' });

const barcode = z
  .string({ error: 'Barcode must be text' })
  .trim()
  .regex(BARCODE_PATTERN, 'Barcode must be 4 to 32 letters, digits or dashes')
  .refine(
    (code) => !RECEIPT_NUMBER_PATTERN.test(code),
    'Barcodes starting with INV- or OFF- are kept for receipt numbers',
  );

const unitFields = {
  label: text('Label', 40),
  quantity: z
    .int('Quantity must be a whole number')
    .min(1, 'Quantity must be at least 1')
    .max(MAX_QUANTITY, 'Quantity is too large'),
  barcode: barcode.nullable().default(null),
  // More barcodes that scan as this unit; the main barcode stays the one on labels.
  extraBarcodes: z
    .array(barcode, { error: 'Extra barcodes must be a list' })
    .max(MAX_EXTRA_BARCODES, `A unit can have at most ${MAX_EXTRA_BARCODES} extra barcodes`)
    .default([]),
  // null: the price follows the sale price.
  priceOverride: money('Price').nullable().default(null),
};

/** Extra barcodes need a main barcode, which stays the one printed on labels. */
const extraNeedsMain = (unit, ctx) => {
  if (unit.extraBarcodes.length > 0 && !unit.barcode) {
    ctx.addIssue({
      code: 'custom',
      message: 'Add the main barcode before extra ones',
      path: ['barcode'],
    });
  }
};

/** Flags every unit whose `key` repeats an earlier unit's value, ignoring letter case. */
const uniqueAcrossUnits = (key, message) => (units, ctx) => {
  const seen = new Set();
  units.forEach((unit, index) => {
    if (unit[key] === undefined) {
      return;
    }
    const value = unit[key].toLowerCase();
    if (seen.has(value)) {
      ctx.addIssue({ code: 'custom', message, path: [index, key] });
    }
    seen.add(value);
  });
};

const unitList = (unit) =>
  z
    .array(unit, { error: 'Units must be a list' })
    .max(MAX_UNITS, `A product can have at most ${MAX_UNITS} units`)
    .superRefine(uniqueAcrossUnits('label', 'Each unit needs a different label'));

const newUnits = unitList(z.object(unitFields).strict().superRefine(extraNeedsMain));

// `id` keeps an existing unit (sales and labels refer to it); units without one are new.
const editedUnits = unitList(
  z
    .object({ id: objectId('unit id').optional(), ...unitFields })
    .strict()
    .superRefine(extraNeedsMain),
).superRefine(uniqueAcrossUnits('id', 'A unit can be listed only once'));

const lowStockThreshold = z
  .object(Object.fromEntries(LOCATIONS.map((location) => [location, threshold.optional()])))
  .strict();

const editableFields = {
  name: text('Name', 120),
  sku: text('SKU', 40).nullable(),
  categoryId: objectId('category id'),
  shopOnly,
  salePrice: money('Sale price'),
  avgCost: unitCostField('Average cost'),
  lowStockThreshold,
  isActive,
  scaleCode: z
    .int('Scale code must be a whole number')
    .min(1, 'Scale code must be from 1 to 99999')
    .max(MAX_SCALE_CODE, 'Scale code must be from 1 to 99999')
    .nullable(),
};

const listProductsQuery = paginationQuery
  .extend({
    search: z.string().trim().max(100).optional(),
    categoryId: objectId('category id').optional(),
    unitType: z.enum(UNIT_TYPES).optional(),
    status: z.enum(['active', 'inactive', 'all']).default('active'),
    lowStock: z.enum(LOCATIONS).optional(),
  })
  .strict();

const productIdParams = z.object({ productId: objectId('product id') });

const createProductBody = z
  .object({
    ...editableFields,
    sku: editableFields.sku.optional(),
    unitType: z.enum(UNIT_TYPES, { error: `Unit type must be one of: ${UNIT_TYPES.join(', ')}` }),
    shopOnly: shopOnly.optional(),
    units: newUnits.default([]),
    avgCost: editableFields.avgCost.optional(),
    lowStockThreshold: lowStockThreshold.optional(),
    isActive: isActive.optional(),
    scaleCode: editableFields.scaleCode.optional(),
  })
  .strict();

// Conversion recipe: base units of `toProductId` per price unit of this product; null removes it.
const conversion = z
  .object({
    toProductId: objectId('product id'),
    quantity: z
      .int('Quantity must be a whole number')
      .min(1, 'Quantity must be at least 1')
      .max(MAX_QUANTITY, 'Quantity is too large'),
  })
  .strict()
  .transform(({ toProductId, quantity }) => ({ toProduct: toProductId, quantity }))
  .nullable();

const MAX_RECIPE_ITEMS = 50;

// Processing recipe: base units of each input per price unit of this product; [] removes it.
const processingRecipe = z
  .array(
    z
      .object({
        productId: objectId('product id'),
        quantity: z
          .int('Quantity must be a whole number')
          .min(1, 'Quantity must be at least 1')
          .max(MAX_QUANTITY, 'Quantity is too large'),
      })
      .strict()
      .transform(({ productId, quantity }) => ({ product: productId, quantity })),
    { error: 'The recipe must be a list' },
  )
  .max(MAX_RECIPE_ITEMS, `At most ${MAX_RECIPE_ITEMS} products in a recipe`)
  .refine((items) => new Set(items.map((item) => item.product)).size === items.length, {
    message: 'Each product can appear only once',
  });

// `unitType` is not accepted: it is fixed when the product is created.
const updateProductBody = z
  .object({ ...editableFields, units: editedUnits, conversion, processingRecipe })
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Provide at least one field to change',
  });

const priceChangeItem = z
  .object({
    productId: objectId('product id'),
    // Missing or null: the product's own sale price.
    unitId: objectId('unit id').nullable().default(null),
    price: money('Price').min(1, 'Price must be at least 1 paisa'),
    // The current price the page showed.
    expectedPrice: money('Expected price'),
  })
  .strict();

const createPriceChangeBody = z
  .object({
    clientRequestId: z.uuid('Invalid request id'),
    items: z
      .array(priceChangeItem, { error: 'Items are required' })
      .min(1, 'Add at least one price')
      .max(MAX_PRICE_CHANGE_ITEMS, `At most ${MAX_PRICE_CHANGE_ITEMS} prices per change`)
      .superRefine((items, ctx) => {
        const seen = new Set();
        items.forEach((item, index) => {
          const key = `${item.productId}:${item.unitId ?? ''}`;
          if (seen.has(key)) {
            ctx.addIssue({ code: 'custom', message: 'This price is listed twice', path: [index] });
          }
          seen.add(key);
        });
      }),
  })
  .strict();

module.exports = {
  listProductsQuery,
  productIdParams,
  createProductBody,
  updateProductBody,
  createPriceChangeBody,
};
