const { Router } = require('express');
const controller = require('../controllers/cash-count.controller');
const { authenticate, requireRole, requireAccess } = require('../middleware/authenticate');
const { validate } = require('../middleware/validate');
const { MANAGEMENT_ROLES } = require('../models/User');
const {
  createCashCountBody,
  listCashCountsQuery,
  cashCountIdParams,
  approveCashCountBody,
  rejectCashCountBody,
} = require('../validators/cash-count.validators');

/**
 * End-of-day drawer counts, /api/cash-counts: cashiers count, management approves or rejects,
 * management and cashiers with reports read them.
 */
function createCashCountRouter() {
  const router = Router();

  router.use(authenticate);

  router.get('/today', requireRole('cashier'), controller.getToday);
  router.post(
    '/',
    requireRole('cashier'),
    validate({ body: createCashCountBody }),
    controller.createCashCount,
  );
  router.post(
    '/:cashCountId/approve',
    requireRole(...MANAGEMENT_ROLES),
    validate({ params: cashCountIdParams, body: approveCashCountBody }),
    controller.approveCashCount,
  );
  router.post(
    '/:cashCountId/reject',
    requireRole(...MANAGEMENT_ROLES),
    validate({ params: cashCountIdParams, body: rejectCashCountBody }),
    controller.rejectCashCount,
  );
  router.get(
    '/',
    requireAccess('reports'),
    validate({ query: listCashCountsQuery }),
    controller.listCashCounts,
  );

  return router;
}

module.exports = { createCashCountRouter };
