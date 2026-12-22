const { Router } = require('express');
const controller = require('../controllers/online-order.controller');
const { authenticate, requireRole, requirePermission } = require('../middleware/authenticate');
const { validate } = require('../middleware/validate');
const {
  orderIdParams,
  listOnlineOrdersQuery,
  changeStatusBody,
  assignRiderBody,
} = require('../validators/online-order.validators');

/** Shop365 orders of this shop: the owner, and managers with the online store switch on. */
function createOnlineOrderRouter() {
  const router = Router();

  router.use(authenticate, requireRole('super_admin', 'manager'), requirePermission('onlineOrders'));

  router.get('/', validate({ query: listOnlineOrdersQuery }), controller.listOnlineOrders);
  router.post('/sync', controller.syncNow);
  router.get('/riders', controller.listRiders);
  router.get('/:orderId', validate({ params: orderIdParams }), controller.getOnlineOrder);
  router.post(
    '/:orderId/status',
    validate({ params: orderIdParams, body: changeStatusBody }),
    controller.changeStatus,
  );
  router.post(
    '/:orderId/rider',
    validate({ params: orderIdParams, body: assignRiderBody }),
    controller.assignRider,
  );
  router.post(
    '/:orderId/send-to-platform',
    validate({ params: orderIdParams }),
    controller.sendToPlatform,
  );

  return router;
}

module.exports = { createOnlineOrderRouter };
