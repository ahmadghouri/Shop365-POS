const { recordAudit } = require('../lib/audit');
const { AppError, conflict, notFound, isDuplicateKeyError } = require('../lib/errors');
const {
  Shop365Error,
  listOrders,
  setOrderStatus,
  listRiders: fetchRiders,
  assignRider: putRider,
  sendToPlatform: putToPlatform,
} = require('../lib/shop365-client');
const { Product } = require('../models/Product');
const { OnlineConnection, CONNECTION_KEY } = require('../models/OnlineConnection');
const { OnlineOrder, ONLINE_ORDER_STATUSES, OPEN_STATUSES } = require('../models/OnlineOrder');
const { Sale } = require('../models/Sale');
const { User } = require('../models/User');
const {
  requireShop365Options,
  shop365Options,
  onlineMoneyAccount,
} = require('./online-store.service');
const { recordOnlineSale } = require('./sale.service');

const SINGLETON = Object.freeze({ key: CONNECTION_KEY });
// One pull reads at most this many pages of 100 orders; the rest comes on the next pull.
const MAX_PAGES_PER_PULL = 20;
const POS_REF = /^([a-f\d]{24}):([a-f\d]{24}|piece)$/i;
// Delivered orders turned into sales per cycle; the rest wait for the next cycle.
const MAX_SALES_PER_CYCLE = 50;

// ---- From Shop365 to the POS ----

/** The POS product, size and base units of each linked line (docs: pos_ref "<product>:<unit|piece>"). */
async function mapItems(items) {
  const refs = items.map((item) => POS_REF.exec(item.pos_ref ?? ''));
  const productIds = [...new Set(refs.filter(Boolean).map((match) => match[1].toLowerCase()))];
  const products = await Product.find({ _id: { $in: productIds } })
    .select('unitType units')
    .lean();
  const byId = new Map(products.map((product) => [String(product._id), product]));

  return items.map((item, index) => {
    const line = {
      shop365ItemId: item.id,
      shop365ProductId: item.product_id,
      shop365SizeId: item.size_id,
      title: item.title,
      sizeName: item.size_name,
      posRef: item.pos_ref,
      quantity: item.quantity,
      unitPrice: item.unit_price_paisa,
      lineTotal: item.line_total_paisa,
      extras: item.extras.map((extra) => ({ name: extra.name, price: extra.price_paisa })),
      product: null,
      unit: null,
      baseQuantity: 0,
    };
    const match = refs[index];
    const product = match && byId.get(match[1].toLowerCase());
    if (!product) {
      return line;
    }
    const unitId = match[2].toLowerCase() === 'piece' ? null : match[2].toLowerCase();
    const unit = unitId && product.units.find((candidate) => String(candidate._id) === unitId);
    const unitQuantity = unitId ? unit?.quantity : product.unitType === 'piece' && 1;
    if (!unitQuantity) {
      return line;
    }
    return { ...line, product: product._id, unit: unitId, baseQuantity: item.quantity * unitQuantity };
  });
}

async function toStoredFields(order) {
  return {
    number: order.number,
    status: ONLINE_ORDER_STATUSES.includes(order.status) ? order.status : 'pending',
    placedAt: new Date(order.created_at),
    remoteUpdatedAt: new Date(order.updated_at),
    customer: order.customer,
    deliveryMode: order.delivery_mode,
    deliveryFee: order.delivery_fee_paisa,
    voucherDiscount: order.voucher_discount_paisa,
    total: order.total_paisa,
    paymentMethod: order.payment.method,
    items: await mapItems(order.items),
    statusHistory: order.status_history.map((entry) => ({
      status: entry.status,
      at: new Date(entry.at),
    })),
    cancelReason: order.cancel_reason,
    rider: order.rider
      ? {
          shop365Id: order.rider.id,
          name: order.rider.name,
          phone: order.rider.phone,
          stage: order.rider.stage,
        }
      : null,
  };
}

/** Saves a Shop365 order unless the POS already has a newer copy. Returns the stored order. */
async function storeOrder(order) {
  const fields = await toStoredFields(order);
  try {
    await OnlineOrder.updateOne(
      {
        shop365Id: order.id,
        $or: [{ remoteUpdatedAt: { $lte: fields.remoteUpdatedAt } }, { remoteUpdatedAt: null }],
      },
      { $set: fields },
      { upsert: true },
    );
  } catch (error) {
    // A newer copy exists: the filter missed it and the upsert hit the unique id.
    if (error.code !== 11000) {
      throw error;
    }
  }
  return OnlineOrder.findOne({ shop365Id: order.id }).lean();
}

