const { Types } = require('mongoose');
const { recordAudit } = require('../lib/audit');
const { badRequest, conflict, notFound, isDuplicateKeyError } = require('../lib/errors');
const { withIdempotency } = require('../lib/idempotency');
const { paginate } = require('../lib/pagination');
const { lineTotal, unitPrice, roundToCash, mulDivRound, splitByWeight } = require('../lib/pricing');
const { escapeRegex } = require('../lib/search');
const { runInTransaction } = require('../lib/transaction');
const { zonedDayRange } = require('../lib/dates');
const { nextNumber } = require('../models/Counter');
const { OnlineOrder } = require('../models/OnlineOrder');
const { Product } = require('../models/Product');
const { Sale, toPublicSale, toPublicReturn, toPublicSaleSummary } = require('../models/Sale');
const { SaleCostAdjustment, toPublicCostAdjustment } = require('../models/SaleCostAdjustment');
const { User, MANAGEMENT_ROLES, canSeeCost, hasAccess } = require('../models/User');
const { cancelPendingCosts, recordShortfall } = require('./cost-pending.service');
const { applyStockChanges, getStockLevels } = require('./stock.service');
const { getSettings } = require('./settings.service');
const { chargeCredit, reverseCredit } = require('./customer.service');
const { recordDrawerEntry } = require('./drawer.service');
const { postAccountEntry } = require('./money-account.service');

const MAX_LINE_QUANTITY = 1_000_000;
const NO_RECEIPT_REASON = 'Returned without a receipt';
const PRODUCT_FIELDS = 'name unitType shopOnly salePrice units avgCost isActive';

const isManagement = (actor) => MANAGEMENT_ROLES.includes(actor.role);
// Management, and a cashier given refunds or reports, see every cashier's sales on any day.
const seesAllSales = (actor) => hasAccess(actor, ['voidsAndReturns', 'reports']);

const saleNotFound = () => notFound('SALE_NOT_FOUND', 'Sale not found');
// Shop365 owns an online order: a void or return happens there, never at the till.
const onlineSaleLocked = () =>
  conflict('ONLINE_SALE_LOCKED', 'An online sale cannot be voided or returned at the till');
// The name an online sale shows where a till sale shows its cashier.
const ONLINE_SELLER_NAME = 'Shop365 online';

/** Whole local days `dateFrom`..`dateTo` (today when both are missing) as a `createdAt` filter. */
async function daysFilter({ dateFrom, dateTo } = {}) {
  const { timezone } = await getSettings();
  const { start, end } = zonedDayRange({ dateFrom, dateTo, timeZone: timezone });
  return { $gte: start, $lt: end };
}

// Offline the till's prices stand, so another total is the till's arithmetic, not a price change.
const totalMismatch = (total) =>
  badRequest('TOTAL_MISMATCH', 'The total does not match the items', { total });

// Audit row: a void or return is refunded by the sale's own payment method.
const refundMethodChange = (sale) => ({
  field: 'paymentMethod',
  from: null,
  to: sale.paymentMethod ?? 'cash',
});

async function findActorName(userId) {
  const user = await User.findById(userId, 'name').lean();
  return user.name;
}

/**
 * Active products for the requested ids (inactive ones too when `includeInactive`, for a bill made
 * offline before the product was deactivated), or PRODUCT_UNAVAILABLE listing the others.
 */
async function loadSellableProducts(productIds, { includeInactive = false } = {}) {
  const uniqueIds = [...new Set(productIds)];
  const products = await Product.find({ _id: { $in: uniqueIds } }, PRODUCT_FIELDS).lean();
  const byId = new Map(products.map((product) => [String(product._id), product]));

  const isAvailable = (product) => product && (includeInactive || product.isActive);
  const unavailable = uniqueIds.filter((id) => !isAvailable(byId.get(id)));
  if (unavailable.length > 0) {
    throw badRequest(
      'PRODUCT_UNAVAILABLE',
      'Some products are no longer available',
      unavailable.map((productId) => ({ productId })),
    );
  }
  return byId;
}

/** Today's price of a line: the unit's price, or the product rate (per kg, L or piece). */
const currentPrice = (product, unit) => (unit ? unitPrice(unit, product) : product.salePrice);

/**
 * Prices one request line at today's price, or at the `unitPrice` an offline till charged.
 * A unit charged below today's regular (automatic) price is on offer and keeps that price.
 * The line's item `discount` (Rs) comes off its total; it may not be more than the line.
 */
