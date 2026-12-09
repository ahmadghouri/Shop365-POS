const { Router } = require('express');
const controller = require('../controllers/purchase-order.controller');
const { authenticate, requireAccess, requirePermission } = require('../middleware/authenticate');
const { validate } = require('../middleware/validate');
const {
  autoExtraPercentBody,
  listPurchaseOrdersQuery,
  purchaseOrderIdParams,
  purchaseHistoryQuery,
  lastPurchasesQuery,
  createPurchaseOrderBody,
  updatePurchaseOrderBody,
  receivePurchaseOrderBody,
} = require('../validators/purchase-order.validators');

/** Purchase orders: draft, order, cancel and receive. Management, and cashiers given either PO permission. */
function createPurchaseOrderRouter() {
  const router = Router();

  router.use(authenticate, requireAccess('purchaseOrders', 'receivePurchaseOrders'));

  router.get('/', validate({ query: listPurchaseOrdersQuery }), controller.listPurchaseOrders);
  // Drafts made when stock ran low. Before /:purchaseOrderId.
  router.get('/auto', controller.listAutoOrders);
  router.post('/auto/check', requirePermission('purchaseOrders'), controller.draftLowStockOrders);
  // The percent drafts add to the sales: a shop setting, but managers set it here.
  router.put(
    '/auto/extra-percent',
    requirePermission('purchaseOrders'),
    validate({ body: autoExtraPercentBody }),
    controller.updateAutoExtraPercent,
  );
  // Bill prices of past purchases, shown while ordering and receiving. Before /:purchaseOrderId.
  router.get(
    '/purchase-history',
    validate({ query: purchaseHistoryQuery }),
    controller.listPurchaseHistory,
  );
  router.get(
    '/last-purchases',
    validate({ query: lastPurchasesQuery }),
    controller.findLastPurchases,
  );
  router.post(
    '/',
    requirePermission('purchaseOrders'),
    validate({ body: createPurchaseOrderBody }),
    controller.createPurchaseOrder,
  );
  router.get(
    '/:purchaseOrderId',
    validate({ params: purchaseOrderIdParams }),
    controller.getPurchaseOrder,
  );
  router.patch(
    '/:purchaseOrderId',
    requirePermission('purchaseOrders'),
    validate({ params: purchaseOrderIdParams, body: updatePurchaseOrderBody }),
    controller.updatePurchaseOrder,
  );
  router.post(
    '/:purchaseOrderId/order',
    requirePermission('purchaseOrders'),
    validate({ params: purchaseOrderIdParams }),
    controller.orderPurchaseOrder,
  );
  router.post(
    '/:purchaseOrderId/cancel',
    requirePermission('purchaseOrders'),
    validate({ params: purchaseOrderIdParams }),
    controller.cancelPurchaseOrder,
  );
  router.post(
    '/:purchaseOrderId/receive',
    requirePermission('receivePurchaseOrders'),
    validate({ params: purchaseOrderIdParams, body: receivePurchaseOrderBody }),
    controller.receivePurchaseOrder,
  );

  return router;
}

module.exports = { createPurchaseOrderRouter };
