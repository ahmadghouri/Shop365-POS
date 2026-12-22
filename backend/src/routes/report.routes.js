const { Router } = require('express');
const controller = require('../controllers/report.controller');
const { authenticate, requirePermission } = require('../middleware/authenticate');
const { validate } = require('../middleware/validate');
const {
  deliveryChargesQuery,
  salesSummaryQuery,
  xReportQuery,
  salesByDayQuery,
  salesByMonthQuery,
  topProductsQuery,
  kaatQuery,
  stockLossQuery,
  profitQuery,
  deadStockQuery,
  reorderQuery,
  marginsQuery,
  stockOverviewQuery,
  productReportQuery,
  productHistoryQuery,
} = require('../validators/report.validators');
const { productIdParams } = require('../validators/product.validators');

/** Dashboard reports. Without the `reports` permission a user only gets their own sales summary. */
function createReportRouter() {
  const router = Router();
  const fullReports = requirePermission('reports');

  router.use(authenticate);

  router.get('/sales-summary', validate({ query: salesSummaryQuery }), controller.salesSummary);
  router.get('/x-report', fullReports, validate({ query: xReportQuery }), controller.xReport);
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
  router.get(
    '/delivery-charges',
    fullReports,
    validate({ query: deliveryChargesQuery }),
    controller.deliveryCharges,
  );
  router.get('/kaat', fullReports, validate({ query: kaatQuery }), controller.kaat);
  router.get(
    '/stock-loss',
    fullReports,
    validate({ query: stockLossQuery }),
    controller.stockLoss,
  );
  router.get('/profit', fullReports, validate({ query: profitQuery }), controller.profit);
  router.get(
    '/dead-stock',
    fullReports,
    validate({ query: deadStockQuery }),
    controller.deadStock,
  );
  router.get('/reorder', fullReports, validate({ query: reorderQuery }), controller.reorder);
  router.get('/margins', fullReports, validate({ query: marginsQuery }), controller.margins);
  router.get(
    '/stock-overview',
    fullReports,
    validate({ query: stockOverviewQuery }),
    controller.stockOverview,
  );
  router.get(
    '/products/:productId',
    fullReports,
    validate({ params: productIdParams, query: productReportQuery }),
    controller.productReport,
  );
  router.get(
    '/products/:productId/sales',
    fullReports,
    validate({ params: productIdParams, query: productHistoryQuery }),
    controller.productSales,
  );
  router.get(
    '/products/:productId/price-changes',
    fullReports,
    validate({ params: productIdParams, query: productHistoryQuery }),
    controller.productPriceChanges,
  );

  return router;
}

module.exports = { createReportRouter };