function priceLine(item, product, index) {
  const base = { product: product._id, name: product.name, unitType: product.unitType };
  let line;

  if (item.unitId) {
    const unit = product.units.find((candidate) => String(candidate._id) === item.unitId);
    if (!unit) {
      throw badRequest('UNIT_NOT_FOUND', 'This unit no longer exists for the product', [
        { productId: item.productId, unitId: item.unitId },
      ]);
    }
    const price = item.unitPrice ?? currentPrice(product, unit);
    const regularPrice = lineTotal(unit.quantity, product.salePrice, product.unitType);
    // Only an offer unit (own price set) saves; an offline Regular sold before a rate rise does not.
    const onOffer = Number.isInteger(unit.priceOverride) && price < regularPrice;
    line = {
      ...base,
      unitId: unit._id,
      unitLabel: unit.label,
      barcode: unit.barcode ?? null,
      count: item.count,
      quantity: unit.quantity * item.count,
      unitPrice: price,
      ...(onOffer && { regularPrice }),
      lineTotal: price * item.count,
    };
  } else {
    const price = item.unitPrice ?? currentPrice(product);
    line = {
      ...base,
      quantity: item.quantity,
      unitPrice: price,
      lineTotal: lineTotal(item.quantity, price, product.unitType),
    };
  }

  if (line.quantity > MAX_LINE_QUANTITY) {
    throw badRequest('VALIDATION_ERROR', 'Please check the highlighted fields', [
      { field: `items.${index}.count`, message: 'Quantity is too large' },
    ]);
  }
  const discount = item.discount ?? 0;
  if (discount > line.lineTotal) {
    throw badRequest('DISCOUNT_NOT_ALLOWED', `The discount on ${product.name} is more than its price`);
  }
  return {
    ...line,
    ...(discount > 0 && { discount, lineTotal: line.lineTotal - discount }),
    lineCost: lineTotal(line.quantity, product.avgCost, product.unitType),
  };
}

/** One signed change per product at `location`, so a product on several lines is checked once. */
function stockChanges(lines, sign, type, location = 'shop') {
  const byProduct = new Map();
  for (const line of lines) {
    const key = String(line.product);
    const change = byProduct.get(key) ?? {
      productId: key,
      productName: line.name,
      location,
      quantity: 0,
      type,
    };
    change.quantity += sign * line.quantity;
    byProduct.set(key, change);
  }
  return [...byProduct.values()].filter((change) => change.quantity !== 0);
}

/**
 * Splits each product's sold quantity: the shop stock first, then the warehouse (the shop for a
 * shop-only product), even below zero. Without `allowShortStock` a product short in the shop
 * throws INSUFFICIENT_STOCK with both locations' stock.
 * `shortBy` holds, per product, how much is sold beyond its total stock at both locations.
 */
async function planSaleStock(lines, products, allowShortStock, session) {
  const sold = stockChanges(lines, -1, 'sale');
  const levels = await getStockLevels(
    sold.map((change) => change.productId),
    { session },
  );
  const changes = [];
  const shortages = [];
  const fromWarehouse = new Map();
  const shortBy = new Map();
  for (const change of sold) {
    const needed = -change.quantity;
    const { shop, warehouse } = levels.get(change.productId);
    // Stock already below zero was sold by earlier sales, so only this sale's part counts.
    const short = Math.max(needed - Math.max(shop.quantity + warehouse.quantity, 0), 0);
    if (short > 0) {
      shortBy.set(change.productId, short);
    }
    const fromShop = Math.min(needed, Math.max(shop.quantity, 0));
    const rest = needed - fromShop;
    const { shopOnly } = products.get(change.productId);
    if (rest === 0) {
      changes.push(change);
    } else if (!allowShortStock) {
      shortages.push({
        productId: change.productId,
        productName: change.productName,
        location: 'shop',
        requested: needed,
        available: shop.quantity,
        warehouseAvailable: shopOnly ? 0 : warehouse.quantity,
        shopOnly,
      });
    } else if (shopOnly) {
      changes.push({ ...change, allowNegative: true });
    } else {
      if (fromShop > 0) {
        changes.push({ ...change, quantity: -fromShop });
      }
      changes.push({ ...change, location: 'warehouse', quantity: -rest, allowNegative: true });
      fromWarehouse.set(change.productId, rest);
    }
  }

  if (shortages.length > 0) {
    throw conflict('INSUFFICIENT_STOCK', 'Not enough stock in the shop for some items', shortages);
  }
  return { changes, fromWarehouse, shortBy };
}

/**
 * Sets `field` on the last lines of each product to their share of its quantity in `byProduct`:
 * what came from the warehouse (for a void) or was sold beyond stock (a pending cost).
 */
function withSharesFromLast(lines, byProduct, field) {
  const left = new Map(byProduct);
  const shared = [...lines];
  for (let index = shared.length - 1; index >= 0; index -= 1) {
    const key = String(shared[index].product);
    const share = Math.min(shared[index].quantity, left.get(key) ?? 0);
    if (share > 0) {
      shared[index] = { ...shared[index], [field]: share };
      left.set(key, left.get(key) - share);
    }
  }
  return shared;
}

/** One `sale.offline_price` audit entry for the lines charged at another price than today's. */
async function auditOfflinePrices({ actor, sale, lines, products }, session) {
  const changes = lines.flatMap((line) => {
    const product = products.get(String(line.product));
    const unit =
      line.unitId && product.units.find((candidate) => candidate._id.equals(line.unitId));
    const price = currentPrice(product, unit);
    const field = unit ? `${line.name} ${line.unitLabel}` : line.name;
    return price === line.unitPrice ? [] : [{ field, from: price, to: line.unitPrice }];
  });
  if (changes.length === 0) {
    return;
  }
  await recordAudit({ actorId: actor.userId, action: 'sale.offline_price', entityType: 'sale', entityId: sale._id, entityLabel: sale.invoiceNo, changes }, { session });
}

