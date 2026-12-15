const { logger } = require('../lib/logger');
const { lineTotal, purchaseDiscountAmount, purchaseTaxAmounts } = require('../lib/pricing');
const { runInTransaction } = require('../lib/transaction');
const { nextNumber } = require('../models/Counter');
const { Product } = require('../models/Product');
const { PurchaseOrder, toPublicPurchaseOrder } = require('../models/PurchaseOrder');
const { Stock } = require('../models/Stock');
const { lastPurchases, soldQuantities, stockByProduct } = require('./report.service');
const { getSettings } = require('./settings.service');

// A draft orders the last 30 days' sales plus the settings' `reorderExtraPercent` (20 by default).
const SALES_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
const OPEN_STATUSES = Object.freeze(['draft', 'ordered']);
const PRODUCT_FIELDS = 'name unitType shopOnly lastCost isActive';
const AUTO_DRAFT = Object.freeze({ source: 'auto', status: 'draft' });

/** Where a product is bought into: the shop for shop-only products, the warehouse otherwise. */
const purchaseLocation = (product) => (product.shopOnly ? 'shop' : 'warehouse');

const salesSince = () => new Date(Date.now() - SALES_DAYS * DAY_MS);

/** Ids (strings) of the products already on a draft or ordered purchase order. */
async function productsOnOpenOrders(productIds) {
  const ids = await PurchaseOrder.distinct('items.product', {
    status: { $in: OPEN_STATUSES },
    'items.product': { $in: productIds },
  });
  return new Set(ids.map(String));
}

/**
 * Each product's reorder: the last 30 days' sales, that plus `extraPercent`% to order, and the
 * supplier and cost of its last received order. `reason` says why it cannot be drafted:
 * 'no_supplier' or 'no_sales'.
 */
async function planReorders(products, extraPercent) {
  const ids = products.map((product) => product._id);
  const [sold, purchases] = await Promise.all([
    soldQuantities(salesSince(), ids),
    lastPurchases(ids),
  ]);
  return products.map((product) => {
    const id = String(product._id);
    const soldQuantity = Math.max(sold.get(id) ?? 0, 0);
    const purchase = purchases.get(id);
    const supplier = purchase?.supplier ?? null;
    let reason = null;
    if (!supplier) {
      reason = 'no_supplier';
    } else if (soldQuantity === 0) {
      reason = 'no_sales';
    }
    return {
      product,
      soldQuantity,
      quantity: Math.ceil((soldQuantity * (100 + extraPercent)) / 100),
      supplier,
      unitCost: purchase?.unitCost ?? product.lastCost,
      reason,
    };
  });
}

const toLine = ({ product, quantity, unitCost }) => ({
  product: product._id,
  productName: product.name,
  unitType: product.unitType,
  quantity,
  unitCost,
  location: purchaseLocation(product),
});

/**
 * Adds `lines` to the supplier's automatic draft (its discount and taxes follow the new subtotal),
 * or starts one.
 */
async function addToAutoDraft(supplier, lines) {
  await runInTransaction(async (session) => {
    const draft = await PurchaseOrder.findOne({ ...AUTO_DRAFT, supplier: supplier.id })
      .sort({ createdAt: 1 })
      .session(session);
    const items = [...(draft?.items ?? []), ...lines];
    const subtotal = items.reduce(
      (sum, item) => sum + lineTotal(item.quantity, item.unitCost, item.unitType),
      0,
    );
    if (draft) {
      const discountAmount = purchaseDiscountAmount(subtotal, draft.discount);
      const net = subtotal - discountAmount;
      const amounts = purchaseTaxAmounts(net, draft.taxes);
      draft.items.push(...lines);
      if (draft.discount) {
        draft.discount.amount = discountAmount;
      }
      draft.taxes.forEach((tax, index) => {
        tax.amount = amounts[index];
      });
      draft.orderTotal = amounts.reduce((sum, amount) => sum + amount, net);
      await draft.save({ session });
      return;
    }
    const poNumber = await nextNumber('purchase_order', 'PO', { session });
    await PurchaseOrder.create(
      [
        {
          poNumber,
          supplier: supplier.id,
          supplierName: supplier.name,
          ...AUTO_DRAFT,
          items: lines,
          orderTotal: subtotal,
          notes: 'Drafted automatically when the stock ran low.',
        },
      ],
      { session },
    );
  });
}

