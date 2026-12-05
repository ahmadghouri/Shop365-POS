const productService = require('../services/product.service');

async function listProducts(req, res) {
  const result = await productService.listProducts(req.validated.query);
  res.json({ data: result });
}

async function getCatalog(req, res) {
  const products = await productService.getCatalog();
  res.json({ data: { products } });
}

async function getProduct(req, res) {
  const product = await productService.getProduct(req.validated.params.productId);
  res.json({ data: { product } });
}

async function createProduct(req, res) {
  const product = await productService.createProduct(req.validated.body);
  res.status(201).json({ data: { product } });
}

async function updateProduct(req, res) {
  const product = await productService.updateProduct(
    req.validated.params.productId,
    req.validated.body,
  );
  res.json({ data: { product } });
}

async function generateBarcode(req, res) {
  const barcode = await productService.generateBarcode();
  res.status(201).json({ data: { barcode } });
}

module.exports = {
  listProducts,
  getCatalog,
  getProduct,
  createProduct,
  updateProduct,
  generateBarcode,
};
