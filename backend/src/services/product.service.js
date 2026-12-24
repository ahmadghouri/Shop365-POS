const { Types } = require('mongoose');
const { recordAudit, diffChanges } = require('../lib/audit');
const { badRequest, conflict, notFound, isDuplicateKeyError } = require('../lib/errors');
const { logger } = require('../lib/logger');
const { paginate } = require('../lib/pagination');
const { escapeRegex } = require('../lib/search');
const { runInTransaction } = require('../lib/transaction');
const { Category } = require('../models/Category');
const { nextBarcode } = require('../models/Counter');
const { ProcessingOrder } = require('../models/ProcessingOrder');
const { PRICE_UNIT_SIZE } = require('../lib/pricing');
const {
  Product,
  MAX_UNITS,
  toPublicProduct,
  toCatalogProduct,
  toCatalogStock,
  unitBarcodes,
} = require('../models/Product');
const { PurchaseOrder } = require('../models/PurchaseOrder');
const { Sale } = require('../models/Sale');
const { Stock, LOCATIONS } = require('../models/Stock');
const { StockCount } = require('../models/StockCount');
const { StockMovement } = require('../models/StockMovement');
const { getSettings } = require('./settings.service');
const stockService = require('./stock.service');
const { heldQuantities } = require('./online-order.service');

// Most products the till loads. The shop had about 4,800 in December 2026; above the limit the
// till would miss products, so reaching it is logged.
const CATALOG_LIMIT = 20_000;
const NAME_ORDER = Object.freeze({ name: 1, _id: 1 });
const AUDITED_FIELDS = Object.freeze([
  'name',
  'sku',
  'salePrice',
  'units',
  'avgCost',
  'lastCost',
  'shopOnly',
  'isActive',
]);

/** The audited fields of a product document as plain values. */
const auditView = (product) => ({
  ...Object.fromEntries(AUDITED_FIELDS.map((field) => [field, product[field]])),
  units: product.units.map(({ label, quantity, barcode, extraBarcodes, priceOverride }) => ({
    label,
    quantity,
    barcode,
    extraBarcodes: [...(extraBarcodes ?? [])],
    priceOverride,
  })),
});

const barcodeTaken = (barcodes) =>
  conflict(
    'BARCODE_TAKEN',
    'A barcode is already in use',
    barcodes.map((barcode) => ({ barcode })),
  );

/** Barcodes of the submitted units, extra ones too. One listed twice is a conflict (letter case ignored). */
function submittedBarcodes(units = []) {
  const barcodes = unitBarcodes(units);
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
  if (isDuplicateKeyError(error, 'scaleCode')) {
    const message = 'Another product already uses this scale code';
    return conflict('SCALE_CODE_TAKEN', message, [{ field: 'scaleCode', message }]);
  }
  if (isDuplicateKeyError(error, 'barcodes')) {
    const used = await findBarcodesUsedElsewhere(barcodes, productId);
    return barcodeTaken(used.length > 0 ? used : barcodes);
  }
  return error;
}

/** A label scale weighs, so only weight products can have a scale code, and it must fit the label. */
async function assertScaleCodeAllowed(unitType, scaleCode) {
  if (!scaleCode) {
    return;
  }
  if (unitType !== 'weight') {
    const message = 'Only products sold by weight can have a scale code';
    throw badRequest('SCALE_CODE_NOT_WEIGHT', message, [{ field: 'scaleCode', message }]);
  }
  const { codeDigits } = (await getSettings()).scaleBarcode;
  if (scaleCode >= 10 ** codeDigits) {
    const message = `Scale code must have at most ${codeDigits} digits`;
    throw badRequest('SCALE_CODE_TOO_LONG', message, [{ field: 'scaleCode', message }]);
  }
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

async function getProduct(productId, { includeCost = false } = {}) {
  const product = await Product.findById(productId).populate('category', 'name').lean();
  if (!product) {
    throw notFound('PRODUCT_NOT_FOUND', 'Product not found');
  }
  const levels = await stockService.getStockLevels([product._id]);
  return toPublicProduct(product, { stock: levels.get(String(product._id)), includeCost });
}

/** The given products in the manager view, sorted by name. */
async function getProducts(productIds, { includeCost = false } = {}) {
  const products = await Product.find({ _id: { $in: productIds } })
    .populate('category', 'name')
    .sort(NAME_ORDER)
    .lean();
  const levels = await stockService.getStockLevels(productIds);
  return products.map((product) =>
    toPublicProduct(product, { stock: levels.get(String(product._id)), includeCost }),
  );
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
async function listProducts({
  page,
  limit,
  search,
  categoryId,
  unitType,
  status,
  lowStock,
  includeCost,
}) {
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
      toPublicProduct(product, { stock: levels.get(String(product._id)), includeCost }),
    ),
    pagination,
  };
}

