const { recordAudit } = require('../lib/audit');
const { badRequest, conflict, notFound } = require('../lib/errors');
const { withIdempotency } = require('../lib/idempotency');
const { paginate } = require('../lib/pagination');
const { PRICE_UNIT_SIZE, lineTotal, mulDivRound, weightedAverageCost } = require('../lib/pricing');
const { runInTransaction } = require('../lib/transaction');
const { nextNumber } = require('../models/Counter');
const { ProcessingOrder, toPublicProcessingOrder } = require('../models/ProcessingOrder');
const { Product } = require('../models/Product');
const { Stock } = require('../models/Stock');
const { postAccountEntry } = require('./money-account.service');
const { applyPrices } = require('./price-change.service');
const { applyStockChanges } = require('./stock.service');

const POPULATE = Object.freeze([
  { path: 'createdBy', select: 'name' },
  { path: 'receivedBy', select: 'name' },
  { path: 'cancelledBy', select: 'name' },
  { path: 'account', select: 'name' },
]);

const processingNotFound = () => notFound('PROCESSING_NOT_FOUND', 'Processing not found');

/** `YYYY-MM-DD` as a Date at UTC midnight. */
const toDate = (day) => new Date(`${day}T00:00:00.000Z`);

// Stock movements, cost adjustments and the ledger name the order by its number.
const refOf = (order) => ({ kind: 'processing', id: order._id, label: order.processingNumber });

/** `PRC-000001 (Chana Daal to Besan)`; more inputs show as `Kali Mirch and 2 more`. */
function labelOf({ processingNumber, inputs, output }) {
  const [first, ...rest] = inputs;
  const sent = rest.length > 0 ? `${first.productName} and ${rest.length} more` : first.productName;
  return `${processingNumber} (${sent} to ${output.productName})`;
}

/** Signed stock changes of the inputs where they were sent from: -1 sends, +1 puts back. */
const inputChanges = (order, sign, type) =>
  order.inputs.map((input) => ({
    productId: input.product,
    productName: input.productName,
    location: order.fromLocation,
    quantity: sign * input.quantity,
    unitCost: input.unitCost,
    type,
  }));

/** 404 for a missing order, otherwise a 409 naming its current status. */
async function statusError(processingId, code, session) {
  const order = await ProcessingOrder.findById(processingId, 'status').session(session).lean();
  if (!order) {
    return processingNotFound();
  }
  return conflict(code, `This processing is already ${order.status}`);
}

async function toPublicOrders(orders, includeCost) {
  await ProcessingOrder.populate(orders, POPULATE);
  return orders.map((order) => toPublicProcessingOrder(order, { includeCost }));
}

/** Newest first; `productId` matches an input or the output. */
async function listProcessingOrders({ page, limit, status, productId, includeCost }) {
  const filter = {};
  if (status) {
    filter.status = status;
  }
  if (productId) {
    filter.$or = [{ 'inputs.product': productId }, { 'output.product': productId }];
  }
  const { items, pagination } = await paginate(ProcessingOrder, filter, {
    page,
    limit,
    sort: { createdAt: -1, _id: -1 },
  });
  return { processingOrders: await toPublicOrders(items, includeCost), pagination };
}

async function getProcessingOrder({ processingId, includeCost }) {
  const order = await ProcessingOrder.findById(processingId).lean();
  if (!order) {
    throw processingNotFound();
  }
  const [processingOrder] = await toPublicOrders([order], includeCost);
  return processingOrder;
}

/** The inputs and the output, all active. Shop-only inputs cannot leave the warehouse. */
async function loadProducts({ fromLocation, inputs, outputProductId }, session) {
  const ids = [...inputs.map((input) => input.productId), outputProductId];
  const products = await Product.find(
    { _id: { $in: ids } },
    'name unitType shopOnly isActive avgCost',
  )
    .session(session)
    .lean();
  const byId = new Map(products.map((product) => [String(product._id), product]));

  const unavailable = ids.filter((id) => !byId.get(id)?.isActive);
  if (unavailable.length > 0) {
    throw badRequest(
      'PRODUCT_UNAVAILABLE',
      'Some products are missing or inactive',
      unavailable.map((productId) => ({ productId })),
    );
  }
  const shopOnly = inputs
    .map(({ productId }) => byId.get(productId))
    .filter((product) => product.shopOnly);
  if (fromLocation === 'warehouse' && shopOnly.length > 0) {
    throw badRequest(
      'SHOP_ONLY_PRODUCT',
      'Shop-only products are not kept in the warehouse',
      shopOnly.map((product) => ({ productId: String(product._id), productName: product.name })),
    );
  }
  return byId;
}

/**
 * A mix by weight or volume cannot use more than it makes: its items in the output's unit type
 * (other items, such as oil by the litre in a masala by the kg, are not counted) add up to at most
 * `plannedQuantity`. Pieces are not limited: 3 soaps can make 1 gift pack.
 */
