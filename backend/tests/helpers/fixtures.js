const { Category } = require('../../src/models/Category');
const { Product } = require('../../src/models/Product');
const { Stock, LOCATIONS } = require('../../src/models/Stock');
const { Supplier } = require('../../src/models/Supplier');

// Sale sizes of the default weight product (quantities in grams).
const DAAL_UNITS = Object.freeze([
  { label: '250 g', quantity: 250 },
  { label: '500 g', quantity: 500 },
  { label: '1 kg', quantity: 1000 },
]);

let categorySequence = 0;

/** Inserts an active category with a unique default name. */
function createCategory(overrides = {}) {
  categorySequence += 1;
  return Category.create({ name: `Category ${categorySequence}`, ...overrides });
}

/**
 * Inserts a product and both stock rows. Defaults to "Daal Mash", sold by weight at
 * Rs 500 per kg with 250 g / 500 g / 1 kg units, in a new category, with no stock.
 * `stock` and `lowStockThreshold` take `{ warehouse, shop }` values in base units.
 */
async function createProduct({ stock = {}, lowStockThreshold = {}, ...overrides } = {}) {
  const unitType = overrides.unitType ?? 'weight';
  const product = await Product.create({
    name: 'Daal Mash',
    salePrice: 50_000,
    units: unitType === 'weight' ? DAAL_UNITS : [],
    ...overrides,
    unitType,
    category: overrides.category ?? (await createCategory())._id,
  });

  await Stock.insertMany(
    LOCATIONS.map((location) => ({
      product: product._id,
      location,
      quantity: stock[location] ?? 0,
      lowStockThreshold: lowStockThreshold[location] ?? 0,
    })),
  );

  return product;
}

let supplierSequence = 0;

/** Inserts an active supplier with a unique default name. `balance` defaults to `openingBalance`. */
function createSupplier(overrides = {}) {
  supplierSequence += 1;
  const openingBalance = overrides.openingBalance ?? 0;
  return Supplier.create({
    name: `Supplier ${supplierSequence}`,
    openingBalance,
    balance: openingBalance,
    ...overrides,
  });
}

module.exports = { createCategory, createProduct, createSupplier };
