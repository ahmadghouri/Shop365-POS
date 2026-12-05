const { badRequest, conflict, notFound } = require('../lib/errors');
const { paginate } = require('../lib/pagination');
const { lineTotal, weightedAverageCost } = require('../lib/pricing');
const { escapeRegex } = require('../lib/search');
const { runInTransaction } = require('../lib/transaction');
const { nextNumber } = require('../models/Counter');
const { Product } = require('../models/Product');
const { PurchaseOrder, toPublicPurchaseOrder } = require('../models/PurchaseOrder');
const { Stock } = require('../models/Stock');
const { Supplier } = require('../models/Supplier');
const { applyStockChanges } = require('./stock.service');
const { recordPayment } = require('./supplier-payment.service');
const { getSupplier } = require('./supplier.service');

const EDITABLE_STATUS = 'draft';
const RECEIVABLE_STATUSES = Object.freeze(['draft', 'ordered']);
const USER_REFS = Object.freeze([
  { path: 'createdBy', select: 'name' },
  { path: 'receivedBy', select: 'name' },
]);

const locationFor = (product) => (product.shopOnly ? 'shop' : 'warehouse');

const sumLines = (items, quantityField, costField) =>
  items.reduce(
    (total, item) => total + lineTotal(item[quantityField], item[costField], item.unitType),
    0,
  );

/** `YYYY-MM-DD` as a Date at UTC midnight. */
const toDate = (day) => new Date(`${day}T00:00:00.000Z`);

/** 404 for a missing order, otherwise a 409 naming its current status. */
async function statusError(purchaseOrderId, code, session = null) {
  const order = await PurchaseOrder.findById(purchaseOrderId, 'status').session(session).lean();
  if (!order) {
    return notFound('PO_NOT_FOUND', 'Purchase order not found');
  }
  return conflict(code, `This purchase order is already ${order.status}`);
}

async function getPurchaseOrder(purchaseOrderId) {
  const order = await PurchaseOrder.findById(purchaseOrderId).populate(USER_REFS).lean();
  if (!order) {
    throw notFound('PO_NOT_FOUND', 'Purchase order not found');
  }
  return toPublicPurchaseOrder(order);
}

/** Newest first, filtered by status, supplier or a PO number fragment. */
async function listPurchaseOrders({ page, limit, status, supplierId, search }) {
  const filter = {};
  if (status) {
    filter.status = status;
  }
  if (supplierId) {
    filter.supplier = supplierId;
  }
  if (search) {
    filter.poNumber = new RegExp(escapeRegex(search), 'i');
  }

  const { items, pagination } = await paginate(PurchaseOrder, filter, {
    page,
    limit,
    sort: { createdAt: -1, _id: -1 },
  });
  await PurchaseOrder.populate(items, USER_REFS);
  return { purchaseOrders: items.map(toPublicPurchaseOrder), pagination };
}

/** An existing, active supplier for a new or edited order. */
async function findOrderableSupplier(supplierId) {
  const supplier = await Supplier.findById(supplierId, 'name isActive').lean();
  if (!supplier) {
    throw badRequest('SUPPLIER_NOT_FOUND', 'Supplier not found');
  }
  if (!supplier.isActive) {
    throw badRequest('SUPPLIER_INACTIVE', 'This supplier is inactive');
  }
  return supplier;
}

/** Order lines with product snapshots; missing or inactive products are PRODUCT_UNAVAILABLE. */
async function buildOrderLines(items) {
  const products = await Product.find(
    { _id: { $in: items.map((item) => item.productId) } },
    'name unitType shopOnly isActive',
  ).lean();
  const byId = new Map(products.map((product) => [String(product._id), product]));

  const unavailable = items.filter((item) => !byId.get(item.productId)?.isActive);
  if (unavailable.length > 0) {
    throw badRequest(
      'PRODUCT_UNAVAILABLE',
      'Some products are missing or inactive',
      unavailable.map(({ productId }) => ({ productId })),
    );
  }

  return items.map(({ productId, quantity, unitCost }) => {
    const product = byId.get(productId);
    return {
      product: product._id,
      productName: product.name,
      unitType: product.unitType,
      quantity,
      unitCost,
      location: locationFor(product),
    };
  });
}

