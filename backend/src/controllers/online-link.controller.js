const onlineLinkService = require('../services/online-link.service');
const onlineCatalogService = require('../services/online-catalog.service');
const { pushStock, requestStockPush } = require('../services/online-sync.service');

async function listShop365Products(req, res) {
  const products = await onlineLinkService.listShop365Products();
  res.json({ data: { products } });
}

async function listProductLinks(req, res) {
  const links = await onlineLinkService.listProductLinks(req.validated.params.productId);
  res.json({ data: { links } });
}

async function saveProductLink(req, res) {
  const links = await onlineLinkService.saveProductLink(
    req.validated.params.productId,
    req.validated.body,
    req.auth.userId,
  );
  res.json({ data: { links } });
}

async function removeLink(req, res) {
  const links = await onlineLinkService.removeLink(req.validated.params.linkId, req.auth.userId);
  res.json({ data: { links } });
}

/**
 * Sends every ticked product and the stock of every linked item now, instead of waiting for
 * the next push. `result` is the stock push, `catalog` the product send.
 */
async function pushStockNow(req, res) {
  const catalog = await onlineCatalogService.pushCatalog({ all: true });
  const result = await pushStock({ all: true });
  res.json({ data: { result, catalog } });
}

async function getProductCatalog(req, res) {
  const catalog = await onlineCatalogService.getProductCatalog(req.validated.params.productId);
  res.json({ data: { catalog } });
}

/** Ticks or unticks products to be sent to Shop365, then sends them soon. */
async function setCatalog(req, res) {
  const { productIds, enabled } = req.validated.body;
  const catalog = await onlineCatalogService.setCatalogEnabled(productIds, enabled, req.auth.userId);
  requestStockPush();
  res.json({ data: { catalog } });
}

module.exports = {
  listShop365Products,
  listProductLinks,
  saveProductLink,
  removeLink,
  pushStockNow,
  getProductCatalog,
  setCatalog,
};
