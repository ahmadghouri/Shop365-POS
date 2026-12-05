const { Types } = require('mongoose');
const { badRequest, conflict, notFound, isDuplicateKeyError } = require('../lib/errors');
const { paginate } = require('../lib/pagination');
const { escapeRegex } = require('../lib/search');
const { runInTransaction } = require('../lib/transaction');
const { Category } = require('../models/Category');
const { nextBarcode } = require('../models/Counter');
const { Product, toPublicProduct, toCatalogProduct } = require('../models/Product');
const { Stock, LOCATIONS } = require('../models/Stock');
const stockService = require('./stock.service');

const CATALOG_LIMIT = 5000;
const NAME_ORDER = Object.freeze({ name: 1, _id: 1 });

const barcodeTaken = (barcodes) =>
  conflict(
    'BARCODE_TAKEN',
    'A barcode is already in use',
    barcodes.map((barcode) => ({ barcode })),
  );

/** Barcodes of the submitted units. One listed twice is a conflict (letter case ignored). */
function submittedBarcodes(units = []) {
  const barcodes = units.map((unit) => unit.barcode).filter(Boolean);
  const seen = new Set();
  const repeated = barcodes.filter((barcode) => {
    const key = barcode.toUpperCase();
    const isRepeat = seen.has(key);
    seen.add(key);
    return isRepeat;
  });
  if (repeated.length > 0) {
    throw barcodeTaken(repeated);
  }
  return barcodes;
}

/** The given barcodes that another product already uses (letter case ignored, like the index). */
async function findBarcodesUsedElsewhere(barcodes, productId, session = null) {
  if (barcodes.length === 0) {
    return [];
  }
  const others = await Product.find({ _id: { $ne: productId }, barcodes: { $in: barcodes } })
    .select('barcodes')
    .session(session)
    .lean();
  const used = new Set(others.flatMap((other) => other.barcodes.map((code) => code.toUpperCase())));
  return barcodes.filter((barcode) => used.has(barcode.toUpperCase()));
}

async function assertBarcodesFree(barcodes, productId, session) {
  const used = await findBarcodesUsedElsewhere(barcodes, productId, session);
  if (used.length > 0) {
    throw barcodeTaken(used);
  }
}

/** Maps a unique index violation (a concurrent save won the race) to its conflict. */
async function toConflict(error, barcodes, productId) {
  if (isDuplicateKeyError(error, 'sku')) {
    return conflict('SKU_TAKEN', 'Another product already uses this SKU');
  }
  if (isDuplicateKeyError(error, 'barcodes')) {
    const used = await findBarcodesUsedElsewhere(barcodes, productId);
    return barcodeTaken(used.length > 0 ? used : barcodes);
  }
  return error;
}

async function assertActiveCategory(categoryId, session) {
  const category = await Category.exists({ _id: categoryId, isActive: true }).session(session);
  if (!category) {
    throw badRequest('CATEGORY_NOT_FOUND', 'Choose an active category');
  }
}

/**
 * Fails unless the warehouse holds none of the product. The row is written, so a concurrent
 * stock-in to the warehouse conflicts with this transaction instead of slipping past the check.
 */
async function assertWarehouseEmpty(productId, session) {
  const { matchedCount } = await Stock.updateOne(
    { product: productId, location: 'warehouse', quantity: 0 },
    { $set: { updatedAt: new Date() } },
    { session },
  );
  if (matchedCount === 0) {
    throw conflict(
      'WAREHOUSE_STOCK_NOT_EMPTY',
      'Move or adjust the warehouse stock to 0 before making this product shop-only',
    );
  }
}

async function updateThresholds(productId, thresholds = {}, session) {
  const locations = LOCATIONS.filter((location) => thresholds[location] !== undefined);
  if (locations.length === 0) {
    return;
  }
  await Stock.bulkWrite(
    locations.map((location) => ({
      updateOne: {
        filter: { product: productId, location },
        update: { $set: { lowStockThreshold: thresholds[location] } },
      },
    })),
    { session },
  );
}

/** The new unit list. Listed existing units keep their id, so sales and labels still match them. */
function replaceUnits(product, units) {
  return units.map(({ id, ...unit }) => {
    if (id === undefined) {
      return unit;
    }
    if (!product.units.id(id)) {
      throw badRequest('UNIT_NOT_FOUND', 'A unit was removed meanwhile. Reload the product.');
    }
    return { _id: id, ...unit };
  });
}