const overCap = (discount, amount, percent) => BigInt(discount) * 100n > BigInt(amount) * BigInt(percent);

/** A cashier gives at most `maxCashierDiscountPercent` off each item; managers have no limit. */
function checkLineDiscounts({ actor, lines, maxCashierDiscountPercent }) {
  if (isManagement(actor)) {
    return;
  }
  const over = lines.find(
    (line) => line.discount > 0 && overCap(line.discount, line.lineTotal + line.discount, maxCashierDiscountPercent),
  );
  if (over) {
    throw badRequest(
      'DISCOUNT_NOT_ALLOWED',
      `Cashiers can give at most ${maxCashierDiscountPercent}% off an item (${over.name})`,
    );
  }
}

/**
 * No discount may sell below the average cost, for anyone: an item discount may not take its
 * line below the line's cost, nor the bill discount the bill below its cost. A cost not known
 * yet (0) does not limit. A line already priced below cost may be sold, just not discounted.
 * The message never shows the cost (a cashier may not be allowed to see it).
 */
function checkDiscountsAboveCost({ lines, subtotal, discount }) {
  const below = lines.filter((line) => line.discount > 0 && line.lineTotal < line.lineCost);
  if (below.length > 0) {
    throw badRequest(
      'DISCOUNT_BELOW_COST',
      `The discount on ${below[0].name} takes it below its cost. Give less.`,
      below.map((line) => ({ productId: String(line.product) })),
    );
  }
  const cost = lines.reduce((sum, line) => sum + line.lineCost, 0);
  if (discount > 0 && subtotal - discount < cost) {
    throw badRequest('DISCOUNT_BELOW_COST', 'The bill discount takes the bill below its cost. Give less.');
  }
}

function checkDiscount({ actor, subtotal, discount, maxCashierDiscountPercent }) {
  if (discount > subtotal) {
    throw badRequest('DISCOUNT_NOT_ALLOWED', 'The discount cannot be more than the subtotal');
  }
  const overCashierCap = overCap(discount, subtotal, maxCashierDiscountPercent);
  if (!isManagement(actor) && overCashierCap) {
    throw badRequest(
      'DISCOUNT_NOT_ALLOWED',
      `Cashiers can give at most ${maxCashierDiscountPercent}% discount`,
    );
  }
}

/**
 * Prices the cart, checks totals and cash, then records the sale and its stock in one transaction.
 * An `offline` sale ({ offlineNo, soldAt }) keeps the till's prices and is dated when it was sold.
 */
async function recordSale({
  actor,
  clientRequestId,
  items,
  discount,
  paymentMethod = 'cash',
  paymentReference = null,
  cashReceived,
  expectedTotal,
  customerId,
  creditAmount = 0,
  allowShortStock = false,
  offline = null,
}) {
  const [products, settings, cashierName] = await Promise.all([
    loadSellableProducts(
      items.map((item) => item.productId),
      { includeInactive: offline !== null },
    ),
    getSettings(),
    findActorName(actor.userId),
  ]);

  const lines = items.map((item, index) => priceLine(item, products.get(item.productId), index));
  checkLineDiscounts({
    actor,
    lines,
    maxCashierDiscountPercent: settings.maxCashierDiscountPercent,
  });
  const subtotal = lines.reduce((sum, line) => sum + line.lineTotal, 0);
  checkDiscount({
    actor,
    subtotal,
    discount,
    maxCashierDiscountPercent: settings.maxCashierDiscountPercent,
  });
  // An offline bill is already paid; it syncs even if the cost moved since the till priced it.
  if (!offline) {
    checkDiscountsAboveCost({ lines, subtotal, discount });
  }

  const { total, roundOff } = roundToCash(subtotal - discount);
  if (expectedTotal !== total) {
    throw offline
      ? totalMismatch(total)
      : conflict('PRICE_CHANGED', 'Prices have changed. Please check the bill again.', { total });
  }
  if (creditAmount > total) {
    throw badRequest('CREDIT_EXCEEDS_TOTAL', 'The khata amount cannot be more than the total');
  }
  // The customer pays the rest of the total by the payment method.
  const amountDue = total - creditAmount;
  const isCash = paymentMethod === 'cash';
  if (isCash && cashReceived < amountDue) {
    throw badRequest('CASH_INSUFFICIENT', 'Cash received is less than the total');
  }
  if (!isCash && cashReceived !== undefined && cashReceived !== amountDue) {
    throw badRequest(
      'PAYMENT_AMOUNT_MISMATCH',
      'A non-cash payment must be exactly the amount due',
      { amountDue },
    );
  }

  const saleId = new Types.ObjectId();
  return runInTransaction(async (session) => {
    const customer = customerId
      ? await chargeCredit({ customerId, amount: creditAmount }, session)
      : null;
    const invoiceNo = await nextNumber('sale', 'INV', { session });
    const { changes, fromWarehouse, shortBy } = await planSaleStock(
      lines,
      products,
      allowShortStock,
      session,
    );
    const { balances } = await applyStockChanges(changes, {
      session,
      userId: actor.userId,
      ref: { kind: 'sale', id: saleId },
      clientRequestId,
    });
    const [sale] = await Sale.create(
      [
        {
          _id: saleId,
          invoiceNo,
          clientRequestId,
          cashier: actor.userId,
          cashierName,
          items: withSharesFromLast(
            withSharesFromLast(lines, fromWarehouse, 'warehouseQuantity'),
            shortBy,
            'costPending',
          ),
          subtotal,
          discount,
          roundOff,
          total,
          paymentMethod,
          paymentReference: isCash ? null : paymentReference,
          cashReceived: isCash ? cashReceived : 0,
          change: isCash ? cashReceived - amountDue : 0,
          customer: customer?._id ?? null,
          customerName: customer?.name ?? null,
          creditAmount,
          customerBalance: customer?.balance ?? null,
          ...(offline && {
            offlineNo: offline.offlineNo,
            syncedAt: new Date(),
            createdAt: offline.soldAt,
          }),
        },
      ],
      { session },
    );
    await recordShortfall({ sale, products }, session);
    await recordDrawerEntry(
      {
        cashier: actor.userId,
        method: paymentMethod,
        amount: total - creditAmount,
        kind: 'sale',
        ref: { kind: 'sale', id: saleId, label: invoiceNo },
      },
      session,
    );
    if (offline) {
      await auditOfflinePrices({ actor, sale, lines, products }, session);
    }
    const stock = balances
      .filter((balance) => balance.location === 'shop')
      .map((balance) => ({ productId: String(balance.productId), shopQuantity: balance.quantity }));
    return { sale, stock };
  });
}

