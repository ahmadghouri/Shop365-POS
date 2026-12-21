const { recordAudit } = require('../lib/audit');
const { badRequest, conflict, notFound } = require('../lib/errors');
const { paginate } = require('../lib/pagination');
const {
  landedUnitCost,
  lineTotal,
  purchaseDiscountAmount,
  purchaseTaxAmounts,
  splitByWeight,
  weightedAverageCost,
} = require('../lib/pricing');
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

const netQuantity = (line) => line.receivedQuantity - line.kaatQuantity;

/** The full line cost and its tax share spread over the stocked (net) quantity, per price unit. */
const stockedUnitCost = (line) =>
  landedUnitCost({
    quantity: line.receivedQuantity,
    unitCost: line.receivedUnitCost,
    taxAmount: line.taxAmount ?? 0,
    discountAmount: line.discountAmount ?? 0,
    unitType: line.unitType,
    stockedQuantity: netQuantity(line),
  });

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

/**
 * Newest first, filtered by status, supplier, or a fragment of the PO number or supplier name. Automatic drafts are left
 * out: they wait on the auto orders page until someone orders them.
 */
async function listPurchaseOrders({ page, limit, status, supplierId, search }) {
  const filter = { $nor: [{ source: 'auto', status: 'draft' }] };
  if (status) {
    filter.status = status;
  }
  if (supplierId) {
    filter.supplier = supplierId;
  }
  if (search) {
    const pattern = new RegExp(escapeRegex(search), 'i');
    filter.$or = [{ poNumber: pattern }, { supplierName: pattern }];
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

/** The product's unit with id `unitId`, if it still has it. */
const findUnit = (product, unitId) => product.units.find((unit) => String(unit._id) === unitId);

/**
 * Order lines with product (and pack) snapshots. Missing or inactive products are
 * PRODUCT_UNAVAILABLE; a pack the product does not have is UNIT_NOT_FOUND.
 */
async function buildOrderLines(items) {
  const products = await Product.find(
    { _id: { $in: items.map((item) => item.productId) } },
    'name unitType shopOnly isActive units',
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
  const unknownUnits = items.filter(
    (item) => item.unitId && !findUnit(byId.get(item.productId), item.unitId),
  );
  if (unknownUnits.length > 0) {
    throw badRequest(
      'UNIT_NOT_FOUND',
      'Some packs no longer exist for their product',
      unknownUnits.map(({ productId, unitId }) => ({ productId, unitId })),
    );
  }

  return items.map(({ productId, unitId, quantity, unitCost }) => {
    const product = byId.get(productId);
    const unit = unitId ? findUnit(product, unitId) : null;
    return {
      product: product._id,
      productName: product.name,
      unitId: unit?._id ?? null,
      unitLabel: unit?.label ?? null,
      unitType: product.unitType,
      quantity,
      unitCost,
      location: locationFor(product),
    };
  });
}

/**
 * The bill on `subtotal`: the discount comes off first, the taxes apply to what is left, and the
 * total includes them. A fixed discount above the subtotal is DISCOUNT_TOO_LARGE.
 */
function applyBill({ discount = null, taxes = [] }, subtotal) {
  if (discount?.type === 'fixed' && discount.value > subtotal) {
    throw badRequest('DISCOUNT_TOO_LARGE', 'The discount is more than the goods total');
  }
  const discountAmount = purchaseDiscountAmount(subtotal, discount);
  const net = subtotal - discountAmount;
  const amounts = purchaseTaxAmounts(net, taxes);
  return {
    discount: discount ? { type: discount.type, value: discount.value, amount: discountAmount } : null,
    taxes: taxes.map(({ name, type, value }, index) => ({
      name,
      type,
      value,
      amount: amounts[index],
    })),
    total: amounts.reduce((sum, amount) => sum + amount, net),
  };
}

/** Creates a draft order with product snapshots. Inactive suppliers get no new orders. */
async function createPurchaseOrder({
  userId,
  supplierId,
  items,
  taxes = [],
  discount = null,
  expectedDate,
  notes,
}) {
  const supplier = await findOrderableSupplier(supplierId);
  const lines = await buildOrderLines(items);
  const taxed = applyBill({ discount, taxes }, sumLines(lines, 'quantity', 'unitCost'));

  const order = await runInTransaction(async (session) => {
    const poNumber = await nextNumber('purchase_order', 'PO', { session });
    const [created] = await PurchaseOrder.create(
      [
        {
          poNumber,
          supplier: supplier._id,
          supplierName: supplier.name,
          items: lines,
          taxes: taxed.taxes,
          discount: taxed.discount,
          orderTotal: taxed.total,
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

/** Edits a draft. A given `items` or `taxes` list (or `discount`) replaces the current one. */
async function updatePurchaseOrder({
  purchaseOrderId,
  supplierId,
  items,
  taxes,
  discount,
  expectedDate,
  notes,
}) {
  const current = await PurchaseOrder.findById(purchaseOrderId, 'status items taxes discount').lean();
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
  if (items || taxes || discount !== undefined) {
    const lines = items ? await buildOrderLines(items) : current.items;
    const taxed = applyBill(
      {
        discount: discount !== undefined ? discount : (current.discount ?? null),
        taxes: taxes ?? current.taxes ?? [],
      },
      sumLines(lines, 'quantity', 'unitCost'),
    );
    if (items) {
      changes.items = lines;
    }
    changes.taxes = taxed.taxes;
    changes.discount = taxed.discount;
    changes.orderTotal = taxed.total;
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
    line.kaatQuantity = received?.kaatQuantity ?? 0;
    line.expiryDate =
      received?.expiryDate && netQuantity(line) > 0 ? toDate(received.expiryDate) : null;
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

/**
 * Sets avgCost over the total on hand (both locations, before this receipt) and lastCost.
 * Several lines of one product (its packs) are averaged in one after the other.
 */
async function updateProductCosts(lines, products, session) {
  const stock = await Stock.find({ product: { $in: lines.map((line) => line.product) } })
    .session(session)
    .lean();
  const costs = new Map(
    [...products].map(([key, product]) => [key, { onHand: 0, avgCost: product.avgCost }]),
  );
  for (const row of stock) {
    costs.get(String(row.product)).onHand += row.quantity;
  }

  for (const line of lines) {
    const current = costs.get(String(line.product));
    const unitCost = stockedUnitCost(line);
    current.avgCost = weightedAverageCost({
      onHand: current.onHand,
      avgCost: current.avgCost,
      quantity: netQuantity(line),
      unitCost,
    });
    current.onHand += netQuantity(line);
    current.lastCost = unitCost;
  }

  await Product.bulkWrite(
    [...new Set(lines.map((line) => String(line.product)))].map((key) => {
      const { avgCost, lastCost } = costs.get(key);
      return { updateOne: { filter: { _id: key }, update: { $set: { avgCost, lastCost } } } };
    }),
    { session },
  );
}

/**
 * Adds `receivedTotal - paidAmount` to what we owe; paying more than that keeps the rest as an
 * advance. `payment` is how it was paid.
 */
async function settleSupplier({ order, paidAmount, payment, userId, now }, session) {
  const supplier = await Supplier.findOneAndUpdate(
    { _id: order.supplier },
    { $inc: { balance: order.receivedTotal - paidAmount } },
    { session },
  );
  if (paidAmount > 0) {
    await recordPayment(
      {
        ...payment,
        supplier,
        amount: paidAmount,
        paidAt: now,
        purchaseOrderId: order._id,
        note: `Paid on receiving ${order.poNumber}`,
        userId,
      },
      session,
    );
  }
}

/**
 * Receives a draft or ordered PO in one transaction: status, taxes, product costs,
 * stock (with expiry batches), supplier balance and an optional payment.
 */
async function receivePurchaseOrder({
  userId,
  purchaseOrderId,
  items = [],
  taxes: enteredTaxes,
  discount: enteredDiscount,
  supplierInvoiceNo,
  paidAmount = 0,
  accountId,
  paidTo,
  reference,
  attachmentIds,
}) {
  const order = await runInTransaction(async (session) => {
    const now = new Date();
    const received = await PurchaseOrder.findOneAndUpdate(
      { _id: purchaseOrderId, status: { $in: RECEIVABLE_STATUSES } },
      { $set: { status: 'received', receivedAt: now, receivedBy: userId } },
      { returnDocument: 'after', session },
    );
    if (!received) {
      throw await statusError(purchaseOrderId, 'PO_NOT_RECEIVABLE', session);
    }

    const delivered = applyReceivedLines(received, items);
    const products = await loadReceivableProducts(delivered, session);
    for (const line of delivered) {
      line.location = locationFor(products.get(String(line.product)));
    }

    // The bill's discount and taxes (the order's unless sent) on the received subtotal; each line
    // carries its share of both.
    const subtotal = sumLines(received.items, 'receivedQuantity', 'receivedUnitCost');
    const { discount, taxes, total } = applyBill(
      {
        discount: enteredDiscount !== undefined ? enteredDiscount : (received.discount ?? null),
        taxes: enteredTaxes ?? received.taxes,
      },
      subtotal,
    );
    const discountAmount = discount?.amount ?? 0;
    const weights = delivered.map((line) =>
      lineTotal(line.receivedQuantity, line.receivedUnitCost, line.unitType),
    );
    const taxShares = splitByWeight(total - (subtotal - discountAmount), weights);
    const discountShares = splitByWeight(discountAmount, weights);
    delivered.forEach((line, index) => {
      line.taxAmount = taxShares[index];
      line.discountAmount = discountShares[index];
    });
    received.taxes = taxes;
    received.discount = discount;
    received.receivedTotal = total;

    // A line that was all kaat is billed but changes neither stock nor costs.
    const stocked = delivered.filter((line) => netQuantity(line) > 0);
    await updateProductCosts(stocked, products, session);
    await applyStockChanges(
      stocked.map((line) => {
        const unitCost = stockedUnitCost(line);
        return {
          productId: String(line.product),
          productName: line.productName,
          location: line.location,
          quantity: netQuantity(line),
          type: 'purchase_receive',
          unitCost,
          pendingUnitCost: unitCost,
          expiryDate: line.expiryDate,
        };
      }),
      {
        session,
        userId,
        ref: { kind: 'purchase_order', id: received._id, label: received.poNumber },
      },
    );

    if (supplierInvoiceNo !== undefined) {
      received.supplierInvoiceNo = supplierInvoiceNo;
    }
    await received.save({ session });

    await settleSupplier(
      {
        order: received,
        paidAmount,
        payment: { accountId, paidTo, reference, attachmentIds },
        userId,
        now,
      },
      session,
    );
    await recordAudit(
      {
        actorId: userId,
        action: 'purchase_order.receive',
        entityType: 'purchase_order',
        entityId: received._id,
        entityLabel: `${received.poNumber} (${received.supplierName})`,
        changes: [
          { field: 'receivedTotal', from: null, to: received.receivedTotal },
          ...(taxes.length > 0 ? [{ field: 'taxes', from: null, to: taxes }] : []),
          ...(discount ? [{ field: 'discount', from: null, to: discount }] : []),
        ],
      },
      { session },
    );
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
