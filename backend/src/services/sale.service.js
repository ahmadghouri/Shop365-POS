const { Types } = require('mongoose');
const { recordAudit } = require('../lib/audit');
const { badRequest, conflict, notFound } = require('../lib/errors');
const { withIdempotency } = require('../lib/idempotency');
const { paginate } = require('../lib/pagination');
const { lineTotal, unitPrice, roundToCash, mulDivRound } = require('../lib/pricing');
const { escapeRegex } = require('../lib/search');
const { runInTransaction } = require('../lib/transaction');
const { zonedDayRange } = require('../lib/dates');
const { nextNumber } = require('../models/Counter');
const { Product } = require('../models/Product');
const { Sale, toPublicSale, toPublicReturn, toPublicSaleSummary } = require('../models/Sale');
const { User, MANAGEMENT_ROLES, canSeeCost } = require('../models/User');
const { applyStockChanges, getStockLevels } = require('./stock.service');
const { getSettings } = require('./settings.service');
const { chargeCredit, reverseCredit } = require('./customer.service');

const MAX_LINE_QUANTITY = 1_000_000;
const PRODUCT_FIELDS = 'name unitType salePrice units avgCost isActive';

const isManagement = (actor) => MANAGEMENT_ROLES.includes(actor.role);

const saleNotFound = () => notFound('SALE_NOT_FOUND', 'Sale not found');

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

/** Active products for the requested ids, or PRODUCT_UNAVAILABLE listing the others. */
async function loadSellableProducts(productIds) {
  const uniqueIds = [...new Set(productIds)];
  const products = await Product.find({ _id: { $in: uniqueIds } }, PRODUCT_FIELDS).lean();
  const byId = new Map(products.map((product) => [String(product._id), product]));

  const unavailable = uniqueIds.filter((id) => !byId.get(id)?.isActive);
  if (unavailable.length > 0) {
    throw badRequest(
      'PRODUCT_UNAVAILABLE',
      'Some products are no longer available',
      unavailable.map((productId) => ({ productId })),
    );
  }
  return byId;
}

/** Prices one request line from the database values only. */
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
    const price = unitPrice(unit, product);
    line = {
      ...base,
      unitId: unit._id,
      unitLabel: unit.label,
      barcode: unit.barcode ?? null,
      count: item.count,
      quantity: unit.quantity * item.count,
      unitPrice: price,
      lineTotal: price * item.count,
    };
  } else {
    line = {
      ...base,
      quantity: item.quantity,
      unitPrice: product.salePrice,
      lineTotal: lineTotal(item.quantity, product.salePrice, product.unitType),
    };
  }

  if (line.quantity > MAX_LINE_QUANTITY) {
    throw badRequest('VALIDATION_ERROR', 'Please check the highlighted fields', [
      { field: `items.${index}.count`, message: 'Quantity is too large' },
    ]);
  }
  return { ...line, lineCost: lineTotal(line.quantity, product.avgCost, product.unitType) };
}

/** One signed shop change per product, so a product on several lines is checked once. */
function shopChanges(lines, sign, type) {
  const byProduct = new Map();
  for (const line of lines) {
    const key = String(line.product);
    const change = byProduct.get(key) ?? {
      productId: key,
      productName: line.name,
      location: 'shop',
      quantity: 0,
      type,
    };
    change.quantity += sign * line.quantity;
    byProduct.set(key, change);
  }
  return [...byProduct.values()];
}

function checkDiscount({ actor, subtotal, discount, maxCashierDiscountPercent }) {
  if (discount > subtotal) {
    throw badRequest('DISCOUNT_NOT_ALLOWED', 'The discount cannot be more than the subtotal');
  }
  const overCashierCap =
    BigInt(discount) * 100n > BigInt(subtotal) * BigInt(maxCashierDiscountPercent);
  if (!isManagement(actor) && overCashierCap) {
    throw badRequest(
      'DISCOUNT_NOT_ALLOWED',
      `Cashiers can give at most ${maxCashierDiscountPercent}% discount`,
    );
  }
}