/** Creates a draft order with product snapshots. Inactive suppliers get no new orders. */
async function createPurchaseOrder({ userId, supplierId, items, expectedDate, notes }) {
  const supplier = await findOrderableSupplier(supplierId);
  const lines = await buildOrderLines(items);

  const order = await runInTransaction(async (session) => {
    const poNumber = await nextNumber('purchase_order', 'PO', { session });
    const [created] = await PurchaseOrder.create(
      [
        {
          poNumber,
          supplier: supplier._id,
          supplierName: supplier.name,
          items: lines,
          orderTotal: sumLines(lines, 'quantity', 'unitCost'),
          expectedDate: expectedDate ? toDate(expectedDate) : null,
          notes,
          createdBy: userId,
        },
      ],
      { session },
    );
    return created;
  });
  return getPurchaseOrder(order._id);
}

/** Edits a draft. A given `items` list replaces the lines. */
async function updatePurchaseOrder({ purchaseOrderId, supplierId, items, expectedDate, notes }) {
  const current = await PurchaseOrder.findById(purchaseOrderId, 'status').lean();
  if (!current) {
    throw notFound('PO_NOT_FOUND', 'Purchase order not found');
  }
  if (current.status !== EDITABLE_STATUS) {
    throw conflict('PO_NOT_EDITABLE', `This purchase order is already ${current.status}`);
  }

  const changes = {};
  if (supplierId) {
    const supplier = await findOrderableSupplier(supplierId);
    changes.supplier = supplier._id;
    changes.supplierName = supplier.name;
  }
  if (items) {
    changes.items = await buildOrderLines(items);
    changes.orderTotal = sumLines(changes.items, 'quantity', 'unitCost');
  }
  if (expectedDate !== undefined) {
    changes.expectedDate = expectedDate ? toDate(expectedDate) : null;
  }
  if (notes !== undefined) {
    changes.notes = notes;
  }

  const { matchedCount } = await PurchaseOrder.updateOne(
    { _id: purchaseOrderId, status: EDITABLE_STATUS },
    { $set: changes },
    { runValidators: true },
  );
  if (matchedCount === 0) {
    throw await statusError(purchaseOrderId, 'PO_NOT_EDITABLE');
  }
  return getPurchaseOrder(purchaseOrderId);
}

/** Conditional status change, so concurrent clicks cannot both succeed. */
async function transition(purchaseOrderId, fromStatuses, changes) {
  const { matchedCount } = await PurchaseOrder.updateOne(
    { _id: purchaseOrderId, status: { $in: fromStatuses } },
    { $set: changes },
  );
  if (matchedCount === 0) {
    throw await statusError(purchaseOrderId, 'PO_INVALID_STATUS');
  }
  return getPurchaseOrder(purchaseOrderId);
}

const orderPurchaseOrder = (purchaseOrderId) =>
  transition(purchaseOrderId, [EDITABLE_STATUS], { status: 'ordered', orderedAt: new Date() });

const cancelPurchaseOrder = (purchaseOrderId) =>
  transition(purchaseOrderId, RECEIVABLE_STATUSES, {
    status: 'cancelled',
    cancelledAt: new Date(),
  });

/**
 * Fills the received fields of every line. Unlisted lines arrive as ordered;
 * a quantity of 0 means the line was not delivered.
 */
function applyReceivedLines(order, receivedItems) {
  const unknown = receivedItems.filter((item) => !order.items.id(item.lineId));
  if (unknown.length > 0) {
    throw badRequest(
      'PO_LINE_NOT_FOUND',
      'Some lines are not on this purchase order',
      unknown.map(({ lineId }) => ({ lineId })),
    );
  }

  const byLineId = new Map(receivedItems.map((item) => [item.lineId, item]));
  for (const line of order.items) {
    const received = byLineId.get(String(line._id));
    line.receivedQuantity = received ? received.quantity : line.quantity;
    line.receivedUnitCost = received ? received.unitCost : line.unitCost;
    line.expiryDate =
      received?.expiryDate && line.receivedQuantity > 0 ? toDate(received.expiryDate) : null;
  }

  const delivered = order.items.filter((line) => line.receivedQuantity > 0);
  if (delivered.length === 0) {
    throw badRequest('NOTHING_TO_RECEIVE', 'Enter a quantity for at least one line, or cancel the order');
  }
  return delivered;
}

