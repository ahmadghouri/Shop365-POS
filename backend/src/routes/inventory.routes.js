const { Router } = require('express');
const controller = require('../controllers/inventory.controller');
const { authenticate, requireRole, requirePermission } = require('../middleware/authenticate');
const { validate } = require('../middleware/validate');
const { MANAGEMENT_ROLES } = require('../models/User');
const {
  listMovementsQuery,
  createAdjustmentBody,
  listBatchesQuery,
  listTransfersQuery,
  transferIdParams,
  createTransferBody,
} = require('../validators/inventory.validators');

/** Stock movements, adjustments, expiry batches and transfers. Manager and super_admin only. */
function createInventoryRouter() {
  const router = Router();

  router.use(authenticate, requireRole(...MANAGEMENT_ROLES));

  router.get('/movements', validate({ query: listMovementsQuery }), controller.listMovements);
  router.post(
    '/adjustments',
    requirePermission('stock'),
    validate({ body: createAdjustmentBody }),
    controller.createAdjustment,
  );
  router.get('/batches', validate({ query: listBatchesQuery }), controller.listBatches);
  router.get('/transfers', validate({ query: listTransfersQuery }), controller.listTransfers);
  router.post(
    '/transfers',
    requirePermission('transfers'),
    validate({ body: createTransferBody }),
    controller.createTransfer,
  );
  router.get(
    '/transfers/:transferId',
    validate({ params: transferIdParams }),
    controller.getTransfer,
  );

  return router;
}

module.exports = { createInventoryRouter };