/** Prices the cart, checks totals and cash, then records the sale and its stock in one transaction. */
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
}) {
  const [products, settings, cashierName] = await Promise.all([
    loadSellableProducts(items.map((item) => item.productId)),
    getSettings(),
    findActorName(actor.userId),
  ]);

  const lines = items.map((item, index) => priceLine(item, products.get(item.productId), index));
  const subtotal = lines.reduce((sum, line) => sum + line.lineTotal, 0);
  checkDiscount({
    actor,
    subtotal,
    discount,
    maxCashierDiscountPercent: settings.maxCashierDiscountPercent,
  });

  const { total, roundOff } = roundToCash(subtotal - discount);
  if (expectedTotal !== total) {
    throw conflict('PRICE_CHANGED', 'Prices have changed. Please check the bill again.', {
      total,
    });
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
    const { balances } = await applyStockChanges(shopChanges(lines, -1, 'sale'), {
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
          items: lines,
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
        },
      ],
      { session },
    );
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

/** Sales list, newest first. Cashiers only ever see their own sales. */
async function listSales({
  actor,
  page,
  limit,
  dateFrom,
  dateTo,
  cashierId,
  status,
  paymentMethod,
  search,
}) {
  const filter = {};
  const cashier = isManagement(actor) ? cashierId : actor.userId;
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
  if (search) {
    filter.invoiceNo = new RegExp(escapeRegex(search), 'i');
  }
  if (dateFrom || dateTo) {
    const { timezone } = await getSettings();
    const { start, end } = zonedDayRange({ dateFrom, dateTo, timeZone: timezone });
    filter.createdAt = { $gte: start, $lt: end };
  }

  const { items, pagination } = await paginate(Sale, filter, {
    page,
    limit,
    sort: { createdAt: -1, _id: -1 },
  });
  return { sales: items.map(toPublicSaleSummary), pagination };
}

/** One sale. Another cashier's sale looks missing to a cashier. */
async function getSale({ actor, saleId }) {
  const sale = await Sale.findById(saleId).lean();
  if (!sale || (!isManagement(actor) && String(sale.cashier) !== actor.userId)) {
    throw saleNotFound();
  }
  return toPublicSale(sale, { includeCost: await canSeeCost(actor) });
}

/** Cancels a completed sale without returns and puts its stock back in the shop. */
async function voidSale({ actor, saleId, reason }) {
  const byName = await findActorName(actor.userId);

  const sale = await runInTransaction(async (session) => {
    const voided = await Sale.findOneAndUpdate(
      { _id: saleId, status: 'completed', 'returns.0': { $exists: false } },
      {
        $set: {
          status: 'voided',
          void: { at: new Date(), by: actor.userId, byName, reason },
        },
      },
      { new: true, session, lean: true },
    );
    if (!voided) {
      const exists = await Sale.exists({ _id: saleId }).session(session);
      if (!exists) {
        throw saleNotFound();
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
    await applyStockChanges(shopChanges(voided.items, 1, 'sale_void'), {
      session,
      userId: actor.userId,
      ref: { kind: 'sale', id: voided._id },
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
 * in several steps add up exactly to a full return (cash rounding included).
 */
function returnAmounts(sale, line, quantity) {
  const before = line.returnedQuantity;
  const after = before + quantity;
  return {
    refund: paidShare(sale, line, after) - paidShare(sale, line, before),
    cost:
      mulDivRound(line.lineCost, after, line.quantity) -
      mulDivRound(line.lineCost, before, line.quantity),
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
    if (current.status !== 'completed') {
      throw conflict('SALE_NOT_RETURNABLE', 'A voided sale cannot take returns');
    }

    const entries = buildReturnItems(current, items);
    const returnItems = entries.map((entry) => entry.returnItem);
    const refundTotal = returnItems.reduce((sum, item) => sum + item.refund, 0);
    const creditRefund = await returnCredit(current, refundTotal, session);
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
        new: true,
        session,
        lean: true,
      },
    );
    if (!updated) {
      throw badRequest('RETURN_EXCEEDS_SOLD', 'You cannot return more than was sold');
    }

    const restocked = entries
      .filter(({ returnItem }) => returnItem.restock)
      .map(({ line, returnItem }) => ({ ...line, quantity: returnItem.quantity }));
    if (restocked.length > 0) {
      await applyStockChanges(shopChanges(restocked, 1, 'sale_return'), {
        session,
        userId: actor.userId,
        ref: { kind: 'sale', id: current._id },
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

module.exports = { createSale, listSales, getSale, voidSale, createReturn };
