const { recordAudit } = require('../lib/audit');
const { AppError, badRequest, conflict, notFound, isDuplicateKeyError } = require('../lib/errors');
const { Shop365Error, listProducts, putLinks } = require('../lib/shop365-client');
const { Product } = require('../models/Product');
const { OnlineLink, posRefOf } = require('../models/OnlineLink');
const { OnlineOrder } = require('../models/OnlineOrder');
const { requireShop365Options, shop365Options } = require('./online-store.service');
const { withOnlineQuantities, requestStockPush } = require('./online-sync.service');

/** A Shop365 problem as an answer for the person: 502, or 409 when they must pick again. */
function asAppError(error) {
  if (!(error instanceof Shop365Error)) {
    return error;
  }
  const status = ['PRODUCT_NOT_FOUND', 'VALIDATION_ERROR'].includes(error.code) ? 409 : 502;
  return new AppError(status, error.code, error.message);
}

async function callShop365(call) {
  try {
    return await call();
  } catch (error) {
    throw asAppError(error);
  }
}

const trackedOf = (item) => ({
  sku: item.sku,
  barcode: item.barcode,
  posRef: item.pos_ref,
  trackStock: item.track_stock,
  stockQuantity: item.stock_quantity,
});

/** The shop's Shop365 products and sizes, to pick a link from. */
async function listShop365Products() {
  const options = await requireShop365Options();
  const products = await callShop365(() => listProducts(options));
  return products.map((product) => ({
    id: product.id,
    title: product.title,
    isActive: product.is_active,
    price: product.price_paisa,
    ...trackedOf(product),
    sizes: product.sizes.map((size) => ({
      id: size.id,
      name: size.name,
      price: size.price_paisa,
      ...trackedOf(size),
    })),
  }));
}

function toPublicLink(link) {
  return {
    id: String(link._id),
    productId: String(link.product),
    unitId: link.unit ? String(link.unit) : null,
    shop365: {
      productId: link.shop365.productId,
      sizeId: link.shop365.sizeId ?? null,
      title: link.shop365.title,
      sizeName: link.shop365.sizeName ?? null,
    },
    sellOnline: link.sellOnline,
    buffer: link.buffer,
    fixedQuantity: link.fixedQuantity ?? null,
    onlineQuantity: link.onlineQuantity,
    sentQuantity: link.sentQuantity ?? null,
    sentAt: link.sentAt ?? null,
    syncError: link.syncError ?? null,
  };
}

async function loadProduct(productId) {
  const product = await Product.findById(productId).select('name unitType units').lean();
  if (!product) {
    throw notFound('PRODUCT_NOT_FOUND', 'Product not found');
  }
  return product;
}

/** The product's Shop365 links with the quantity each one sends. */
async function listProductLinks(productId) {
  await loadProduct(productId);
  const links = await OnlineLink.find({ product: productId }).sort({ createdAt: 1 }).lean();
  return (await withOnlineQuantities(links)).map(toPublicLink);
}

function unitLabelOf(product, unitId) {
  if (!unitId) {
    return '1 piece';
  }
  const unit = product.units.find((candidate) => String(candidate._id) === unitId);
  if (!unit) {
    const message = 'This size is not on the product any more';
    throw badRequest('UNIT_NOT_FOUND', message, [{ field: 'unitId', message }]);
  }
  return unit.label;
}

const sameShop365Item = (link, body) =>
  link.shop365.productId === body.shop365ProductId &&
  (link.shop365.sizeId ?? null) === body.shop365SizeId;

async function assertShop365ItemFree(productId, body) {
  const owner = await OnlineLink.findOne({
    'shop365.productId': body.shop365ProductId,
    'shop365.sizeId': body.shop365SizeId,
    $or: [{ product: { $ne: productId } }, { unit: { $ne: body.unitId } }],
  })
    .populate('product', 'name')
    .lean();
  if (owner) {
    throw conflict(
      'SHOP365_ITEM_LINKED',
      `This Shop365 item is already linked to ${owner.product?.name ?? 'another product'}`,
    );
  }
}

const unlinkItem = (link) => ({
  product_id: link.shop365.productId,
  size_id: link.shop365.sizeId ?? null,
  pos_ref: null,
  track_stock: false,
});

/**
 * Refuses to drop a link while an order with that item is open (not cancelled and not yet
 * a sale): without the link its delivered sale would take no stock and no cost.
 */
