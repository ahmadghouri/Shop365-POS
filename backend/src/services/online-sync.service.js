const { randomUUID } = require('node:crypto');
const { logger } = require('../lib/logger');
const { Shop365Error, putStock } = require('../lib/shop365-client');
const { Product } = require('../models/Product');
const { OnlineLink, MAX_ONLINE_QUANTITY, posRefOf } = require('../models/OnlineLink');
const { getStockLevels } = require('./stock.service');
const { shop365Options, recordStockPush } = require('./online-store.service');
const { heldQuantities, ordersSeenUntil, pullOrders } = require('./online-order.service');
const { pushCatalog } = require('./online-catalog.service');

// PUT /stock takes at most 1000 items (docs/SHOP365-AGENT-GUIDE.md 5.6).
const PUSH_BATCH_SIZE = 1000;
// With `orders_seen_until: null` Shop365 counts the orders of the last 7 days (guide 5.4).
const FIRST_PULL_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

/** Base units in one linked sale size, or null when the size no longer exists. */
function unitQuantityOf(link, product) {
  if (!link.unit) {
    return product.unitType === 'piece' ? 1 : null;
  }
  const unit = product.units.find((candidate) => String(candidate._id) === String(link.unit));
  return unit ? unit.quantity : null;
}

/**
 * How many of a linked size Shop365 may sell (docs/ONLINE-STORE-FLOW.md 4.3): the shop
 * stock less what open online orders hold and the buffer, in whole sale sizes, capped by a
 * fixed number. 0 when selling online is off, the product is inactive or its size was removed.
 */
function onlineQuantity(link, product, shopQuantity, held = 0) {
  if (!product || !product.isActive || !link.sellOnline) {
    return 0;
  }
  const unitQuantity = unitQuantityOf(link, product);
  if (!unitQuantity) {
    return 0;
  }
  let quantity = Math.max(0, Math.floor((shopQuantity - held - link.buffer) / unitQuantity));
  if (link.fixedQuantity !== null && link.fixedQuantity !== undefined) {
    quantity = Math.min(quantity, link.fixedQuantity);
  }
  return Math.min(quantity, MAX_ONLINE_QUANTITY);
}

/**
 * Every given link with `onlineQuantity` worked out from the current shop stock. With
 * `placedBefore`, only orders placed before it are held (see pushStock).
 */
async function withOnlineQuantities(links, { placedBefore = null } = {}) {
  const productIds = [...new Set(links.map((link) => String(link.product)))];
  const [products, levels, held] = await Promise.all([
    Product.find({ _id: { $in: productIds } })
      .select('unitType units isActive')
      .lean(),
    getStockLevels(productIds),
    heldQuantities(
      links.map((link) => link.product),
      { placedBefore },
    ),
  ]);
  const productsById = new Map(products.map((product) => [String(product._id), product]));
  return links.map((link) => {
    const id = String(link.product);
    const shopQuantity = levels.get(id)?.shop.quantity ?? 0;
    return {
      ...link,
      onlineQuantity: onlineQuantity(link, productsById.get(id), shopQuantity, held.get(id) ?? 0),
    };
  });
}

const sameItem = (link, skipped) =>
  skipped.product_id === link.shop365.productId &&
  (skipped.size_id ?? null) === (link.shop365.sizeId ?? null);

/** Saves what Shop365 did with one batch. Links changed meanwhile are left to the next push. */
async function recordBatch(batch, response, at) {
  const operations = batch.map((link) => {
    const skipped = response.skipped.find((item) => sameItem(link, item));
    const $set = skipped
      ? { syncError: skipped.code }
      : { sentQuantity: link.onlineQuantity, sentAt: at, syncError: null };
    return { updateOne: { filter: { _id: link._id, updatedAt: link.updatedAt }, update: { $set } } };
  });
  if (operations.length > 0) {
    // Keep `updatedAt`: it guards against a link edited while Shop365 was answering.
    await OnlineLink.bulkWrite(operations, { timestamps: false });
  }
}

/**
 * Sends the online stock of linked items to Shop365. Only items whose number changed are
 * sent, unless `all`. Items Shop365 no longer tracks are kept out until linked again.
 * Never throws for a Shop365 problem: the result is stored for the owner to see.
 */
