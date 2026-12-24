const { Router } = require('express');
const controller = require('../controllers/product.controller');
const { authenticate, requireAccess, requirePermission } = require('../middleware/authenticate');
const { validate } = require('../middleware/validate');
const {
  listProductsQuery,
  productIdParams,
  createProductBody,
  updateProductBody,
  createPriceChangeBody,
} = require('../validators/product.validators');
// The reports' `?dateFrom&dateTo` range.
const { kaatQuery: packsQuery } = require('../validators/report.validators');

/** Products. Every signed-in role reads the till catalog; the rest needs a product-related permission. */
function createProductRouter() {
  const router = Router();

  router.use(authenticate);
  router.get('/catalog', controller.getCatalog);
  // The till loads these two apart, so a sale (stock) does not resend every product (details).
  router.get('/catalog/details', controller.getCatalogDetails);
  router.get('/catalog/stock', controller.getCatalogStock);

  router.use(
    requireAccess('catalog', 'stock', 'transfers', 'purchaseOrders', 'receivePurchaseOrders', 'reports'),
  );
  router.get('/', validate({ query: listProductsQuery }), controller.listProducts);
  router.post(
    '/',
    requirePermission('catalog'),
    validate({ body: createProductBody }),
    controller.createProduct,
  );
  router.post('/barcodes', requirePermission('catalog'), controller.generateBarcode);
  router.post(
    '/price-changes',
    requirePermission('catalog'),
    validate({ body: createPriceChangeBody }),
    controller.createPriceChange,
  );
  router.get('/:productId', validate({ params: productIdParams }), controller.getProduct);
  router.get(
    '/:productId/packs',
    validate({ params: productIdParams, query: packsQuery }),
    controller.getPackSummary,
  );
  router.patch(
    '/:productId',
    requirePermission('catalog'),
    validate({ params: productIdParams, body: updateProductBody }),
    controller.updateProduct,
  );
  router.delete(
    '/:productId',
    requirePermission('catalog'),
    validate({ params: productIdParams }),
    controller.deleteProduct,
  );

  return router;
}

module.exports = { createProductRouter };
