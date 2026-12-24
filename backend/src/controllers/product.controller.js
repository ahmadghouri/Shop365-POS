const priceChangeService = require('../services/price-change.service');
const productPackService = require('../services/product-pack.service');
const productService = require('../services/product.service');
const { canSeeCost, checkPermission } = require('../models/User');
const { assertPermission } = require('../middleware/authenticate');

/** Writing a cost needs the same permission as reading it. */
async function assertCostWrite(req) {
  if (req.validated.body.avgCost !== undefined) {
    await assertPermission(req.auth, 'reports');
  }
}

async function listProducts(req, res) {
  const result = await productService.listProducts({
    ...req.validated.query,
    includeCost: await canSeeCost(req.auth),
  });
  res.json({ data: result });
}

async function getCatalog(req, res) {
  const products = await productService.getCatalog({
    includeCost: await checkPermission(req.auth, 'tillCost'),
  });
  res.json({ data: { products } });
}

/** The till catalog without the shop stock; see getCatalogStock. */
async function getCatalogDetails(req, res) {
  const products = await productService.getCatalog({
    includeCost: await checkPermission(req.auth, 'tillCost'),
    withStock: false,
  });
  res.json({ data: { products } });
}

async function getCatalogStock(req, res) {
  const stock = await productService.getCatalogStock();
  res.json({ data: { stock } });
}

async function getProduct(req, res) {
  const product = await productService.getProduct(req.validated.params.productId, {
    includeCost: await canSeeCost(req.auth),
  });
  res.json({ data: { product } });
}

async function createProduct(req, res) {
  await assertCostWrite(req);
  const product = await productService.createProduct({
    ...req.validated.body,
    userId: req.auth.userId,
    includeCost: await canSeeCost(req.auth),
  });
  res.status(201).json({ data: { product } });
}

async function updateProduct(req, res) {
  await assertCostWrite(req);
  const product = await productService.updateProduct(
    req.validated.params.productId,
    { ...req.validated.body, userId: req.auth.userId, includeCost: await canSeeCost(req.auth) },
  );
  res.json({ data: { product } });
}

async function deleteProduct(req, res) {
  await productService.deleteProduct(req.validated.params.productId, { userId: req.auth.userId });
  res.status(204).end();
}

async function getPackSummary(req, res) {
  const summary = await productPackService.getPackSummary(
    req.validated.params.productId,
    req.validated.query,
  );
  res.json({ data: summary });
}

async function createPriceChange(req, res) {
  const { priceChange, products, replayed } = await priceChangeService.createPriceChange({
    ...req.validated.body,
    userId: req.auth.userId,
    includeCost: await canSeeCost(req.auth),
  });
  res.status(replayed ? 200 : 201).json({ data: { priceChange, products } });
}

async function generateBarcode(req, res) {
  const barcode = await productService.generateBarcode();
  res.status(201).json({ data: { barcode } });
}

module.exports = {
  listProducts,
  getCatalog,
  getCatalogDetails,
  getCatalogStock,
  getProduct,
  createProduct,
  updateProduct,
  deleteProduct,
  getPackSummary,
  createPriceChange,
  generateBarcode,
};