/** Current shop quantities of a sale's products, for a replayed request. */
async function currentShopStock(sale) {
  const productIds = [...new Set(sale.items.map((item) => String(item.product)))];
  const levels = await getStockLevels(productIds);
  return productIds.map((productId) => ({
    productId,
    shopQuantity: levels.get(productId).shop.quantity,
  }));
}

/** POS checkout. Replaying the same `clientRequestId` returns the recorded sale. */
async function createSale({ actor, clientRequestId, ...cart }) {
  let stock;
  const { doc, replayed } = await withIdempotency(
    Sale,
    { clientRequestId, userId: actor.userId, userField: 'cashier' },
    async () => {
      const result = await recordSale({ actor, clientRequestId, ...cart });
      stock = result.stock;
      return result.sale;
    },
  );

  return {
    sale: toPublicSale(doc, { includeCost: await canSeeCost(actor) }),
    stock: replayed ? await currentShopStock(doc) : stock,
    replayed,
  };
}

/**
 * Syncs a cash sale the till made offline: at the till's prices (also for a product deactivated
 * since), never refused for stock, with the next invoice number. Replays return the recorded sale.
 */
async function createOfflineSale({ actor, offlineNo, soldAt, ...cart }) {
  try {
    return await createSale({
      actor,
      ...cart,
      allowShortStock: true,
      offline: { offlineNo, soldAt },
    });
  } catch (error) {
    if (isDuplicateKeyError(error, 'offlineNo')) {
      throw conflict('OFFLINE_NO_TAKEN', 'This offline bill was already synced');
    }
    throw error;
  }
}

/** Sales list, newest first. Other cashiers only ever see their own sales from today. */
async function listSales({
  actor,
  page,
  limit,
  dateFrom,
  dateTo,
  cashierId,
  status,
  paymentMethod,
  channel,
  search,
}) {
  const filter = {};
  const allSales = await seesAllSales(actor);
  const cashier = allSales ? cashierId : actor.userId;
  if (cashier) {
    filter.cashier = cashier;
  }
  if (status) {
    filter.status = status;
  }
  if (paymentMethod) {
    // Older sales have no method and count as cash.
    filter.paymentMethod = paymentMethod === 'cash' ? { $in: ['cash', null] } : paymentMethod;
  }
  if (channel) {
    // Older sales have no channel and are till sales.
    filter.channel = channel === 'till' ? { $in: ['till', null] } : channel;
  }
  if (search) {
    // An exact offline slip or Shop365 order number (both upper case) finds its invoice.
    filter.$or = [
      { invoiceNo: new RegExp(escapeRegex(search), 'i') },
      { offlineNo: search.toUpperCase() },
      { 'online.number': search.toUpperCase() },
    ];
  }
  // Such a cashier sees only today's sales, whatever dates are asked for.
  if (!allSales) {
    filter.createdAt = await daysFilter();
  } else if (dateFrom || dateTo) {
    filter.createdAt = await daysFilter({ dateFrom, dateTo });
  }

  const { items, pagination } = await paginate(Sale, filter, {
    page,
    limit,
    sort: { createdAt: -1, _id: -1 },
  });
  return { sales: items.map(toPublicSaleSummary), pagination };
}