/** Active products of the delivered lines, read inside the transaction. */
async function loadReceivableProducts(lines, session) {
  const productIds = lines.map((line) => line.product);
  const products = await Product.find({ _id: { $in: productIds } }, 'shopOnly isActive avgCost')
    .session(session)
    .lean();
  const byId = new Map(products.map((product) => [String(product._id), product]));

  const unavailable = lines.filter((line) => !byId.get(String(line.product))?.isActive);
  if (unavailable.length > 0) {
    throw badRequest(
      'PRODUCT_UNAVAILABLE',
      'Some products are missing or inactive',
      unavailable.map((line) => ({ productId: String(line.product) })),
    );
  }
  return byId;
}

/** Sets avgCost over the total on hand (both locations, before this receipt) and lastCost. */
async function updateProductCosts(lines, products, session) {
  const stock = await Stock.find({ product: { $in: lines.map((line) => line.product) } })
    .session(session)
    .lean();
  const onHand = new Map();
  for (const row of stock) {
    const key = String(row.product);
    onHand.set(key, (onHand.get(key) ?? 0) + row.quantity);
  }

  await Product.bulkWrite(
    lines.map((line) => {
      const key = String(line.product);
      const avgCost = weightedAverageCost({
        onHand: onHand.get(key) ?? 0,
        avgCost: products.get(key).avgCost,
        quantity: line.receivedQuantity,
        unitCost: line.receivedUnitCost,
      });
      return {
        updateOne: {
          filter: { _id: line.product },
          update: { $set: { avgCost, lastCost: line.receivedUnitCost } },
        },
      };
    }),
    { session },
  );
}

/**
 * Adds `receivedTotal - paidAmount` to what we owe. Paying more than the
 * receipt plus the previous balance is SUPPLIER_OVERPAYMENT.
 */
async function settleSupplier({ order, paidAmount, userId, now }, session) {
  const supplier = await Supplier.findOneAndUpdate(
    { _id: order.supplier, balance: { $gte: paidAmount - order.receivedTotal } },
    { $inc: { balance: order.receivedTotal - paidAmount } },
    { session },
  );
  if (!supplier) {
    throw badRequest(
      'SUPPLIER_OVERPAYMENT',
      'The paid amount is more than this receipt plus what we already owe',
    );
  }
  if (paidAmount > 0) {
    await recordPayment(
      {
        supplierId: order.supplier,
        amount: paidAmount,
        paidAt: now,
        note: `Paid on receiving ${order.poNumber}`,
        userId,
      },
      session,
    );
  }
}

/**
 * Receives a draft or ordered PO in one transaction: status, product costs,
 * stock (with expiry batches), supplier balance and an optional payment.
 */
async function receivePurchaseOrder({
  userId,
  purchaseOrderId,
  items = [],
  supplierInvoiceNo,
  paidAmount = 0,
}) {
  const order = await runInTransaction(async (session) => {
    const now = new Date();
    const received = await PurchaseOrder.findOneAndUpdate(
      { _id: purchaseOrderId, status: { $in: RECEIVABLE_STATUSES } },
      { $set: { status: 'received', receivedAt: now, receivedBy: userId } },
      { new: true, session },
    );
    if (!received) {
      throw await statusError(purchaseOrderId, 'PO_NOT_RECEIVABLE', session);
    }

    const delivered = applyReceivedLines(received, items);
    const products = await loadReceivableProducts(delivered, session);
    for (const line of delivered) {
      line.location = locationFor(products.get(String(line.product)));
    }

    await updateProductCosts(delivered, products, session);
    await applyStockChanges(
      delivered.map((line) => ({
        productId: String(line.product),
        productName: line.productName,
        location: line.location,
        quantity: line.receivedQuantity,
        type: 'purchase_receive',
        unitCost: line.receivedUnitCost,
        expiryDate: line.expiryDate,
      })),
      { session, userId, ref: { kind: 'purchase_order', id: received._id } },
    );

    received.receivedTotal = sumLines(received.items, 'receivedQuantity', 'receivedUnitCost');
    if (supplierInvoiceNo !== undefined) {
      received.supplierInvoiceNo = supplierInvoiceNo;
    }
    await received.save({ session });

    await settleSupplier({ order: received, paidAmount, userId, now }, session);
    return received;
  });

  const [purchaseOrder, supplier] = await Promise.all([
    getPurchaseOrder(order._id),
    getSupplier(order.supplier),
  ]);
  return { purchaseOrder, supplier };
}

module.exports = {
  listPurchaseOrders,
  getPurchaseOrder,
  createPurchaseOrder,
  updatePurchaseOrder,
  orderPurchaseOrder,
  cancelPurchaseOrder,
  receivePurchaseOrder,
};
