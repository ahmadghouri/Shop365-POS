const { Router } = require('express');
const controller = require('../controllers/finance.controller');
const { authenticate, requireAccess } = require('../middleware/authenticate');
const { validate } = require('../middleware/validate');
const { financeSummaryQuery } = require('../validators/finance.validators');

/** Finance overview: /api/finance. Management, and cashiers given accounts. */
function createFinanceRouter() {
  const router = Router();

  router.use(authenticate, requireAccess('accounts'));
  router.get('/summary', validate({ query: financeSummaryQuery }), controller.getSummary);

  return router;
}

module.exports = { createFinanceRouter };