/**
 * Pulls orders changed on Shop365 since the saved cursor and stores them. Never throws for
 * a Shop365 problem: the result is kept on the connection for the owner to see.
 */
async function pullOrders() {
  const options = await shop365Options();
  if (!options) {
    return { ok: false, code: 'NOT_CONNECTED', received: 0 };
  }
  const connection = await OnlineConnection.findOne(SINGLETON).select('orderCursor').lean();
  let cursor = connection?.orderCursor ?? null;
  let received = 0;
  let result;
  try {
    for (let page = 0; page < MAX_PAGES_PER_PULL; page += 1) {
      const data = await listOrders(options, {
        updatedSince: cursor?.updatedSince ?? null,
        afterId: cursor?.afterId ?? null,
      });
      for (const order of data.orders) {
        await storeOrder(order);
      }
      received += data.orders.length;
      cursor = { updatedSince: data.next_cursor.updated_since, afterId: data.next_cursor.after_id };
      // Saved after each page, so a failure later never pulls the same pages again.
      await OnlineConnection.updateOne(SINGLETON, { $set: { orderCursor: cursor } });
      if (!data.has_more) {
        break;
      }
    }
    result = { ok: true, code: null, received };
  } catch (error) {
    if (!(error instanceof Shop365Error)) {
      throw error;
    }
    result = { ok: false, code: error.code, received };
  }
  await OnlineConnection.updateOne(SINGLETON, {
    $set: { lastOrderPull: { at: new Date(), ok: result.ok, code: result.code } },
  });
  // Also retries orders whose sale failed before, even when this pull failed.
  result.sales = await recordDeliveredSales();
  return result;
}

// ---- Delivered orders become sales (Phase 4) ----

/** The person online sales are recorded under: the first active owner (super_admin). */
const findOwner = () =>
  User.findOne({ role: 'super_admin', isActive: true }, '_id').sort({ createdAt: 1, _id: 1 }).lean();

/** Makes the sale of one delivered order, or keeps why it failed on the order for a retry. */
async function recordDeliveredSale(order, ownerId) {
  try {
    const account = await onlineMoneyAccount(order.paymentMethod, ownerId);
    await recordOnlineSale({ order, account, userId: ownerId });
    return true;
  } catch (error) {
    // Another cycle made it first: point the order at that sale.
    const taken =
      isDuplicateKeyError(error, 'clientRequestId') || isDuplicateKeyError(error, 'online.order');
    if (taken || error.code === 'ONLINE_SALE_EXISTS') {
      const sale = await Sale.findOne({ 'online.order': order._id }, 'invoiceNo').lean();
      if (sale) {
        await OnlineOrder.updateOne(
          { _id: order._id, sale: null },
          { $set: { sale: sale._id, saleInvoiceNo: sale.invoiceNo, saleError: null } },
        );
        return true;
      }
    }
    const known = error instanceof AppError;
    const saleError = {
      code: known ? error.code : 'SALE_FAILED',
      message: known ? error.message : 'The sale could not be saved. It is tried again soon.',
      at: new Date(),
    };
    await OnlineOrder.updateOne({ _id: order._id, sale: null }, { $set: { saleError } });
    if (!known) {
      console.error(`Online sale of order ${order.number} failed:`, error.message);
    }
    return false;
  }
}

/**
 * Turns delivered orders that are not yet sales into sales on the Online channel, oldest
 * first. A failure stays on the order and is tried again on the next cycle.
 */
async function recordDeliveredSales() {
  const orders = await OnlineOrder.find({ status: 'delivered', sale: null })
    .sort({ remoteUpdatedAt: 1, _id: 1 })
    .limit(MAX_SALES_PER_CYCLE)
    .lean();
  if (orders.length === 0) {
    return { made: 0, failed: 0 };
  }
  const owner = await findOwner();
  if (!owner) {
    return { made: 0, failed: orders.length };
  }
  let made = 0;
  for (const order of orders) {
    if (await recordDeliveredSale(order, owner._id)) {
      made += 1;
    }
  }
  return { made, failed: orders.length - made };
}

