const { createHash } = require('node:crypto');
const { recordAudit } = require('../lib/audit');
const { notFound } = require('../lib/errors');
const { unitPrice } = require('../lib/pricing');
const { Shop365Error, putCatalog } = require('../lib/shop365-client');
const { Product } = require('../models/Product');
const { OnlineCatalogItem } = require('../models/OnlineCatalogItem');
const { OnlineLink, posRefOf } = require('../models/OnlineLink');
const { shop365Options } = require('./online-store.service');

// PUT /products/catalog takes at most 100 items (docs/SHOP365-AGENT-GUIDE.md 5.4).
const CATALOG_BATCH_SIZE = 100;
const MAX_SIZES = 20;

/** The sale sizes Shop365 sells: every unit, or one piece for a piece product without units. */
function catalogSizes(product) {
  if (product.units.length > 0) {
    return product.units.slice(0, MAX_SIZES).map((unit) => ({
      unit: unit._id,
      pos_ref: posRefOf({ product: product._id, unit: unit._id }),
      name: unit.label,
      price_paisa: unitPrice(unit, product),
      barcode: unit.barcode ?? null,
    }));
  }
  if (product.unitType !== 'piece') {
    return [];
  }
  return [
    {
      unit: null,
      pos_ref: posRefOf({ product: product._id, unit: null }),
      name: '1 pc',
      price_paisa: product.salePrice,
      barcode: null,
    },
  ];
}

/**
 * What Shop365 gets for one product. A product already linked by hand names its Shop365
 * product, so Shop365 updates that one instead of making a second one.
 */
function catalogPayload(entry, product, handLinkedProductId) {
  const shop365ProductId = entry.shop365ProductId ?? handLinkedProductId ?? null;
  return {
    pos_product_ref: String(product._id),
    ...(shop365ProductId ? { product_id: shop365ProductId } : {}),
    title: product.name,
    type: product.category?.name ?? 'Other',
    is_active: entry.enabled && product.isActive,
    sizes: catalogSizes(product).map((size) => ({
      pos_ref: size.pos_ref,
      name: size.name,
      price_paisa: size.price_paisa,
      barcode: size.barcode,
    })),
  };
}

/** Hash of what the product looks like on Shop365; the Shop365 id it goes to is left out. */
function hashOf(payload) {
  const looks = { ...payload };
  delete looks.product_id;
  return createHash('sha256').update(JSON.stringify(looks)).digest('hex');
}

/** The catalog entries to send with their payloads; unchanged ones only when `all`. */
async function dueEntries({ all }) {
  const entries = await OnlineCatalogItem.find({
    $or: [{ enabled: true }, { shop365ProductId: { $ne: null } }],
  }).lean();
  if (entries.length === 0) {
    return { due: [], invalid: [] };
  }
  const productIds = entries.map((entry) => entry.product);
  const [products, handLinks] = await Promise.all([
    Product.find({ _id: { $in: productIds } })
      .select('name unitType units salePrice isActive category')
      .populate('category', 'name')
      .lean(),
    OnlineLink.find({ product: { $in: productIds } })
      .select('product shop365.productId')
      .lean(),
  ]);
  const productsById = new Map(products.map((product) => [String(product._id), product]));
  const handLinked = new Map(
    handLinks.map((link) => [String(link.product), link.shop365.productId]),
  );

  const due = [];
  const invalid = [];
  for (const entry of entries) {
    const product = productsById.get(String(entry.product));
    if (!product) {
      continue;
    }
    const payload = catalogPayload(entry, product, handLinked.get(String(product._id)));
    if (payload.sizes.length === 0) {
      invalid.push(entry);
      continue;
    }
    const hash = hashOf(payload);
    if (all || hash !== entry.sentHash || entry.syncError) {
      due.push({ entry, product, payload, hash });
    }
  }
  return { due, invalid };
}

/** Links each POS size to where Shop365 put it, and drops links of sizes that are gone. */
async function saveLinks({ entry, product }, result) {
  const sizes = catalogSizes(product);
  const byRef = new Map(result.sizes.map((size) => [size.pos_ref, size]));
  const keptUnits = [];
  for (const size of sizes) {
    const placed = byRef.get(size.pos_ref);
    if (!placed?.linked) {
      continue;
    }
    keptUnits.push(size.unit);
    await OnlineLink.updateOne(
      { product: product._id, unit: size.unit },
      {
        $set: {
          shop365: {
            productId: result.product_id,
            sizeId: placed.size_id,
            title: product.name,
            sizeName: placed.size_id ? size.name : null,
          },
          syncError: null,
        },
        $setOnInsert: { createdBy: entry.createdBy },
      },
      { upsert: true },
    );
  }
  // Sizes removed from the product are gone on Shop365 too.
  await OnlineLink.deleteMany({
    product: product._id,
    'shop365.productId': result.product_id,
    unit: { $nin: keptUnits },
  });
}

