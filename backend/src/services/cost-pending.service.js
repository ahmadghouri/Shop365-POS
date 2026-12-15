const { lineTotal } = require('../lib/pricing');
const { PendingCost } = require('../models/PendingCost');
const { Sale } = require('../models/Sale');
const { SaleCostAdjustment } = require('../models/SaleCostAdjustment');
const { Stock } = require('../models/Stock');

// Per product, the open pending quantity equals its hole: how far its stock at both locations
// is below zero. Writes take the caller's transaction `session` and run one at a time.

/**
 * Opens a pending cost for each line of a new sale with `costPending`, at the avgCost its
 * `lineCost` used. `products` maps a product id to the product the sale was priced with.
 */
async function recordShortfall({ sale, products }, session) {
  const lines = sale.items.filter((line) => line.costPending > 0);
  if (lines.length === 0) {
    return;
  }
  // Writes every stock row of these products, so a concurrent stock change at the other
  // location conflicts with this transaction instead of missing the new pending costs.
  await Stock.updateMany(
    { product: { $in: lines.map((line) => line.product) } },
    { $set: { updatedAt: new Date() } },
    { session },
  );
  await PendingCost.insertMany(
    lines.map((line) => ({
      product: line.product,
      productName: line.name,
      unitType: line.unitType,
      sale: sale._id,
      invoiceNo: sale.invoiceNo,
      lineId: line._id,
      soldAt: sale.createdAt,
      quantity: line.costPending,
      remaining: line.costPending,
      provisionalUnitCost: products.get(String(line.product)).avgCost,
    })),
    { session },
  );
}

/**
 * Resolves `quantity` of an open pending cost at `unitCost` (per price unit): lowers it, adds the
 * difference from the provisional cost to its sale line and records the adjustment.
 */
async function resolvePending(pending, quantity, { kind, unitCost, source, userId }, session) {
  const remaining = pending.remaining - quantity;
  // Matches only the row as read, so it never resolves more than is still open.
  const { modifiedCount } = await PendingCost.updateOne(
    { _id: pending._id, status: 'open', remaining: pending.remaining },
    { $set: { remaining, status: remaining === 0 ? kind : 'open' } },
    { session },
  );
  if (modifiedCount === 0) {
    return;
  }

  const amount =
    lineTotal(quantity, unitCost, pending.unitType) -
    lineTotal(quantity, pending.provisionalUnitCost, pending.unitType);
  await Sale.updateOne(
    { _id: pending.sale },
    { $inc: { 'items.$[line].costAdjustment': amount, 'items.$[line].costPending': -quantity } },
    { arrayFilters: [{ 'line._id': pending.lineId }], session },
  );
  await SaleCostAdjustment.create(
    [
      {
        pending: pending._id,
        sale: pending.sale,
        invoiceNo: pending.invoiceNo,
        lineId: pending.lineId,
        product: pending.product,
        productName: pending.productName,
        quantity,
        fromUnitCost: pending.provisionalUnitCost,
        toUnitCost: unitCost,
        amount,
        kind,
        source,
        createdBy: userId,
      },
    ],
    { session },
  );
}

/**
 * Call after stock of a product came in. Resolves its open pending costs, oldest sale first, by
 * as much as they exceed the hole that is left. A known `unitCost` (per price unit) settles them
 * at that cost; `null` (stock came back or was found) closes them at their provisional cost.
 */
async function fillPendingCosts({ productId, unitCost, source, userId }, session) {
  const open = await PendingCost.find({ product: productId, status: 'open' })
    .sort({ soldAt: 1, _id: 1 })
    .session(session)
    .lean();
  if (open.length === 0) {
    return;
  }

  const rows = await Stock.find({ product: productId }, 'quantity').session(session).lean();
  const hole = Math.max(-rows.reduce((sum, row) => sum + row.quantity, 0), 0);
  let excess = open.reduce((sum, pending) => sum + pending.remaining, 0) - hole;
  const kind = unitCost === null ? 'closed' : 'settled';
  for (const pending of open) {
    if (excess <= 0) {
      break;
    }
    const quantity = Math.min(pending.remaining, excess);
    await resolvePending(
      pending,
      quantity,
      { kind, unitCost: unitCost ?? pending.provisionalUnitCost, source, userId },
      session,
    );
    excess -= quantity;
  }
}

/**
 * Call before a sale's stock comes back. Cancels its open pending costs: all of them for a void,
 * or per line at most `quantities` (line id to restocked quantity) for a return.
 */
async function cancelPendingCosts({ saleId, quantities = null, userId }, session) {
  const open = await PendingCost.find({ sale: saleId, status: 'open' }).session(session).lean();
  for (const pending of open) {
    const quantity = quantities
      ? Math.min(pending.remaining, quantities.get(String(pending.lineId)) ?? 0)
      : pending.remaining;
    if (quantity > 0) {
      await resolvePending(
        pending,
        quantity,
        {
          kind: 'cancelled',
          unitCost: pending.provisionalUnitCost,
          source: { kind: 'sale', id: pending.sale, label: pending.invoiceNo },
          userId,
        },
        session,
      );
    }
  }
}

module.exports = { recordShortfall, fillPendingCosts, cancelPendingCosts };