/** The `orders_seen_until` of a stock push: every order created before it is pulled. */
async function ordersSeenUntil() {
  const connection = await OnlineConnection.findOne(SINGLETON).select('orderCursor').lean();
  return connection?.orderCursor?.updatedSince ?? null;
}

/**
 * Base units of each product held for online orders: lines of orders that are not
 * cancelled and not yet a POS sale (Phase 4). With `placedBefore`, only orders placed
 * before it. Map of product id to base units.
 */
async function heldQuantities(productIds, { placedBefore = null } = {}) {
  const rows = await OnlineOrder.aggregate([
    {
      $match: {
        status: { $ne: 'cancelled' },
        sale: null,
        'items.product': { $in: productIds },
        ...(placedBefore && { placedAt: { $lt: placedBefore } }),
      },
    },
    { $unwind: '$items' },
    { $match: { 'items.product': { $in: productIds } } },
    { $group: { _id: '$items.product', quantity: { $sum: '$items.baseQuantity' } } },
  ]);
  return new Map(rows.map((row) => [String(row._id), row.quantity]));
}

// ---- For the online manager ----

function toPublicOrder(order) {
  return {
    id: String(order._id),
    shop365Id: order.shop365Id,
    number: order.number,
    status: order.status,
    placedAt: order.placedAt,
    customer: order.customer,
    deliveryMode: order.deliveryMode,
    deliveryFee: order.deliveryFee,
    voucherDiscount: order.voucherDiscount,
    total: order.total,
    paymentMethod: order.paymentMethod,
    items: order.items.map((item) => ({
      title: item.title,
      sizeName: item.sizeName,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      lineTotal: item.lineTotal,
      extras: item.extras,
      productId: item.product ? String(item.product) : null,
      linked: Boolean(item.product),
    })),
    statusHistory: order.statusHistory,
    cancelReason: order.cancelReason,
    rider: order.rider ?? null,
    sale: order.sale ? { id: String(order.sale), invoiceNo: order.saleInvoiceNo ?? null } : null,
    saleError: order.saleError ?? null,
  };
}

const VIEW_FILTERS = Object.freeze({
  open: { status: { $in: OPEN_STATUSES } },
  delivered: { status: 'delivered' },
  cancelled: { status: 'cancelled' },
  all: {},
});