/**
 * One sale. To a cashier limited to their own, another's sale or one from before today looks
 * missing. Users who may see cost also get its cost adjustments, oldest first.
 */
async function getSale({ actor, saleId }) {
  const sale = await Sale.findById(saleId).lean();
  if (!sale) {
    throw saleNotFound();
  }
  if (!(await seesAllSales(actor))) {
    const today = await daysFilter();
    const ownToday =
      String(sale.cashier) === actor.userId && sale.createdAt >= today.$gte && sale.createdAt < today.$lt;
    if (!ownToday) {
      throw saleNotFound();
    }
  }
  if (!(await canSeeCost(actor))) {
    return toPublicSale(sale);
  }
  const adjustments = await SaleCostAdjustment.find({ sale: sale._id })
    .sort({ createdAt: 1, _id: 1 })
    .lean();
  return {
    ...toPublicSale(sale, { includeCost: true }),
    costAdjustments: adjustments.map(toPublicCostAdjustment),
  };
}

/** Cancels a completed sale without returns and puts its stock back where it came from. */
async function voidSale({ actor, saleId, reason }) {
  const byName = await findActorName(actor.userId);

  const sale = await runInTransaction(async (session) => {
    // Its pending costs end before its stock comes back; first, so the sale read below shows it.
    await cancelPendingCosts({ saleId, userId: actor.userId }, session);
    const voided = await Sale.findOneAndUpdate(
      {
        _id: saleId,
        status: 'completed',
        'returns.0': { $exists: false },
        channel: { $ne: 'online' },
      },
      {
        $set: {
          status: 'voided',
          void: { at: new Date(), by: actor.userId, byName, reason },
        },
      },
      { returnDocument: 'after', session, lean: true },
    );
    if (!voided) {
      const existing = await Sale.findById(saleId, 'channel').session(session).lean();
      if (!existing) {
        throw saleNotFound();
      }
      if (existing.channel === 'online') {
        throw onlineSaleLocked();
      }
      throw conflict('SALE_NOT_VOIDABLE', 'Only a completed sale without returns can be voided');
    }
    if (voided.creditAmount > 0) {
      voided.void.creditReversed = await reverseCredit(voided.customer, voided.creditAmount, session);
      await Sale.updateOne(
        { _id: voided._id },
        { $set: { 'void.creditReversed': voided.void.creditReversed } },
        { session },
      );
    }
    // The money taken for the bill goes back out of its cashier's drawer; khata was reversed above.
    await recordDrawerEntry(
      {
        cashier: voided.cashier,
        method: voided.paymentMethod ?? 'cash',
        amount: -(voided.total - (voided.creditAmount ?? 0)),
        kind: 'sale_void',
        ref: { kind: 'sale', id: voided._id, label: voided.invoiceNo },
      },
      session,
    );
    const fromWarehouse = (item) => item.warehouseQuantity ?? 0;
    const changes = [
      ...stockChanges(
        voided.items.map((item) => ({ ...item, quantity: item.quantity - fromWarehouse(item) })),
        1,
        'sale_void',
      ),
      ...stockChanges(
        voided.items.map((item) => ({ ...item, quantity: fromWarehouse(item) })),
        1,
        'sale_void',
        'warehouse',
      ),
    ];
    await applyStockChanges(changes, {
      session,
      userId: actor.userId,
      ref: { kind: 'sale', id: voided._id, label: voided.invoiceNo },
    });
    await recordAudit({ actorId: actor.userId, action: 'sale.void', entityType: 'sale', entityId: voided._id, entityLabel: voided.invoiceNo, changes: [{ field: 'status', from: 'completed', to: 'voided' }, refundMethodChange(voided)] }, { session });
    return voided;
  });

  return toPublicSale(sale, { includeCost: await canSeeCost(actor) });
}

/** What the first `quantity` of a line paid: its share of the line, then of the paid total. */
function paidShare(sale, line, quantity) {
  if (sale.subtotal === 0) {
    return 0;
  }
  const lineShare = mulDivRound(line.lineTotal, quantity, line.quantity);
  return mulDivRound(lineShare, sale.total, sale.subtotal);
}

/**
 * Refund and cost of returning `quantity` more of a line, as cumulative differences, so returns
 * in several steps add up exactly to a full return (cash rounding included). The cost is the
 * line's cost now (with its settled adjustments), less what earlier returns already took back.
 */
function returnAmounts(sale, line, quantity) {
  const before = line.returnedQuantity;
  const after = before + quantity;
  // Rounding of settlements at a near-zero cost could dip it below 0, which mulDivRound refuses.
  const lineCost = Math.max(line.lineCost + (line.costAdjustment ?? 0), 0);
  const returnedCost = sale.returns
    .flatMap((saleReturn) => saleReturn.items)
    .filter((item) => item.lineId.equals(line._id))
    .reduce((sum, item) => sum + item.cost, 0);
  return {
    refund: paidShare(sale, line, after) - paidShare(sale, line, before),
    cost: mulDivRound(lineCost, after, line.quantity) - returnedCost,
  };
}