/** Drafts the products that can be: one line each, on their supplier's automatic draft. */
async function draftReorders(products) {
  const { reorderExtraPercent } = await getSettings();
  const plans = (await planReorders(products, reorderExtraPercent)).filter((plan) => !plan.reason);
  const bySupplier = new Map();
  for (const plan of plans) {
    bySupplier.set(plan.supplier.id, [...(bySupplier.get(plan.supplier.id) ?? []), plan]);
  }
  for (const supplierPlans of bySupplier.values()) {
    await addToAutoDraft(supplierPlans[0].supplier, supplierPlans.map(toLine));
  }
  return plans.length;
}

/** Active products low where they are bought into, and on no draft or ordered purchase order. */
async function lowProductsWithoutOrder() {
  const rows = await Stock.find(
    { lowStockThreshold: { $gt: 0 }, $expr: { $lte: ['$quantity', '$lowStockThreshold'] } },
    'product location',
  ).lean();
  const lowAt = new Set(rows.map((row) => `${row.product}:${row.location}`));
  const products = await Product.find(
    { _id: { $in: rows.map((row) => row.product) }, isActive: true },
    PRODUCT_FIELDS,
  )
    .sort({ name: 1, _id: 1 })
    .lean();
  const onOrder = await productsOnOpenOrders(products.map((product) => product._id));
  return products.filter(
    (product) =>
      lowAt.has(`${product._id}:${purchaseLocation(product)}`) && !onOrder.has(String(product._id)),
  );
}

/**
 * Runs after a sale, transfer or other change took a stock row down to low: drafts the product's
 * reorder when that row is where it is bought into and no open order has it yet. The change has
 * already committed, so a failure here is only logged.
 */
async function reorderOnLowStock(productId, location) {
  try {
    const product = await Product.findById(productId, PRODUCT_FIELDS).lean();
    if (!product?.isActive || purchaseLocation(product) !== location) {
      return;
    }
    if ((await productsOnOpenOrders([product._id])).size > 0) {
      return;
    }
    await draftReorders([product]);
  } catch (error) {
    logger.error({ err: error, productId: String(productId) }, 'Automatic reorder failed');
  }
}

/** Drafts every low product not on an order yet (also ones whose draft was cancelled). */
async function draftLowStockOrders() {
  return { drafted: await draftReorders(await lowProductsWithoutOrder()) };
}

const quantitiesOf = (stock, productId) =>
  stock.get(productId)?.quantity ?? { warehouse: 0, shop: 0, total: 0 };

/**
 * The automatic drafts, each line with the stock now and the last 30 days' sales, and the low
 * products on no order with what a draft would order or why it cannot (`reason`).
 */
async function listAutoOrders() {
  const [drafts, lowProducts, { reorderExtraPercent }] = await Promise.all([
    PurchaseOrder.find(AUTO_DRAFT).sort({ createdAt: -1, _id: -1 }).lean(),
    lowProductsWithoutOrder(),
    getSettings(),
  ]);
  const draftProductIds = drafts.flatMap((draft) => draft.items.map((item) => item.product));
  const [stock, sold, plans] = await Promise.all([
    stockByProduct({
      product: { $in: [...draftProductIds, ...lowProducts.map((product) => product._id)] },
    }),
    soldQuantities(salesSince(), draftProductIds),
    planReorders(lowProducts, reorderExtraPercent),
  ]);

  return {
    salesDays: SALES_DAYS,
    extraPercent: reorderExtraPercent,
    purchaseOrders: drafts.map((draft) => {
      const order = toPublicPurchaseOrder(draft);
      return {
        ...order,
        items: order.items.map((item) => ({
          ...item,
          stock: quantitiesOf(stock, item.productId),
          soldQuantity: Math.max(sold.get(item.productId) ?? 0, 0),
        })),
      };
    }),
    lowProducts: plans.map(({ product, soldQuantity, quantity, supplier, reason }) => ({
      productId: String(product._id),
      name: product.name,
      unitType: product.unitType,
      stock: quantitiesOf(stock, String(product._id)),
      soldQuantity,
      quantity,
      supplier,
      reason,
    })),
  };
}

module.exports = { reorderOnLowStock, draftLowStockOrders, listAutoOrders };