async function pushStock({ all = false } = {}) {
  const options = await shop365Options();
  if (!options) {
    return { ok: false, code: 'NOT_CONNECTED', sent: 0 };
  }
  // Shop365 subtracts the orders created at or after this itself, so the POS holds only
  // the ones placed before it: an order is never taken off twice (guide 5.4).
  const seenUntil = await ordersSeenUntil();
  const placedBefore = seenUntil
    ? new Date(seenUntil)
    : new Date(Date.now() - FIRST_PULL_WINDOW_MS);
  const links = await withOnlineQuantities(
    await OnlineLink.find({ syncError: null }).lean(),
    { placedBefore },
  );
  // The number sent moves when `seenUntil` passes an order, so it is sent again then.
  const due = links.filter((link) => all || link.sentQuantity !== link.onlineQuantity);
  if (due.length === 0) {
    return { ok: true, code: null, sent: 0 };
  }

  let sent = 0;
  try {
    for (let start = 0; start < due.length; start += PUSH_BATCH_SIZE) {
      const batch = due.slice(start, start + PUSH_BATCH_SIZE);
      const at = new Date();
      const response = await putStock(options, {
        sync_id: randomUUID(),
        // null before the first order pull: Shop365 then counts the last 7 days of orders.
        orders_seen_until: seenUntil,
        items: batch.map((link) => ({
          product_id: link.shop365.productId,
          size_id: link.shop365.sizeId ?? null,
          stock_quantity: link.onlineQuantity,
        })),
      });
      await recordBatch(batch, response, at);
      sent += response.applied;
    }
  } catch (error) {
    if (!(error instanceof Shop365Error)) {
      throw error;
    }
    const result = { ok: false, code: error.code, sent };
    await recordStockPush({ at: new Date(), ...result });
    return result;
  }
  const result = { ok: true, code: null, sent };
  await recordStockPush({ at: new Date(), ...result });
  return result;
}

/**
 * One sync cycle: pull new and changed orders first, so held stock is right, then create or
 * update the ticked products on Shop365 (which links their sizes), then push stock.
 */
async function syncOnce({ all = false } = {}) {
  const pull = await pullOrders();
  const catalog = await pushCatalog({ all });
  const push = await pushStock({ all });
  return { pull, catalog, push };
}

// ---- Background job: one cycle at a time, every interval, slower while Shop365 fails ----

const FULL_PUSH_EVERY_MS = 10 * 60 * 1000;
const MAX_BACKOFF_MS = 5 * 60 * 1000;

const job = { timer: null, running: false, again: false, intervalMs: 0, failures: 0, lastFullAt: 0 };

function schedule(delayMs) {
  clearTimeout(job.timer);
  job.timer = setTimeout(runJob, delayMs);
  job.timer.unref?.();
}

async function runJob() {
  if (job.running) {
    job.again = true;
    return;
  }
  job.running = true;
  const all = Date.now() - job.lastFullAt >= FULL_PUSH_EVERY_MS;
  try {
    const { pull, catalog, push } = await syncOnce({ all });
    if (push.ok && all) {
      job.lastFullAt = Date.now();
    }
    const failed = [pull, catalog, push].some((result) => !result.ok && result.code !== 'NOT_CONNECTED');
    job.failures = failed ? job.failures + 1 : 0;
  } catch (error) {
    job.failures += 1;
    logger.error({ err: error }, 'Online sync failed');
  } finally {
    job.running = false;
  }
  if (job.intervalMs > 0) {
    const backoff = Math.min(job.intervalMs * 2 ** job.failures, MAX_BACKOFF_MS);
    schedule(job.again ? 0 : backoff);
    job.again = false;
  }
}

/** Starts pushing stock every `intervalMs`. Called once by server.js, never in tests. */
function startOnlineSync({ intervalMs }) {
  job.intervalMs = intervalMs;
  schedule(intervalMs);
}

/** Pushes soon, e.g. right after a link changed, without waiting for the interval. */
function requestStockPush() {
  if (job.intervalMs > 0) {
    schedule(1000);
  }
}

function stopOnlineSync() {
  clearTimeout(job.timer);
  job.intervalMs = 0;
}

module.exports = {
  onlineQuantity,
  withOnlineQuantities,
  pushStock,
  syncOnce,
  startOnlineSync,
  requestStockPush,
  stopOnlineSync,
  posRefOf,
};
