const { Router } = require('express');
const controller = require('../controllers/inventory.controller');
const { authenticate, requireAccess, requirePermission } = require('../middleware/authenticate');
const { validate } = require('../middleware/validate');
const {
  listMovementsQuery,
  createAdjustmentBody,
  listBatchesQuery,
  listTransfersQuery,
  transferIdParams,
  createTransferBody,
} = require('../validators/inventory.validators');
const countController = require('../controllers/stock-count.controller');
const {
  listCountsQuery,
  countIdParams,
  createCountBody,
  updateCountLinesBody,
} = require('../validators/stock-count.validators');
const conversionController = require('../controllers/stock-conversion.controller');
const {
  listConversionsQuery,
  createConversionBody,
} = require('../validators/stock-conversion.validators');
const processingController = require('../controllers/processing-order.controller');
const {
  listProcessingQuery,
  processingIdParams,
  createProcessingBody,
  receiveProcessingBody,
  cancelProcessingBody,
} = require('../validators/processing-order.validators');

/**
 * Stock movements, adjustments, expiry batches, transfers, counts, conversions and processing.
 * Management, and cashiers given stock or transfers.
 */
function createInventoryRouter() {
  const router = Router();

  router.use(authenticate, requireAccess('stock', 'transfers'));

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

  router.get('/counts', validate({ query: listCountsQuery }), countController.listCounts);
  router.post(
    '/counts',
    requirePermission('stock'),
    validate({ body: createCountBody }),
    countController.createCount,
  );
  router.get('/counts/:countId', validate({ params: countIdParams }), countController.getCount);
  router.patch(
    '/counts/:countId/lines',
    requirePermission('stock'),
    validate({ params: countIdParams, body: updateCountLinesBody }),
    countController.updateCountLines,
  );
  router.post(
    '/counts/:countId/complete',
    requirePermission('stock'),
    validate({ params: countIdParams }),
    countController.completeCount,
  );
  router.post(
    '/counts/:countId/cancel',
    requirePermission('stock'),
    validate({ params: countIdParams }),
    countController.cancelCount,
  );

  router.get(
    '/conversions',
    validate({ query: listConversionsQuery }),
    conversionController.listConversions,
  );
  router.post(
    '/conversions',
    requirePermission('stock'),
    validate({ body: createConversionBody }),
    conversionController.createConversion,
  );

  router.get(
    '/processing',
    validate({ query: listProcessingQuery }),
    processingController.listProcessingOrders,
  );
  router.post(
    '/processing',
    requirePermission('stock'),
    validate({ body: createProcessingBody }),
    processingController.createProcessingOrder,
  );
  router.get(
    '/processing/:processingId',
    validate({ params: processingIdParams }),
    processingController.getProcessingOrder,
  );
  router.post(
    '/processing/:processingId/receive',
    requirePermission('stock'),
    validate({ params: processingIdParams, body: receiveProcessingBody }),
    processingController.receiveProcessingOrder,
  );
  router.post(
    '/processing/:processingId/cancel',
    requirePermission('stock'),
    validate({ params: processingIdParams, body: cancelProcessingBody }),
    processingController.cancelProcessingOrder,
  );

  return router;
}

module.exports = { createInventoryRouter };
