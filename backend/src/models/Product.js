const { Schema, model } = require('mongoose');
const { unitPrice } = require('../lib/pricing');
const { CASE_INSENSITIVE } = require('./Category');

/** weight: grams, priced per kg. volume: ml, priced per L. piece: pieces, priced per piece. */
const UNIT_TYPES = Object.freeze(['weight', 'volume', 'piece']);
const MAX_UNITS = 20;
// Extra barcodes per unit, such as an old and a new pack of the same size.
const MAX_EXTRA_BARCODES = 10;
const MAX_SCALE_CODE = 99_999;

/** A sale or receiving size of the product, such as "500 g", a promo barcode or "Box of 8". */
const unitSchema = new Schema({
  label: { type: String, required: true, trim: true, maxlength: 40 },
  quantity: { type: Number, required: true, min: 1 },
  barcode: { type: String, trim: true, default: null },
  // More barcodes that scan as this unit. The main `barcode` stays the one on labels and sales.
  extraBarcodes: { type: [{ type: String, trim: true }], default: [] },
  // null: the price follows the product's sale price.
  priceOverride: { type: Number, min: 0, default: null },
});

const conversionSchema = new Schema(
  {
    toProduct: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    quantity: { type: Number, required: true, min: 1 },
  },
  { _id: false },
);

const recipeItemSchema = new Schema(
  {
    product: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    quantity: { type: Number, required: true, min: 1 },
  },
  { _id: false },
);

/** `[{ productId, quantity }]`: base units of each input per price unit of the product. */
const toPublicRecipe = (recipe = []) =>
  recipe.map(({ product, quantity }) => ({ productId: String(product), quantity }));

const productSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    sku: { type: String, trim: true, maxlength: 40 },
    category: { type: Schema.Types.ObjectId, ref: 'Category', required: true },
    unitType: { type: String, enum: UNIT_TYPES, required: true, immutable: true },
    // Fresh items (meat) are never stored in the warehouse.
    shopOnly: { type: Boolean, default: false },
    // Paisa per kg, per L or per piece.
    salePrice: { type: Number, required: true, min: 0 },
    units: {
      type: [unitSchema],
      validate: {
        validator: (units) => units.length <= MAX_UNITS,
        message: `A product can have at most ${MAX_UNITS} units`,
      },
    },
    // Copy of the unit barcodes, extra ones included: a unique index on `units.barcode` would treat
    // every unit without a barcode as the same null key across products.
    barcodes: { type: [String] },
    // The product number a label scale prints (weight products only).
    scaleCode: { type: Number, min: 1, max: MAX_SCALE_CODE, default: null },
    avgCost: { type: Number, min: 0, default: 0 },
    lastCost: { type: Number, min: 0, default: 0 },
    // Saved conversion recipe: `quantity` base units of `toProduct` per price unit of this one.
    conversion: { type: conversionSchema, default: null },
    // Saved processing recipe: `quantity` base units of each input per price unit of this one.
    processingRecipe: { type: [recipeItemSchema], default: [] },
    isActive: { type: Boolean, default: true },
  },
  // Names sort, and SKUs and barcodes stay unique, regardless of letter case.
  { timestamps: true, collation: CASE_INSENSITIVE },
);

productSchema.index(
  { sku: 1 },
  { unique: true, partialFilterExpression: { sku: { $type: 'string' } }, collation: CASE_INSENSITIVE },
);
productSchema.index(
  { barcodes: 1 },
  {
    unique: true,
    partialFilterExpression: { barcodes: { $type: 'string' } },
    collation: CASE_INSENSITIVE,
  },
);
productSchema.index(
  { scaleCode: 1 },
  { unique: true, partialFilterExpression: { scaleCode: { $type: 'number' } } },
);
productSchema.index({ name: 1, _id: 1 }, { collation: CASE_INSENSITIVE });

/** Every barcode of the units, main and extra, in order. */
const unitBarcodes = (units = []) =>
  units.flatMap((unit) => [unit.barcode, ...(unit.extraBarcodes ?? [])]).filter(Boolean);

productSchema.pre('validate', function syncBarcodes() {
  this.barcodes = unitBarcodes(this.units);
});

/** Manager view. Populate `category` with its name; `stock` comes from stock.service. */
function toPublicProduct(product, { stock, includeCost = false }) {
  return {
    id: String(product._id),
    name: product.name,
    sku: product.sku ?? null,
    category: { id: String(product.category._id), name: product.category.name },
    unitType: product.unitType,
    shopOnly: product.shopOnly,
    salePrice: product.salePrice,
    units: product.units.map((unit) => ({
      id: String(unit._id),
      label: unit.label,
      quantity: unit.quantity,
      barcode: unit.barcode ?? null,
      extraBarcodes: unit.extraBarcodes ?? [],
      priceOverride: unit.priceOverride ?? null,
      price: unitPrice(unit, product),
    })),
    scaleCode: product.scaleCode ?? null,
    ...(includeCost ? { avgCost: product.avgCost, lastCost: product.lastCost } : {}),
    conversion: product.conversion
      ? { toProductId: String(product.conversion.toProduct), quantity: product.conversion.quantity }
      : null,
    processingRecipe: toPublicRecipe(product.processingRecipe),
    isActive: product.isActive,
    stock,
    createdAt: product.createdAt,
    updatedAt: product.updatedAt,
  };
}

/**
 * A product at the till; `includeCost` (the `tillCost` permission) adds its avgCost. Without
 * `stock` it is the details only, which change far less often than the shop stock.
 */
function toCatalogProduct(product, { stock = null, includeCost = false } = {}) {
  return {
    id: String(product._id),
    name: product.name,
    sku: product.sku ?? null,
    categoryId: String(product.category),
    unitType: product.unitType,
    shopOnly: product.shopOnly,
    salePrice: product.salePrice,
    units: product.units.map((unit) => ({
      id: String(unit._id),
      label: unit.label,
      quantity: unit.quantity,
      barcode: unit.barcode ?? null,
      extraBarcodes: unit.extraBarcodes ?? [],
      priceOverride: unit.priceOverride ?? null,
      price: unitPrice(unit, product),
    })),
    scaleCode: product.scaleCode ?? null,
    processingRecipe: toPublicRecipe(product.processingRecipe),
    ...(stock && toCatalogStock(stock)),
    ...(includeCost && { avgCost: product.avgCost }),
  };
}

/** The stock part of a till product. */
function toCatalogStock({ shopQuantity, hasExpiredStock, heldOnline = 0 }) {
  return {
    shopQuantity,
    // Base units of the shop stock held for open online orders (docs/ONLINE-STORE-FLOW.md 4.4).
    heldOnline,
    hasExpiredStock,
  };
}

const Product = model('Product', productSchema);

module.exports = {
  Product,
  UNIT_TYPES,
  MAX_UNITS,
  MAX_EXTRA_BARCODES,
  unitBarcodes,
  MAX_SCALE_CODE,
  toPublicProduct,
  toCatalogProduct,
  toCatalogStock,
};
