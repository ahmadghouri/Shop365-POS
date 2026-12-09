const { Router } = require('express');
const controller = require('../controllers/supplier.controller');
const { authenticate, requireAccess } = require('../middleware/authenticate');
const { validate } = require('../middleware/validate');
const { listAllPaymentsQuery } = require('../validators/supplier.validators');

/** Every supplier's payments in one list. Management, and cashiers who pay suppliers or keep the accounts. */
function createSupplierPaymentRouter() {
  const router = Router();

  router.use(authenticate, requireAccess('supplierPayments', 'accounts'));

  router.get('/', validate({ query: listAllPaymentsQuery }), controller.listAllPayments);

  return router;
}

module.exports = { createSupplierPaymentRouter };
