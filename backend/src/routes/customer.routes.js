const { Router } = require('express');
const controller = require('../controllers/customer.controller');
const { forbidden } = require('../lib/errors');
const { authenticate, requireRole, requirePermission } = require('../middleware/authenticate');
const { validate } = require('../middleware/validate');
const { MANAGEMENT_ROLES, checkPermission } = require('../models/User');
const {
  listCustomersQuery,
  customerIdParams,
  paymentIdParams,
  createCustomerBody,
  updateCustomerBody,
  statementQuery,
  listPaymentsQuery,
  createPaymentBody,
  voidPaymentBody,
} = require('../validators/customer.validators');

/** `customers` may create any customer; a seller may quick-add one at the till, without a credit limit. */
async function canCreateCustomer(req, res, next) {
  if (await checkPermission(req.auth, 'customers')) {
    return next();
  }
  if (!(await checkPermission(req.auth, 'sell'))) {
    throw forbidden('PERMISSION_DENIED', 'The owner has turned this off for your account.');
  }
  if (req.validated.body.creditLimit) {
    throw forbidden('FORBIDDEN', 'Only a manager can set a credit limit');
  }
  return next();
}

/** Customers and their khata (credit): /api/customers. Every signed-in user can read them. */
function createCustomerRouter() {
  const router = Router();

  router.use(authenticate);

  router.get('/', validate({ query: listCustomersQuery }), controller.listCustomers);
  router.post(
    '/',
    validate({ body: createCustomerBody }),
    canCreateCustomer,
    controller.createCustomer,
  );
  router.get('/:customerId', validate({ params: customerIdParams }), controller.getCustomer);
  router.patch(
    '/:customerId',
    requireRole(...MANAGEMENT_ROLES),
    requirePermission('customers'),
    validate({ params: customerIdParams, body: updateCustomerBody }),
    controller.updateCustomer,
  );
  router.get(
    '/:customerId/statement',
    validate({ params: customerIdParams, query: statementQuery }),
    controller.getStatement,
  );
  router.get(
    '/:customerId/payments',
    validate({ params: customerIdParams, query: listPaymentsQuery }),
    controller.listPayments,
  );
  router.post(
    '/:customerId/payments',
    requirePermission('sell'),
    validate({ params: customerIdParams, body: createPaymentBody }),
    controller.createPayment,
  );
  router.post(
    '/:customerId/payments/:paymentId/void',
    requireRole(...MANAGEMENT_ROLES),
    requirePermission('customers'),
    validate({ params: paymentIdParams, body: voidPaymentBody }),
    controller.voidPayment,
  );

  return router;
}

module.exports = { createCustomerRouter };
