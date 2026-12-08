const { Router } = require('express');
const controller = require('../controllers/purchase-order.controller');
const { authenticate, requireRole, requirePermission } = require('../middleware/authenticate');
const { validate } = require('../middleware/validate');
const { MANAGEMENT_ROLES } = require('../models/User');
const {
  listPurchaseOrdersQuery,
  purchaseOrderIdParams,
  purchaseHistoryQuery,
  lastPurchasesQuery,
  createPurchaseOrderBody,
  updatePurchaseOrderBody,
  receivePurchaseOrderBody,
} = require('../validators/purchase-order.validators');

/** Purchase orders: draft, order, cancel and receive. Manager and super_admin only. */
function createPurchaseOrderRouter() {
  const router = Router();

  router.use(authenticate, requireRole(...MANAGEMENT_ROLES));

  router.get('/', validate({ query: listPurchaseOrdersQuery }), controller.listPurchaseOrders);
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