async function assertNoOpenOrder(link) {
  const open = await OnlineOrder.findOne(
    {
      status: { $ne: 'cancelled' },
      sale: null,
      items: { $elemMatch: { product: link.product, unit: link.unit ?? null } },
    },
    'number',
  ).lean();
  if (open) {
    throw conflict(
      'LINK_IN_OPEN_ORDER',
      `Shop365 order ${open.number} with this item is still open. Change the link after it is delivered or cancelled.`,
    );
  }
}

/**
 * Links one sale size of a product to a Shop365 item, or changes its online rules.
 * Shop365 is told first (all or nothing), so the POS never keeps a link Shop365 refused.
 */
async function saveProductLink(productId, body, actorId) {
  const product = await loadProduct(productId);
  const unitLabel = unitLabelOf(product, body.unitId);
  if (!body.unitId && product.unitType !== 'piece') {
    const message = 'Pick a size: weight and volume products sell online by size';
    throw badRequest('UNIT_REQUIRED', message, [{ field: 'unitId', message }]);
  }
  await assertShop365ItemFree(productId, body);

  const current = await OnlineLink.findOne({ product: productId, unit: body.unitId }).lean();
  const relink = !current || !sameShop365Item(current, body);
  if (relink) {
    if (current) {
      await assertNoOpenOrder(current);
    }
    const options = await requireShop365Options();
    const posRef = posRefOf({ product: productId, unit: body.unitId });
    const links = [
      ...(current ? [unlinkItem(current)] : []),
      { product_id: body.shop365ProductId, size_id: body.shop365SizeId, pos_ref: posRef, track_stock: true },
    ];
    await callShop365(() => putLinks(options, links));
  }

  const fields = {
    shop365: {
      productId: body.shop365ProductId,
      sizeId: body.shop365SizeId,
      title: body.title,
      sizeName: body.sizeName,
    },
    sellOnline: body.sellOnline,
    buffer: body.buffer,
    fixedQuantity: body.fixedQuantity,
    // Send the number again on the next push.
    sentQuantity: null,
    sentAt: null,
    syncError: null,
  };
  try {
    await OnlineLink.updateOne(
      { product: productId, unit: body.unitId },
      { $set: fields, $setOnInsert: { createdBy: actorId } },
      { upsert: true, runValidators: true },
    );
  } catch (error) {
    if (isDuplicateKeyError(error, 'shop365.productId')) {
      throw conflict('SHOP365_ITEM_LINKED', 'This Shop365 item is already linked to another product');
    }
    throw error;
  }

  const shop365Name = [body.title, body.sizeName].filter(Boolean).join(', ');
  await recordAudit({
    actorId,
    action: 'online_store.link',
    entityType: 'product',
    entityId: product._id,
    entityLabel: product.name,
    changes: [
      { field: 'onlineSize', from: null, to: unitLabel },
      ...(relink ? [{ field: 'shop365Item', from: current?.shop365.title ?? null, to: shop365Name }] : []),
      { field: 'sellOnline', from: current?.sellOnline ?? null, to: body.sellOnline },
      { field: 'buffer', from: current?.buffer ?? null, to: body.buffer },
      { field: 'fixedQuantity', from: current?.fixedQuantity ?? null, to: body.fixedQuantity },
    ].filter((change) => change.field === 'onlineSize' || change.from !== change.to),
  });
  requestStockPush();
  return listProductLinks(productId);
}

/**
 * Removes a link: Shop365 stops tracking the item and sells it as before. Without a
 * Shop365 connection only the POS forgets it.
 */
async function removeLink(linkId, actorId) {
  const link = await OnlineLink.findById(linkId).lean();
  if (!link) {
    throw notFound('LINK_NOT_FOUND', 'Link not found');
  }
  await assertNoOpenOrder(link);
  const options = await shop365Options();
  if (options) {
    try {
      await putLinks(options, [unlinkItem(link)]);
    } catch (error) {
      // The item is gone on Shop365 already: nothing left to unlink there.
      if (!(error instanceof Shop365Error && error.code === 'PRODUCT_NOT_FOUND')) {
        throw asAppError(error);
      }
    }
  }
  await OnlineLink.deleteOne({ _id: link._id });

  const product = await Product.findById(link.product).select('name').lean();
  await recordAudit({
    actorId,
    action: 'online_store.unlink',
    entityType: 'product',
    entityId: link.product,
    entityLabel: product?.name ?? '',
    changes: [{ field: 'shop365Item', from: link.shop365.title, to: null }],
  });
  return product ? listProductLinks(link.product) : [];
}

module.exports = { listShop365Products, listProductLinks, saveProductLink, removeLink };
