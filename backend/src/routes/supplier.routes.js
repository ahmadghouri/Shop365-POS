const { Router } = require('express');
const controller = require('../controllers/supplier.controller');
const { authenticate, requireAccess, requirePermission } = require('../middleware/authenticate');
const { validate } = require('../middleware/validate');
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
const returnController = require('../controllers/supplier-return.controller');
const {
  listReturnsQuery,
  returnIdParams,
  createReturnBody,
} = require('../validators/supplier-return.validators');

/** Suppliers, their statements, payments and returns. Management, and cashiers given a supplier or PO permission. */
function createSupplierRouter() {
  const router = Router();

  router.use(
    authenticate,
    requireAccess('suppliers', 'supplierPayments', 'purchaseOrders', 'receivePurchaseOrders'),
  );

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
    requirePermission('voidSupplierPayments'),
    validate({ params: paymentIdParams, body: voidPaymentBody }),
    controller.voidPayment,
  );
  router.get(
    '/:supplierId/returns',
    validate({ params: supplierIdParams, query: listReturnsQuery }),
    returnController.listReturns,
  );
  router.get(
    '/:supplierId/returns/:returnId',
    validate({ params: returnIdParams }),
    returnController.getReturn,
  );
  router.post(
    '/:supplierId/returns',
    // A return lowers what we owe, like a payment.
    requirePermission('purchaseOrders'),
    requirePermission('supplierPayments'),
    validate({ params: supplierIdParams, body: createReturnBody }),
    returnController.createReturn,
  );

  return router;
}

module.exports = { createSupplierRouter };
