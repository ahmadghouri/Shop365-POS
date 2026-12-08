const { Router } = require('express');
const controller = require('../controllers/product.controller');
const { authenticate, requireRole, requirePermission } = require('../middleware/authenticate');
const { validate } = require('../middleware/validate');
const { MANAGEMENT_ROLES } = require('../models/User');
const {
  listProductsQuery,
  productIdParams,
  createProductBody,
  updateProductBody,
} = require('../validators/product.validators');
// The reports' `?dateFrom&dateTo` range.
const { kaatQuery: packsQuery } = require('../validators/report.validators');

/** Products. Every signed-in role reads the till catalog; everything else is management only. */
function createProductRouter() {
  const router = Router();

  router.use(authenticate);
  router.get('/catalog', controller.getCatalog);

  router.use(requireRole(...MANAGEMENT_ROLES));
  router.get('/', validate({ query: listProductsQuery }), controller.listProducts);
  router.post(
    '/',
    requirePermission('catalog'),
    validate({ body: createProductBody }),
    controller.createProduct,
  );
  router.post('/barcodes', requirePermission('catalog'), controller.generateBarcode);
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