/** A return of a khata sale lowers the sale's unreturned credit first; the rest is cash. */
async function returnCredit(sale, refundTotal, session) {
  const returnedCredit = sale.returns.reduce((sum, item) => sum + (item.creditRefund ?? 0), 0);
  const creditLeft = (sale.creditAmount ?? 0) - returnedCredit;
  if (!sale.customer || creditLeft <= 0) {
    return 0;
  }
  return reverseCredit(sale.customer, Math.min(refundTotal, creditLeft), session);
}

/**
 * Pairs each requested line with the sold line and its stored return item,
 * or throws when a line is unknown or would be over-returned.
 */
function buildReturnItems(sale, items) {
  const lines = new Map(sale.items.map((line) => [String(line._id), line]));
  const invalid = [];
  const exceeded = [];

  const entries = items.map((item, index) => {
    const line = lines.get(item.lineId);
    if (!line) {
      invalid.push({ field: `items.${index}.lineId`, message: 'This line is not part of the sale' });
      return null;
    }
    // A line sold as units (for example "Box of 8") is returned in whole units.
    if (line.unitId && item.quantity % (line.quantity / line.count) !== 0) {
      invalid.push({
        field: `items.${index}.quantity`,
        message: `Return whole "${line.unitLabel}" units`,
      });
    }
    const available = line.quantity - line.returnedQuantity;
    if (item.quantity > available) {
      exceeded.push({ lineId: item.lineId, requested: item.quantity, available });
    }
    return {
      line,
      returnItem: {
        lineId: line._id,
        quantity: item.quantity,
        ...returnAmounts(sale, line, item.quantity),
        restock: item.restock,
      },
    };
  });

  if (invalid.length > 0) {
    throw badRequest('VALIDATION_ERROR', 'Please check the highlighted fields', invalid);
  }
  if (exceeded.length > 0) {
    throw badRequest('RETURN_EXCEEDS_SOLD', 'You cannot return more than was sold', exceeded);
  }
  return entries;
}

/**
 * Records a (partial) return on a completed sale and restocks the lines marked
 * `restock`. The update only matches while every line still has enough unreturned
 * quantity, so concurrent returns can never return more than was sold.
 */
async function createReturn({ actor, saleId, items, reason }) {
  const createdByName = await findActorName(actor.userId);

  const sale = await runInTransaction(async (session) => {
    const current = await Sale.findById(saleId).session(session).lean();
    if (!current) {
      throw saleNotFound();
    }
    if (current.channel === 'online') {
      throw onlineSaleLocked();
    }
    if (current.status !== 'completed') {
      throw conflict('SALE_NOT_RETURNABLE', 'Only a completed sale can take returns');
    }

    const entries = buildReturnItems(current, items);
    const returnItems = entries.map((entry) => entry.returnItem);
    const refundTotal = returnItems.reduce((sum, item) => sum + item.refund, 0);
    const creditRefund = await returnCredit(current, refundTotal, session);
    const restocked = entries
      .filter(({ returnItem }) => returnItem.restock)
      .map(({ line, returnItem }) => ({ ...line, quantity: returnItem.quantity }));
    const backFromPending = restocked.filter((line) => line.costPending > 0);
    if (backFromPending.length > 0) {
      // Restocked pieces end their line's pending cost first; before the update, so it shows.
      await cancelPendingCosts(
        {
          saleId: current._id,
          quantities: new Map(backFromPending.map((line) => [String(line._id), line.quantity])),
          userId: actor.userId,
        },
        session,
      );
    }
    const updated = await Sale.findOneAndUpdate(
      {
        _id: current._id,
        status: 'completed',
        items: {
          $all: entries.map(({ line, returnItem }) => ({
            $elemMatch: {
              _id: line._id,
              returnedQuantity: { $lte: line.quantity - returnItem.quantity },
            },
          })),
        },
      },
      {
        $inc: Object.fromEntries(
          returnItems.map((item, index) => [`items.$[line${index}].returnedQuantity`, item.quantity]),
        ),
        $push: {
          returns: {
            items: returnItems,
            refundTotal,
            reason,
            createdBy: actor.userId,
            createdByName,
            createdAt: new Date(),
            creditRefund,
          },
        },
      },
      {
        arrayFilters: returnItems.map((item, index) => ({ [`line${index}._id`]: item.lineId })),
        returnDocument: 'after',
        session,
        lean: true,
      },
    );
    if (!updated) {
      throw badRequest('RETURN_EXCEEDS_SOLD', 'You cannot return more than was sold');
    }
    // The refund leaves the drawer of the bill's cashier, by the bill's payment method.
    await recordDrawerEntry(
      {
        cashier: current.cashier,
        method: current.paymentMethod ?? 'cash',
        amount: -(refundTotal - creditRefund),
        kind: 'refund',
        ref: { kind: 'sale', id: current._id, label: current.invoiceNo },
      },
      session,
    );

    if (restocked.length > 0) {
      await applyStockChanges(stockChanges(restocked, 1, 'sale_return'), {
        session,
        userId: actor.userId,
        ref: { kind: 'sale', id: current._id, label: current.invoiceNo },
      });
    }
    await recordAudit({ actorId: actor.userId, action: 'sale.return', entityType: 'sale', entityId: current._id, entityLabel: current.invoiceNo, changes: [{ field: 'refund', from: null, to: updated.returns.at(-1).refundTotal }, refundMethodChange(current)] }, { session });
    return updated;
  });

  return {
    sale: toPublicSale(sale, { includeCost: await canSeeCost(actor) }),
    return: toPublicReturn(sale.returns.at(-1)),
  };
}

