const { Router } = require('express');
const controller = require('../controllers/expense.controller');
const {
  authenticate,
  requireAccess,
  requirePermission,
  requireRole,
} = require('../middleware/authenticate');
const { validate } = require('../middleware/validate');
const {
  listExpensesQuery,
  expenseIdParams,
  createExpenseBody,
  voidExpenseBody,
} = require('../validators/expense.validators');

/** Money paid out and products given from stock. Only a super_admin voids one. */
function createExpenseRouter() {
  const router = Router();

  router.use(authenticate, requireAccess('accounts'));

  router.get('/', validate({ query: listExpensesQuery }), controller.listExpenses);
  router.post(
    '/',
    requirePermission('accounts'),
    validate({ body: createExpenseBody }),
    controller.createExpense,
  );
  router.get('/:expenseId', validate({ params: expenseIdParams }), controller.getExpense);
  router.post(
    '/:expenseId/void',
    requireRole('super_admin'),
    validate({ params: expenseIdParams, body: voidExpenseBody }),
    controller.voidExpense,
  );

  return router;
}

module.exports = { createExpenseRouter };
