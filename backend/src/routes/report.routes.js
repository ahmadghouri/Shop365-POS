const { Router } = require('express');
const controller = require('../controllers/report.controller');
const { authenticate, requireRole, requirePermission } = require('../middleware/authenticate');
const { validate } = require('../middleware/validate');
const { MANAGEMENT_ROLES } = require('../models/User');
const { salesSummaryQuery, topProductsQuery } = require('../validators/report.validators');

/** Dashboard reports. Without the `reports` permission a user only gets their own sales summary. */
function createReportRouter() {
  const router = Router();
  const fullReports = [requireRole(...MANAGEMENT_ROLES), requirePermission('reports')];

  router.use(authenticate);

  router.get('/sales-summary', validate({ query: salesSummaryQuery }), controller.salesSummary);
  router.get(
    '/top-products',
    fullReports,
    validate({ query: topProductsQuery }),
    controller.topProducts,
  );
  router.get('/stock-value', fullReports, controller.stockValue);
  router.get('/supplier-payables', fullReports, controller.supplierPayables);

  return router;
}

module.exports = { createReportRouter };