/**
 * Prices the returned items at today's prices, then records the return bill and its stock.
 * An offline return (with `returnedAt`) keeps the till's prices and is dated when it was made.
 */
async function recordReturnWithoutReceipt({
  actor,
  clientRequestId,
  items,
  expectedTotal,
  reason = NO_RECEIPT_REASON,
  returnedAt = null,
}) {
  const offline = returnedAt !== null;
  const [products, actorName] = await Promise.all([
    loadSellableProducts(
      items.map((item) => item.productId),
      { includeInactive: offline },
    ),
    findActorName(actor.userId),
  ]);
  const lines = items.map((item, index) => {
    const line = priceLine(item, products.get(item.productId), index);
    return { ...line, _id: new Types.ObjectId(), returnedQuantity: line.quantity };
  });
  const subtotal = lines.reduce((sum, line) => sum + line.lineTotal, 0);
  const { total, roundOff } = roundToCash(subtotal);
  if (expectedTotal !== total) {
    throw offline
      ? totalMismatch(total)
      : conflict('PRICE_CHANGED', 'Prices have changed. Please check the return again.', { total });
  }
  const refunds = splitByWeight(
    total,
    lines.map((line) => line.lineTotal),
  );

  const saleId = new Types.ObjectId();
  // The bill and its return share one date; refund reports count returns by it.
  const createdAt = returnedAt ?? new Date();
  return runInTransaction(async (session) => {
    const invoiceNo = await nextNumber('sale_return', 'RFD', { session });
    await applyStockChanges(stockChanges(lines, 1, 'sale_return'), {
      session,
      userId: actor.userId,
      ref: { kind: 'sale', id: saleId, label: invoiceNo },
      clientRequestId,
    });
    const [sale] = await Sale.create(
      [
        {
          _id: saleId,
          invoiceNo,
          clientRequestId,
          cashier: actor.userId,
          cashierName: actorName,
          items: lines,
          subtotal,
          discount: 0,
          roundOff,
          total,
          paymentMethod: 'cash',
          cashReceived: 0,
          change: 0,
          status: 'return',
          createdAt,
          returns: [
            {
              items: lines.map((line, index) => ({
                lineId: line._id,
                quantity: line.quantity,
                refund: refunds[index],
                cost: line.lineCost,
                restock: true,
              })),
              refundTotal: total,
              reason,
              createdBy: actor.userId,
              createdByName: actorName,
              createdAt,
            },
          ],
        },
      ],
      { session },
    );
    await recordDrawerEntry(
      {
        cashier: actor.userId,
        method: 'cash',
        amount: -total,
        kind: 'refund',
        ref: { kind: 'sale', id: saleId, label: invoiceNo },
      },
      session,
    );
    await recordAudit({ actorId: actor.userId, action: 'sale.return', entityType: 'sale', entityId: saleId, entityLabel: invoiceNo, changes: [{ field: 'refund', from: null, to: total }, refundMethodChange(sale)] }, { session });
    return sale;
  });
}

/**
 * A return without a receipt: the items come back at today's prices (the till's, when synced
 * offline), are refunded in cash and go back on the shop stock. Saved as a `return` bill
 * (RFD-000001). Replays return the same bill.
 */
async function createReturnWithoutReceipt({ actor, clientRequestId, ...request }) {
  const { doc, replayed } = await withIdempotency(
    Sale,
    { clientRequestId, userId: actor.userId, userField: 'cashier' },
    () => recordReturnWithoutReceipt({ actor, clientRequestId, ...request }),
  );
  return { sale: toPublicSale(doc, { includeCost: await canSeeCost(actor) }), replayed };
}

// ---- Online sales (docs/ONLINE-STORE-FLOW.md 4.6) ----

/**
 * The sale lines of a delivered order's linked items, priced as Shop365 charged them and costed
 * at today's average cost like a till sale. Items without a POS product (or whose size is gone)
 * are `otherItems`: their money is in the bill, they take no stock.
 */