async function recordResult(item, result, at) {
  if (result.error?.code === 'PRODUCT_NOT_FOUND' && item.payload.product_id) {
    // The Shop365 product was deleted: forget it, so the next send makes a new one.
    await OnlineLink.deleteMany({ product: item.product._id, 'shop365.productId': item.payload.product_id });
    await OnlineCatalogItem.updateOne(
      { _id: item.entry._id },
      { $set: { shop365ProductId: null, sentHash: null, syncError: result.error.code } },
    );
    return;
  }
  if (result.error) {
    await OnlineCatalogItem.updateOne(
      { _id: item.entry._id },
      { $set: { syncError: result.error.code } },
    );
    return;
  }
  await saveLinks(item, result);
  await OnlineCatalogItem.updateOne(
    { _id: item.entry._id },
    {
      $set: {
        shop365ProductId: result.product_id,
        sentHash: item.hash,
        sentAt: at,
        syncError: null,
      },
    },
  );
}

/**
 * Creates and updates the ticked products on Shop365 (unchanged ones only when `all`), and
 * hides unticked ones there. Never throws for a Shop365 problem: it answers { ok: false, code }.
 */
async function pushCatalog({ all = false } = {}) {
  const options = await shop365Options();
  if (!options) {
    return { ok: false, code: 'NOT_CONNECTED', sent: 0 };
  }
  const { due, invalid } = await dueEntries({ all });
  if (invalid.length > 0) {
    await OnlineCatalogItem.updateMany(
      { _id: { $in: invalid.map((entry) => entry._id) } },
      { $set: { syncError: 'NO_SALE_SIZES' } },
    );
  }

  let sent = 0;
  try {
    for (let start = 0; start < due.length; start += CATALOG_BATCH_SIZE) {
      const batch = due.slice(start, start + CATALOG_BATCH_SIZE);
      const at = new Date();
      const response = await putCatalog(
        options,
        batch.map((item) => item.payload),
      );
      const results = new Map(response.items.map((result) => [result.pos_product_ref, result]));
      for (const item of batch) {
        const result = results.get(item.payload.pos_product_ref);
        if (result) {
          await recordResult(item, result, at);
          sent += result.error ? 0 : 1;
        }
      }
    }
  } catch (error) {
    if (!(error instanceof Shop365Error)) {
      throw error;
    }
    return { ok: false, code: error.code, sent };
  }
  return { ok: true, code: null, sent };
}

function toPublicEntry(entry) {
  return {
    productId: String(entry.product),
    enabled: entry?.enabled ?? false,
    shop365ProductId: entry?.shop365ProductId ?? null,
    sentAt: entry?.sentAt ?? null,
    syncError: entry?.syncError ?? null,
  };
}

/** Whether a product is sent to Shop365, and how the last send went. */
async function getProductCatalog(productId) {
  const exists = await Product.exists({ _id: productId });
  if (!exists) {
    throw notFound('PRODUCT_NOT_FOUND', 'Product not found');
  }
  const entry = await OnlineCatalogItem.findOne({ product: productId }).lean();
  return entry ? toPublicEntry(entry) : toPublicEntry({ product: productId, enabled: false });
}

/** Ticks or unticks products for Shop365. Unticking hides them there on the next send. */
async function setCatalogEnabled(productIds, enabled, actorId) {
  const products = await Product.find({ _id: { $in: productIds } })
    .select('name')
    .lean();
  if (products.length !== new Set(productIds.map(String)).size) {
    throw notFound('PRODUCT_NOT_FOUND', 'Product not found');
  }
  const current = await OnlineCatalogItem.find({ product: { $in: productIds } }).lean();
  const currentById = new Map(current.map((entry) => [String(entry.product), entry]));
  const changed = products.filter(
    (product) => (currentById.get(String(product._id))?.enabled ?? false) !== enabled,
  );
  if (changed.length === 0) {
    return products.map((product) =>
      toPublicEntry(currentById.get(String(product._id)) ?? { product: product._id, enabled }),
    );
  }

  await OnlineCatalogItem.bulkWrite(
    changed.map((product) => ({
      updateOne: {
        filter: { product: product._id },
        update: { $set: { enabled, syncError: null }, $setOnInsert: { createdBy: actorId } },
        upsert: true,
      },
    })),
  );
  for (const product of changed) {
    await recordAudit({
      actorId,
      action: 'online_store.catalog',
      entityType: 'product',
      entityId: product._id,
      entityLabel: product.name,
      changes: [{ field: 'sendToShop365', from: !enabled, to: enabled }],
    });
  }
  const saved = await OnlineCatalogItem.find({ product: { $in: productIds } }).lean();
  return saved.map(toPublicEntry);
}

module.exports = { catalogSizes, pushCatalog, getProductCatalog, setCatalogEnabled };