async function getProduct(productId) {
  const product = await Product.findById(productId).populate('category', 'name').lean();
  if (!product) {
    throw notFound('PRODUCT_NOT_FOUND', 'Product not found');
  }
  const levels = await stockService.getStockLevels([product._id]);
  return toPublicProduct(product, { stock: levels.get(String(product._id)) });
}

/** Products at or below a set (non-zero) low-stock threshold at `location`. */
function findLowStockProductIds(location) {
  return Stock.distinct('product', {
    location,
    lowStockThreshold: { $gt: 0 },
    $expr: { $lte: ['$quantity', '$lowStockThreshold'] },
  });
}

/** Paginated products sorted by name. `search` matches a name part, an exact SKU or a unit barcode. */
async function listProducts({ page, limit, search, categoryId, unitType, status, lowStock }) {
  const filter = status === 'all' ? {} : { isActive: status === 'active' };
  if (categoryId) {
    filter.category = categoryId;
  }
  if (unitType) {
    filter.unitType = unitType;
  }
  if (search) {
    filter.$or = [
      { name: new RegExp(escapeRegex(search), 'i') },
      { sku: search },
      { barcodes: search },
    ];
  }
  if (lowStock) {
    filter._id = { $in: await findLowStockProductIds(lowStock) };
  }

  const { items, pagination } = await paginate(Product, filter, { page, limit, sort: NAME_ORDER });
  await Product.populate(items, { path: 'category', select: 'name' });
  const levels = await stockService.getStockLevels(items.map((product) => product._id));

  return {
    products: items.map((product) =>
      toPublicProduct(product, { stock: levels.get(String(product._id)) }),
    ),
    pagination,
  };
}

/** Everything the till sells: active products in active categories, without costs. */
async function getCatalog() {
  const activeCategoryIds = await Category.distinct('_id', { isActive: true });
  const products = await Product.find({ isActive: true, category: { $in: activeCategoryIds } })
    .select('name sku category unitType shopOnly salePrice units')
    .sort(NAME_ORDER)
    .limit(CATALOG_LIMIT)
    .lean();

  const productIds = products.map((product) => product._id);
  const [levels, expired] = await Promise.all([
    stockService.getStockLevels(productIds),
    stockService.findProductsWithExpiredStock(productIds),
  ]);

  return products.map((product) => {
    const id = String(product._id);
    return toCatalogProduct(product, {
      shopQuantity: levels.get(id).shop.quantity,
      hasExpiredStock: expired.has(id),
    });
  });
}

/** Creates the product and its two stock rows together. */
async function createProduct({ categoryId, units, lowStockThreshold, ...fields }) {
  const productId = new Types.ObjectId();
  const barcodes = submittedBarcodes(units);

  try {
    await runInTransaction(async (session) => {
      await assertActiveCategory(categoryId, session);
      await assertBarcodesFree(barcodes, productId, session);
      await Product.create([{ ...fields, _id: productId, category: categoryId, units }], {
        session,
      });
      await stockService.createStockRows(productId, lowStockThreshold, { session });
    });
  } catch (error) {
    throw await toConflict(error, barcodes, productId);
  }
  return getProduct(productId);
}

/** Changes a product. A given `units` list replaces the current one. */
async function updateProduct(productId, { categoryId, units, lowStockThreshold, ...fields }) {
  const barcodes = submittedBarcodes(units);

  try {
    await runInTransaction(async (session) => {
      const product = await Product.findById(productId).session(session);
      if (!product) {
        throw notFound('PRODUCT_NOT_FOUND', 'Product not found');
      }
      if (categoryId !== undefined && !product.category.equals(categoryId)) {
        await assertActiveCategory(categoryId, session);
        product.category = categoryId;
      }
      if (fields.shopOnly && !product.shopOnly) {
        await assertWarehouseEmpty(product._id, session);
      }
      if (units !== undefined) {
        await assertBarcodesFree(barcodes, product._id, session);
        product.units = replaceUnits(product, units);
      }
      product.set(fields);
      await product.save({ session });
      await updateThresholds(product._id, lowStockThreshold, session);
    });
  } catch (error) {
    throw await toConflict(error, barcodes, productId);
  }
  return getProduct(productId);
}

/** A fresh in-store EAN-13. Skips numbers that were already typed in by hand. */
async function generateBarcode() {
  let barcode = await nextBarcode();
  while (await Product.exists({ barcodes: barcode })) {
    barcode = await nextBarcode();
  }
  return barcode;
}

module.exports = {
  listProducts,
  getCatalog,
  getProduct,
  createProduct,
  updateProduct,
  generateBarcode,
};
