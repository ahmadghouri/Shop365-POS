const { Router } = require('express');
const controller = require('../controllers/sale.controller');
const { authenticate, requirePermission } = require('../middleware/authenticate');
const { validate } = require('../middleware/validate');
const {
  createSaleBody,
  createOfflineSaleBody,
  listSalesQuery,
  saleIdParams,
  voidSaleBody,
  createReturnBody,
  createReturnWithoutReceiptBody,
  createOfflineReturnBody,
} = require('../validators/sale.validators');

/** Till sales: /api/sales. Every role sells; voids and returns need the voidsAndReturns permission. */
function createSaleRouter() {
  const router = Router();

  router.use(authenticate);

  router.post(
    '/',
    requirePermission('sell'),
    validate({ body: createSaleBody }),
    controller.createSale,
  );
  router.post(
    '/offline',
    requirePermission('sell'),
    validate({ body: createOfflineSaleBody }),
    controller.createOfflineSale,
  );
  router.get('/', validate({ query: listSalesQuery }), controller.listSales);
  router.post(
    '/returns',
    requirePermission('voidsAndReturns'),
    validate({ body: createReturnWithoutReceiptBody }),
    controller.createReturnWithoutReceipt,
  );
  router.post(
    '/returns/offline',
    requirePermission('voidsAndReturns'),
    validate({ body: createOfflineReturnBody }),
    controller.createReturnWithoutReceipt,
  );
  router.get('/:saleId', validate({ params: saleIdParams }), controller.getSale);
  router.post(
    '/:saleId/void',
    requirePermission('voidsAndReturns'),
    validate({ params: saleIdParams, body: voidSaleBody }),
    controller.voidSale,
  );
  router.post(
    '/:saleId/returns',
    requirePermission('voidsAndReturns'),
    validate({ params: saleIdParams, body: createReturnBody }),
    controller.createReturn,
  );

  return router;
}

module.exports = { createSaleRouter };
