const { Router } = require('express');
const controller = require('../controllers/online-link.controller');
const { authenticate, requireRole, requirePermission } = require('../middleware/authenticate');
const { validate } = require('../middleware/validate');
const {
  productIdParams,
  linkIdParams,
  saveLinkBody,
  setCatalogBody,
} = require('../validators/online-link.validators');

/** Products sold on Shop365: the owner, and managers with the online store switch on. */
function createOnlineLinkRouter() {
  const router = Router();

  router.use(authenticate, requireRole('super_admin', 'manager'), requirePermission('onlineOrders'));

  router.get('/shop365-products', controller.listShop365Products);
  router.get('/products/:productId', validate({ params: productIdParams }), controller.listProductLinks);
  router.put(
    '/products/:productId',
    validate({ params: productIdParams, body: saveLinkBody }),
    controller.saveProductLink,
  );
  router.delete('/:linkId', validate({ params: linkIdParams }), controller.removeLink);
  router.post('/push', controller.pushStockNow);
  router.get(
    '/catalog/products/:productId',
    validate({ params: productIdParams }),
    controller.getProductCatalog,
  );
  router.put('/catalog', validate({ body: setCatalogBody }), controller.setCatalog);

  return router;
}

module.exports = { createOnlineLinkRouter };