function assertMixFits({ kind, plannedQuantity, lines, output }) {
  if (kind !== 'mix' || plannedQuantity === undefined || output.unitType === 'piece') {
    return;
  }
  const used = lines
    .filter((line) => line.unitType === output.unitType)
    .reduce((total, line) => total + line.quantity, 0);
  if (used > plannedQuantity) {
    throw badRequest(
      'MIX_OVER_QUANTITY',
      'The items add up to more than the quantity to make. Lower them.',
      [{ used, plannedQuantity }],
    );
  }
}

async function recordProcessingOrder(
  {
    userId,
    clientRequestId,
    fromLocation,
    inputs,
    outputProductId,
    kind = inputs.length === 1 ? 'single' : 'mix',
    plannedQuantity,
    processor,
    note,
  },
  session,
) {
  const products = await loadProducts({ fromLocation, inputs, outputProductId }, session);
  const lines = inputs.map(({ productId, quantity }) => {
    const { _id, name, unitType, avgCost } = products.get(productId);
    return { product: _id, productName: name, unitType, quantity, unitCost: avgCost };
  });
  const output = products.get(outputProductId);
  assertMixFits({ kind, plannedQuantity, lines, output });

  const [order] = await ProcessingOrder.create(
    [
      {
        processingNumber: await nextNumber('processing', 'PRC', { session }),
        fromLocation,
        inputs: lines,
        inputValue: lines.reduce(
          (total, line) => total + lineTotal(line.quantity, line.unitCost, line.unitType),
          0,
        ),
        output: { product: output._id, productName: output.name, unitType: output.unitType },
        kind,
        plannedQuantity: plannedQuantity ?? null,
        processor,
        note,
        createdBy: userId,
        clientRequestId,
      },
    ],
    { session },
  );
  await applyStockChanges(inputChanges(order, -1, 'processing_out'), {
    session,
    userId,
    ref: refOf(order),
    clientRequestId,
  });
  await recordAudit(
    {
      actorId: userId,
      action: 'processing.create',
      entityType: 'processing',
      entityId: order._id,
      entityLabel: labelOf(order),
      changes: [
        { field: 'fromLocation', from: null, to: fromLocation },
        { field: 'inputValue', from: null, to: order.inputValue },
      ],
    },
    { session },
  );
  return order;
}

/**
 * Sends products to be processed: they leave stock at `fromLocation` in one transaction, valued
 * at their avgCost. Replaying the same `clientRequestId` returns the recorded order.
 */
async function createProcessingOrder({ userId, clientRequestId, includeCost, ...fields }) {
  const { doc, replayed } = await withIdempotency(
    ProcessingOrder,
    { clientRequestId, userId },
    () =>
      runInTransaction((session) =>
        recordProcessingOrder({ userId, clientRequestId, ...fields }, session),
      ),
  );
  const [processingOrder] = await toPublicOrders([doc], includeCost);
  return { processingOrder, replayed };
}

/** The output product as a document, active and allowed at `toLocation`. */
async function loadOutput(order, toLocation, session) {
  const productId = String(order.output.product);
  const product = await Product.findById(productId).session(session);
  if (!product?.isActive) {
    throw badRequest('PRODUCT_UNAVAILABLE', 'The product to receive is missing or inactive', [
      { productId },
    ]);
  }
  if (product.shopOnly && toLocation === 'warehouse') {
    throw badRequest('SHOP_ONLY_PRODUCT', 'Shop-only products are not kept in the warehouse', [
      { productId, productName: product.name },
    ]);
  }
  return product;
}

/**
 * The output's cost per price unit (the inputs' value plus the charge over the received
 * quantity) and its new avgCost over its stock at both locations. A total of 0 is an unknown
 * cost, so the avgCost stays.
 */
async function receivedCost({ order, product, processingCost, receivedQuantity }, session) {
  const totalCost = order.inputValue + processingCost;
  if (totalCost === 0) {
    return { unitCost: 0, avgCost: product.avgCost };
  }
  const unitCost = mulDivRound(totalCost, PRICE_UNIT_SIZE[product.unitType], receivedQuantity);
  const rows = await Stock.find({ product: product._id }, 'quantity').session(session).lean();
  const avgCost = weightedAverageCost({
    onHand: rows.reduce((total, row) => total + row.quantity, 0),
    avgCost: product.avgCost,
    quantity: receivedQuantity,
    unitCost,
  });
  return { unitCost, avgCost };
}

/** Weight lost at the mill, when every input is in the output's unit type; may be negative. */
function kaatOf(order, receivedQuantity) {
  if (order.inputs.some((input) => input.unitType !== order.output.unitType)) {
    return null;
  }
  return order.inputs.reduce((total, input) => total + input.quantity, 0) - receivedQuantity;
}

