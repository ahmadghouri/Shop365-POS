const { Router } = require('express');
const controller = require('../controllers/supplier.controller');
const { authenticate, requireRole, requirePermission } = require('../middleware/authenticate');
const { validate } = require('../middleware/validate');
const { MANAGEMENT_ROLES } = require('../models/User');
const {
  listSuppliersQuery,
  supplierIdParams,
  paymentIdParams,
  createSupplierBody,
  updateSupplierBody,
  statementQuery,
  listPaymentsQuery,
  createPaymentBody,
  voidPaymentBody,
} = require('../validators/supplier.validators');

/** Suppliers, their statements and payments. Manager and super_admin only. */
function createSupplierRouter() {
  const router = Router();

  router.use(authenticate, requireRole(...MANAGEMENT_ROLES));

  router.get('/', validate({ query: listSuppliersQuery }), controller.listSuppliers);
  router.post(
    '/',
    requirePermission('suppliers'),
    validate({ body: createSupplierBody }),
    controller.createSupplier,
  );
  router.get('/:supplierId', validate({ params: supplierIdParams }), controller.getSupplier);
  router.patch(
    '/:supplierId',
    requirePermission('suppliers'),
    validate({ params: supplierIdParams, body: updateSupplierBody }),
    controller.updateSupplier,
  );
  router.get(
    '/:supplierId/statement',
    validate({ params: supplierIdParams, query: statementQuery }),
    controller.getStatement,
  );
  router.get(
    '/:supplierId/payments',
    validate({ params: supplierIdParams, query: listPaymentsQuery }),
    controller.listPayments,
  );
  router.post(
    '/:supplierId/payments',
    requirePermission('supplierPayments'),
    validate({ params: supplierIdParams, body: createPaymentBody }),
    controller.createPayment,
  );
  router.post(
    '/:supplierId/payments/:paymentId/void',
    requirePermission('supplierPayments'),
    validate({ params: paymentIdParams, body: voidPaymentBody }),
    controller.voidPayment,
  );

  return router;
}

module.exports = { createSupplierRouter };