/** One page of orders, newest first, with the number of new (pending) orders. */
async function listOnlineOrders({ view, page, limit }) {
  const filter = VIEW_FILTERS[view];
  const [orders, total, newCount] = await Promise.all([
    OnlineOrder.find(filter)
      .sort({ placedAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    OnlineOrder.countDocuments(filter),
    OnlineOrder.countDocuments({ status: 'pending' }),
  ]);
  return {
    orders: orders.map(toPublicOrder),
    newCount,
    pagination: { page, limit, total, pages: Math.ceil(total / limit) },
  };
}

async function loadOrder(orderId) {
  const order = await OnlineOrder.findById(orderId).lean();
  if (!order) {
    throw notFound('ONLINE_ORDER_NOT_FOUND', 'Online order not found');
  }
  return order;
}

async function getOnlineOrder(orderId) {
  return toPublicOrder(await loadOrder(orderId));
}

const ACTIONS = Object.freeze({
  confirmed: { audit: 'online_order.accept' },
  preparing: { audit: 'online_order.packing' },
  cancelled: { audit: 'online_order.reject' },
});

const STATUS_WORDS = Object.freeze({
  pending: 'new',
  confirmed: 'accepted',
  preparing: 'being packed',
  picked_up: 'with the rider',
  out_for_delivery: 'on the way',
  delivered: 'delivered',
  cancelled: 'cancelled',
});

/**
 * Shows the status Shop365 just reported on a refused move, before the full order is
 * listed to the pull (Shop365 lists a change only once it settled). Skipped when a pull
 * already stored a newer copy, and for "delivered": its sale waits for the full order.
 */
async function applyRemoteStatus(order, current) {
  if (current === 'delivered') {
    return;
  }
  await OnlineOrder.updateOne(
    { _id: order._id, remoteUpdatedAt: order.remoteUpdatedAt, status: { $ne: current } },
    { $set: { status: current } },
  );
}

/**
 * Accept (confirmed), Packing (preparing) or Reject (cancelled with a reason). Shop365
 * decides; the POS stores the order it answers with. A retry that already took effect on
 * Shop365 counts as done.
 */
async function changeStatus(orderId, { status, reason }, actorId) {
  const order = await loadOrder(orderId);
  const action = ACTIONS[status];
  const options = await requireShop365Options();

  let updated;
  try {
    updated = await storeOrder(await setOrderStatus(options, order.shop365Id, { status, reason }));
  } catch (error) {
    if (!(error instanceof Shop365Error)) {
      throw error;
    }
    const current = error.details?.current;
    if (error.code === 'ORDER_STATUS_NOT_ALLOWED' && current === status) {
      await pullOrders();
      await applyRemoteStatus(order, current);
      updated = await loadOrder(orderId);
    } else if (error.code === 'ORDER_STATUS_NOT_ALLOWED' && ONLINE_ORDER_STATUSES.includes(current)) {
      await pullOrders();
      await applyRemoteStatus(order, current);
      throw conflict('ORDER_STATUS_NOT_ALLOWED', `This order is already ${STATUS_WORDS[current]}`, {
        current,
      });
    } else {
      const httpStatus = error.code === 'ORDER_NOT_FOUND' ? 404 : 502;
      throw new AppError(httpStatus, error.code, error.message);
    }
  }

  await recordAudit({
    actorId,
    action: action.audit,
    entityType: 'online_order',
    entityId: order._id,
    entityLabel: order.number,
    changes: [
      { field: 'status', from: order.status, to: updated.status },
      ...(status === 'cancelled' ? [{ field: 'cancelReason', from: null, to: reason }] : []),
    ],
  });
  return toPublicOrder(updated);
}

// ---- Riders (Shop365 decides who may take the order) ----

/** A failed rider call as a POS error; a refusal keeps Shop365's own reason. */
function riderCallError(error) {
  if (!(error instanceof Shop365Error)) {
    return error;
  }
  if (error.code === 'ORDER_NOT_FOUND') {
    return new AppError(404, error.code, error.message);
  }
  if (error.code === 'RIDER_NOT_ALLOWED' || error.code === 'ORDER_STATUS_NOT_ALLOWED') {
    return conflict(error.code, error.remoteMessage || error.message);
  }
  return new AppError(502, error.code, error.message);
}

/** The shop's own Shop365 riders, with whether each is online and already on a delivery. */
async function listRiders() {
  const options = await requireShop365Options();
  try {
    const { riders } = await fetchRiders(options);
    return {
      riders: riders.map((rider) => ({
        shop365Id: rider.id,
        name: rider.name,
        phone: rider.phone,
        isOnline: rider.is_online,
        busy: rider.busy,
      })),
    };
  } catch (error) {
    throw riderCallError(error);
  }
}

/**
 * Runs a rider call, stores the order Shop365 answers with, and records the change. The
 * audit shows the rider's name, or "Shop365 riders" when the platform finds one.
 */
async function riderChange(order, call, action, actorId) {
  let updated;
  try {
    updated = await storeOrder(await call());
  } catch (error) {
    if (error instanceof Shop365Error && error.code === 'ORDER_STATUS_NOT_ALLOWED') {
      await pullOrders();
    }
    throw riderCallError(error);
  }
  await recordAudit({
    actorId,
    action,
    entityType: 'online_order',
    entityId: order._id,
    entityLabel: order.number,
    changes: [
      { field: 'rider', from: order.rider?.name ?? null, to: updated.rider?.name ?? 'Shop365 riders' },
    ],
  });
  return toPublicOrder(updated);
}

/** Gives a "being packed" order to one of the shop's own riders. */
async function assignRider(orderId, riderId, actorId) {
  const order = await loadOrder(orderId);
  const options = await requireShop365Options();
  return riderChange(
    order,
    () => putRider(options, order.shop365Id, riderId),
    'online_order.rider',
    actorId,
  );
}

/** Hands the order to the Shop365 platform riders (Shop365 finds one). */
async function sendToPlatform(orderId, actorId) {
  const order = await loadOrder(orderId);
  const options = await requireShop365Options();
  return riderChange(
    order,
    () => putToPlatform(options, order.shop365Id),
    'online_order.platform',
    actorId,
  );
}

module.exports = {
  listRiders,
  assignRider,
  sendToPlatform,
  pullOrders,
  storeOrder,
  ordersSeenUntil,
  heldQuantities,
  recordDeliveredSales,
  listOnlineOrders,
  getOnlineOrder,
  changeStatus,
  ACTIONS,
};