/** Active products in active categories, sorted by name: what the till sells. */
async function findCatalogProducts(fields) {
  const activeCategoryIds = await Category.distinct('_id', { isActive: true });
  const products = await Product.find({ isActive: true, category: { $in: activeCategoryIds } })
    .select(fields)
    .sort(NAME_ORDER)
    .limit(CATALOG_LIMIT)
    .lean();
  if (products.length === CATALOG_LIMIT) {
    logger.warn({ limit: CATALOG_LIMIT }, 'The till catalog reached its limit; some products are left out');
  }
  return products;
}

/** Shop stock, online holds and expired stock of the given products, by product id. */
async function catalogStockOf(productIds) {
  const [levels, expired, held] = await Promise.all([
    stockService.getStockLevels(productIds),
    stockService.findProductsWithExpiredStock(productIds),
    heldQuantities(productIds),
  ]);
  return new Map(
    productIds.map((productId) => {
      const id = String(productId);
      return [
        id,
        {
          shopQuantity: levels.get(id).shop.quantity,
          heldOnline: held.get(id) ?? 0,
          hasExpiredStock: expired.has(id),
        },
      ];
    }),
  );
}

const CATALOG_FIELDS = 'name sku category unitType shopOnly salePrice units scaleCode processingRecipe avgCost';

/**
 * Everything the till sells. `withStock: false` leaves the shop stock out: the details then
 * change only when a product does, so the browser keeps its copy (304) across sales.
 */
async function getCatalog({ includeCost, withStock = true }) {
  const products = await findCatalogProducts(CATALOG_FIELDS);
  const stock = withStock ? await catalogStockOf(products.map((product) => product._id)) : null;
  return products.map((product) =>
    toCatalogProduct(product, { stock: stock?.get(String(product._id)), includeCost }),
  );
}

/** The shop stock of every till product: small, so the till can refresh it after each sale. */
async function getCatalogStock() {
  const products = await findCatalogProducts('_id');
  const productIds = products.map((product) => product._id);
  const stock = await catalogStockOf(productIds);
  return productIds.map((productId) => ({
    productId: String(productId),
    ...toCatalogStock(stock.get(String(productId))),
  }));
}

/** Creates the product and its two stock rows together. */
async function createProduct({
  userId,
  includeCost,
  categoryId,
  units,
  lowStockThreshold,
  ...fields
}) {
  const productId = new Types.ObjectId();
  units = await withAutoBarcode(units ?? [], fields.unitType);
  const barcodes = submittedBarcodes(units);
  await assertScaleCodeAllowed(fields.unitType, fields.scaleCode);

  try {
    await runInTransaction(async (session) => {
      await assertActiveCategory(categoryId, session);
      await assertBarcodesFree(barcodes, productId, session);
      await Product.create([{ ...fields, _id: productId, category: categoryId, units }], {
        session,
      });
      await stockService.createStockRows(productId, lowStockThreshold, { session });
      await recordAudit(
        {
          actorId: userId,
          action: 'product.create',
          entityType: 'product',
          entityId: productId,
          entityLabel: fields.name,
        },
        { session },
      );
    });
  } catch (error) {
    throw await toConflict(error, barcodes, productId);
  }
  return getProduct(productId, { includeCost });
}

const PRICE_UNIT_LABEL = Object.freeze({ weight: '1 kg', volume: '1 L', piece: '1 pc' });

/**
 * A product saved without any barcode gets an in-store one, so it can be scanned and labelled
 * straight away. It goes on the unit of one price unit (1 kg, 1 L or one piece), which is added
 * when the product has none. Units that already carry a barcode are left as they are.
 */
async function withAutoBarcode(units, unitType) {
  if (units.some((unit) => unit.barcode)) {
    return units;
  }
  const size = PRICE_UNIT_SIZE[unitType];
  const baseIndex = units.findIndex((unit) => unit.quantity === size);
  const label = PRICE_UNIT_LABEL[unitType];
  const labelTaken = units.some((unit) => unit.label.toLowerCase() === label.toLowerCase());
  if (baseIndex === -1 && (labelTaken || units.length >= MAX_UNITS)) {
    return units;
  }

  const barcode = await generateBarcode();
  if (baseIndex === -1) {
    return [...units, { label, quantity: size, barcode }];
  }
  return units.map((unit, index) => (index === baseIndex ? { ...unit, barcode } : unit));
}

