const { Router } = require('express');
const controller = require('../controllers/sale.controller');
const { authenticate, requireRole, requirePermission } = require('../middleware/authenticate');
const { validate } = require('../middleware/validate');
const { MANAGEMENT_ROLES } = require('../models/User');
const {
  createSaleBody,
  listSalesQuery,
  saleIdParams,
  voidSaleBody,
  createReturnBody,
} = require('../validators/sale.validators');

/** Till sales: /api/sales. Every role sells; voids and returns need management. */
function createSaleRouter() {
  const router = Router();

  router.use(authenticate);

  router.post(
    '/',
    requirePermission('sell'),
    validate({ body: createSaleBody }),
    controller.createSale,
  );
  router.get('/', validate({ query: listSalesQuery }), controller.listSales);
  router.get('/:saleId', validate({ params: saleIdParams }), controller.getSale);
  router.post(
    '/:saleId/void',
    requireRole(...MANAGEMENT_ROLES),
    requirePermission('voidsAndReturns'),
    validate({ params: saleIdParams, body: voidSaleBody }),
    controller.voidSale,
  );
  router.post(
    '/:saleId/returns',
    requireRole(...MANAGEMENT_ROLES),
    requirePermission('voidsAndReturns'),
    validate({ params: saleIdParams, body: createReturnBody }),
    controller.createReturn,
  );

  return router;
}

module.exports = { createSaleRouter };
