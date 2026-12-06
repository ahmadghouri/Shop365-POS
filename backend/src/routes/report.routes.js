const { Router } = require('express');
const controller = require('../controllers/report.controller');
const { authenticate, requireRole, requirePermission } = require('../middleware/authenticate');
const { validate } = require('../middleware/validate');
const { MANAGEMENT_ROLES } = require('../models/User');
const {
  salesSummaryQuery,
  salesByDayQuery,
  salesByMonthQuery,
  topProductsQuery,
  kaatQuery,
  profitQuery,
  deadStockQuery,
  reorderQuery,
  marginsQuery,
} = require('../validators/report.validators');

/** Dashboard reports. Without the `reports` permission a user only gets their own sales summary. */
function createReportRouter() {
  const router = Router();
  const fullReports = [requireRole(...MANAGEMENT_ROLES), requirePermission('reports')];

  router.use(authenticate);

  router.get('/sales-summary', validate({ query: salesSummaryQuery }), controller.salesSummary);
  router.get(
    '/sales-by-day',
    fullReports,
    validate({ query: salesByDayQuery }),
    controller.salesByDay,
  );
  router.get(
    '/sales-by-month',
    fullReports,
    validate({ query: salesByMonthQuery }),
    controller.salesByMonth,
  );
  router.get(
    '/top-products',
    fullReports,
    validate({ query: topProductsQuery }),
    controller.topProducts,
  );
  router.get('/stock-value', fullReports, controller.stockValue);
  router.get('/supplier-payables', fullReports, controller.supplierPayables);
  router.get('/kaat', fullReports, validate({ query: kaatQuery }), controller.kaat);
  router.get('/profit', fullReports, validate({ query: profitQuery }), controller.profit);
  router.get(
    '/dead-stock',
    fullReports,
    validate({ query: deadStockQuery }),
    controller.deadStock,
  );
  router.get('/reorder', fullReports, validate({ query: reorderQuery }), controller.reorder);
  router.get('/margins', fullReports, validate({ query: marginsQuery }), controller.margins);

  return router;
}

module.exports = { createReportRouter };