/** Changes a product. A given `units` list replaces the current one. */
async function updateProduct(
  productId,
  { userId, includeCost, categoryId, units, lowStockThreshold, ...fields },
) {
  if (units !== undefined) {
    const current = await Product.findById(productId).select('unitType').lean();
    if (current) {
      units = await withAutoBarcode(units, current.unitType);
    }
  }
  const barcodes = submittedBarcodes(units);

  try {
    await runInTransaction(async (session) => {
      const product = await Product.findById(productId).session(session);
      if (!product) {
        throw notFound('PRODUCT_NOT_FOUND', 'Product not found');
      }
      await assertScaleCodeAllowed(product.unitType, fields.scaleCode);
      const before = auditView(product);
      if (categoryId !== undefined && !product.category.equals(categoryId)) {
        await assertActiveCategory(categoryId, session);
        product.category = categoryId;
      }
      if (fields.shopOnly && !product.shopOnly) {
        await assertWarehouseEmpty(product._id, session);
      }
      if (fields.conversion && product._id.equals(fields.conversion.toProduct)) {
        throw badRequest('INVALID_CONVERSION', 'A product cannot be converted into itself');
      }
      if (fields.processingRecipe?.some((item) => product._id.equals(item.product))) {
        throw badRequest('INVALID_RECIPE', 'A product cannot be made from itself');
      }
      if (units !== undefined) {
        await assertBarcodesFree(barcodes, product._id, session);
        product.units = replaceUnits(product, units);
      }
      product.set(fields);
      await product.save({ session });
      await updateThresholds(product._id, lowStockThreshold, session);
      const changes = diffChanges(before, auditView(product), AUDITED_FIELDS);
      if (changes.length > 0) {
        await recordAudit(
          {
            actorId: userId,
            action: 'product.update',
            entityType: 'product',
            entityId: product._id,
            entityLabel: product.name,
            changes,
          },
          { session },
        );
      }
    });
  } catch (error) {
    throw await toConflict(error, barcodes, productId);
  }
  return getProduct(productId, { includeCost });
}

// What keeps a product from being deleted: stock on hand, its ledger (every stock change, sale,
// receipt, transfer and return writes one), sales, orders (drafts too), counts, a recipe using it
// or processing that makes it.
const IN_USE_CHECKS = Object.freeze([
  [Stock, (productId) => ({ product: productId, quantity: { $ne: 0 } })],
  [StockMovement, (productId) => ({ product: productId })],
  [Sale, (productId) => ({ 'items.product': productId })],
  [PurchaseOrder, (productId) => ({ 'items.product': productId })],
  [StockCount, (productId) => ({ 'items.product': productId })],
  [Product, (productId) => ({ 'conversion.toProduct': productId })],
  [Product, (productId) => ({ 'processingRecipe.product': productId })],
  [ProcessingOrder, (productId) => ({ 'output.product': productId })],
]);

async function isProductInUse(productId, session) {
  for (const [model, filter] of IN_USE_CHECKS) {
    if (await model.exists(filter(productId)).session(session)) {
      return true;
    }
  }
  return false;
}

/** Deletes a product nothing refers to, with its empty stock rows. A used one can only be deactivated. */
async function deleteProduct(productId, { userId }) {
  await runInTransaction(async (session) => {
    const product = await Product.findById(productId, 'name').session(session).lean();
    if (!product) {
      throw notFound('PRODUCT_NOT_FOUND', 'Product not found');
    }
    if (await isProductInUse(product._id, session)) {
      throw conflict(
        'PRODUCT_IN_USE',
        'This product has stock, sales, orders or stock history, so it cannot be deleted. Deactivate it instead.',
      );
    }
    await Product.deleteOne({ _id: product._id }, { session });
    await Stock.deleteMany({ product: product._id }, { session });
    await recordAudit(
      {
        actorId: userId,
        action: 'product.delete',
        entityType: 'product',
        entityId: product._id,
        entityLabel: product.name,
      },
      { session },
    );
  });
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
  getCatalogStock,
  getProduct,
  getProducts,
  createProduct,
  updateProduct,
  deleteProduct,
  generateBarcode,
  // Shared with the price change, so its edits show in the product's price history.
  AUDITED_FIELDS,
  auditView,
};