async function onlineSaleLines(order) {
  const productIds = [
    ...new Set(order.items.filter((item) => item.product).map((item) => String(item.product))),
  ];
  const products = await Product.find({ _id: { $in: productIds } }, PRODUCT_FIELDS).lean();
  const byId = new Map(products.map((product) => [String(product._id), product]));

  const lines = [];
  const otherItems = [];
  for (const item of order.items) {
    const product = item.product && byId.get(String(item.product));
    const unit = product && item.unit && product.units.find((u) => u._id.equals(item.unit));
    if (!product || item.baseQuantity <= 0 || (item.unit && !unit)) {
      const title = [item.title, item.sizeName].filter(Boolean).join(' ');
      otherItems.push({ title, quantity: item.quantity, lineTotal: item.lineTotal });
      continue;
    }
    lines.push({
      product: product._id,
      name: product.name,
      unitType: product.unitType,
      unitId: unit?._id ?? null,
      unitLabel: unit?.label ?? null,
      barcode: unit?.barcode ?? null,
      count: unit ? item.quantity : null,
      quantity: item.baseQuantity,
      unitPrice: item.unitPrice,
      lineTotal: item.lineTotal,
      lineCost: lineTotal(item.baseQuantity, product.avgCost, product.unitType),
    });
  }
  return { lines, otherItems, products: byId };
}

/** When the order was delivered: its last `delivered` step, or Shop365's last change. */
function deliveredAt(order) {
  const steps = order.statusHistory.filter((step) => step.status === 'delivered' && step.at);
  return steps.at(-1)?.at ?? order.remoteUpdatedAt;
}

/**
 * Turns a delivered Shop365 order into a sale on the Online channel, in one transaction: stock
 * leaves the shop (then the warehouse, even below zero, like an offline sale), the money goes
 * into `account`, and the order points at the sale so its items are no longer held. The
 * delivery fee is not in the sale, so item profit stays right: when the shop's own rider
 * delivered it goes into the account by itself, else it stays on Shop365. The shop's voucher is
 * the bill discount. No drawer, no cash count.
 */
async function recordOnlineSale({ order, account, userId }) {
  const { lines, otherItems, products } = await onlineSaleLines(order);
  const subtotal = [...lines, ...otherItems].reduce((sum, line) => sum + line.lineTotal, 0);
  const discount = Math.min(order.voucherDiscount ?? 0, subtotal);
  const deliveryFee = order.deliveryFee ?? 0;
  const deliveryIncome = order.deliveryMode === 'restaurant' ? deliveryFee : 0;
  const total = Math.max(0, order.total - deliveryFee);
  // Whatever Shop365 added that has no line here (for example extras) evens out the bill.
  const roundOff = total - (subtotal - discount);
  const soldAt = deliveredAt(order);
  const saleId = new Types.ObjectId();
  const clientRequestId = `online:${order.shop365Id}`;

  return runInTransaction(async (session) => {
    const invoiceNo = await nextNumber('sale', 'INV', { session });
    const { changes, fromWarehouse, shortBy } = await planSaleStock(lines, products, true, session);
    if (changes.length > 0) {
      await applyStockChanges(changes, {
        session,
        userId,
        ref: { kind: 'sale', id: saleId },
        clientRequestId,
      });
    }
    const [sale] = await Sale.create(
      [
        {
          _id: saleId,
          invoiceNo,
          clientRequestId,
          cashier: userId,
          cashierName: ONLINE_SELLER_NAME,
          // Like a till sale: the part taken from the warehouse, and a pending cost for what
          // was sold beyond the stock.
          items: withSharesFromLast(
            withSharesFromLast(lines, fromWarehouse, 'warehouseQuantity'),
            shortBy,
            'costPending',
          ),
          subtotal,
          discount,
          roundOff,
          total,
          paymentMethod: 'online',
          paymentReference: order.number,
          cashReceived: 0,
          change: 0,
          channel: 'online',
          online: {
            order: order._id,
            number: order.number,
            paymentMethod: order.paymentMethod,
            deliveryFee,
            deliveryIncome,
            account: account._id,
            accountName: account.name,
            otherItems,
          },
          createdAt: soldAt,
        },
      ],
      { session },
    );
    await recordShortfall({ sale, products }, session);
    const received = [
      { amount: total, note: `Shop365 order ${order.number}` },
      { amount: deliveryIncome, note: `Delivery of Shop365 order ${order.number}` },
    ];
    for (const { amount, note } of received.filter((entry) => entry.amount > 0)) {
      await postAccountEntry(
        {
          accountId: account._id,
          amount,
          type: 'sales',
          occurredAt: soldAt,
          note,
          ref: { kind: 'sale', id: saleId, label: invoiceNo },
          userId,
        },
        session,
      );
    }
    const linked = await OnlineOrder.updateOne(
      { _id: order._id, sale: null },
      { $set: { sale: saleId, saleInvoiceNo: invoiceNo, saleError: null } },
      { session },
    );
    if (linked.modifiedCount !== 1) {
      throw conflict('ONLINE_SALE_EXISTS', 'This online order is already a sale');
    }
    await recordAudit(
      {
        actorId: userId,
        action: 'online_order.sale',
        entityType: 'online_order',
        entityId: order._id,
        entityLabel: order.number,
        changes: [
          { field: 'invoiceNo', from: null, to: invoiceNo },
          { field: 'total', from: null, to: total },
          { field: 'account', from: null, to: account.name },
        ],
      },
      { session },
    );
    return sale;
  });
}

module.exports = {
  recordOnlineSale,
  createSale,
  createOfflineSale,
  listSales,
  getSale,
  voidSale,
  createReturn,
  createReturnWithoutReceipt,
};