async function recordReceipt(
  {
    userId,
    processingId,
    clientRequestId,
    receivedQuantity,
    toLocation,
    processingCost = 0,
    accountId,
    expiryDate,
    salePrice,
    note = '',
  },
  session,
) {
  const order = await ProcessingOrder.findOneAndUpdate(
    { _id: processingId, status: 'in_process' },
    {
      $set: {
        status: 'received',
        receivedBy: userId,
        receivedAt: new Date(),
        receiveRequestId: clientRequestId,
      },
    },
    { returnDocument: 'after', session },
  );
  if (!order) {
    // A replay of the receipt that already went through changes nothing.
    const query = { _id: processingId, receiveRequestId: clientRequestId };
    if (await ProcessingOrder.exists(query).session(session)) {
      return;
    }
    throw await statusError(processingId, 'PROCESSING_NOT_RECEIVABLE', session);
  }

  const product = await loadOutput(order, toLocation, session);
  const { unitCost, avgCost } = await receivedCost(
    { order, product, processingCost, receivedQuantity },
    session,
  );
  // A known cost is also the last cost, as on a purchase.
  const costs = unitCost > 0 ? { avgCost, lastCost: unitCost } : { avgCost };
  await Product.updateOne({ _id: product._id }, { $set: costs }, { session });
  const expiry = expiryDate ? toDate(expiryDate) : null;
  await applyStockChanges(
    [
      {
        productId: product._id,
        productName: product.name,
        location: toLocation,
        quantity: receivedQuantity,
        type: 'processing_in',
        unitCost,
        // An unknown cost closes pending sale costs at their provisional cost.
        pendingUnitCost: unitCost || null,
        expiryDate: expiry,
      },
    ],
    { session, userId, ref: refOf(order), clientRequestId },
  );

  if (accountId) {
    const paidTo = order.processor ? `, ${order.processor}` : '';
    const entry = await postAccountEntry(
      {
        accountId,
        amount: -processingCost,
        type: 'processing',
        note: `Processing charge, ${order.processingNumber}${paidTo}`,
        ref: refOf(order),
        userId,
      },
      session,
    );
    order.account = accountId;
    order.accountEntry = entry._id;
  }
  if (salePrice !== undefined && salePrice !== product.salePrice) {
    order.salePrice = { from: product.salePrice, to: salePrice };
    await applyPrices([{ product, unit: null, price: salePrice }], userId, session);
  }

  const kaat = kaatOf(order, receivedQuantity);
  order.set({
    receivedQuantity,
    toLocation,
    kaat,
    processingCost,
    unitCost,
    expiryDate: expiry,
    receiveNote: note,
  });
  await order.save({ session });
  const { unitType } = order.output;
  await recordAudit(
    {
      actorId: userId,
      action: 'processing.receive',
      entityType: 'processing',
      entityId: order._id,
      entityLabel: labelOf(order),
      changes: [
        { field: 'receivedQuantity', from: null, to: receivedQuantity, unitType },
        ...(kaat === null ? [] : [{ field: 'kaat', from: null, to: kaat, unitType }]),
        { field: 'avgCost', from: product.avgCost, to: avgCost },
      ],
    },
    { session },
  );
}

/**
 * Receives the output in one transaction: stock in at the inputs' value plus the mill's charge,
 * the charge paid from an account and a new sale price when given. Replaying the same
 * `clientRequestId` returns the received order unchanged.
 */
async function receiveProcessingOrder({ processingId, includeCost, ...receipt }) {
  await runInTransaction((session) => recordReceipt({ processingId, ...receipt }, session));
  return getProcessingOrder({ processingId, includeCost });
}

/** Puts every input back where it was sent from, at the cost it left with, in one transaction. */
async function cancelProcessingOrder({ userId, processingId, reason = '', includeCost }) {
  await runInTransaction(async (session) => {
    const order = await ProcessingOrder.findOneAndUpdate(
      { _id: processingId, status: 'in_process' },
      {
        $set: {
          status: 'cancelled',
          cancelReason: reason,
          cancelledBy: userId,
          cancelledAt: new Date(),
        },
      },
      { returnDocument: 'after', session, lean: true },
    );
    if (!order) {
      throw await statusError(processingId, 'PROCESSING_NOT_CANCELLABLE', session);
    }

    await applyStockChanges(
      // Stock put back without a cost closes pending sale costs at their provisional cost.
      inputChanges(order, 1, 'processing_return').map((change) => ({
        ...change,
        pendingUnitCost: change.unitCost || null,
      })),
      { session, userId, ref: refOf(order) },
    );
    await recordAudit(
      {
        actorId: userId,
        action: 'processing.cancel',
        entityType: 'processing',
        entityId: order._id,
        entityLabel: labelOf(order),
        changes: [{ field: 'status', from: 'in_process', to: 'cancelled' }],
      },
      { session },
    );
  });
  return getProcessingOrder({ processingId, includeCost });
}

module.exports = {
  listProcessingOrders,
  getProcessingOrder,
  createProcessingOrder,
  receiveProcessingOrder,
  cancelProcessingOrder,
};
