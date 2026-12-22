const reportService = require('../services/report.service');

async function salesSummary(req, res) {
  const report = await reportService.salesSummary({ actor: req.auth, ...req.validated.query });
  res.json({ data: report });
}

async function xReport(req, res) {
  const report = await reportService.xReport(req.validated.query);
  res.json({ data: report });
}

async function salesByDay(req, res) {
  const report = await reportService.salesByDay(req.validated.query);
  res.json({ data: report });
}

async function salesByMonth(req, res) {
  const report = await reportService.salesByMonth(req.validated.query);
  res.json({ data: report });
}

async function topProducts(req, res) {
  const products = await reportService.topProducts(req.validated.query);
  res.json({ data: { products } });
}

async function stockValue(req, res) {
  const report = await reportService.stockValue();
  res.json({ data: report });
}

async function supplierPayables(req, res) {
  const report = await reportService.supplierPayables();
  res.json({ data: report });
}

async function deliveryCharges(req, res) {
  const report = await reportService.deliveryCharges(req.validated.query);
  res.json({ data: report });
}

async function kaat(req, res) {
  const report = await reportService.kaat(req.validated.query);
  res.json({ data: report });
}

async function stockLoss(req, res) {
  const report = await reportService.stockLoss(req.validated.query);
  res.json({ data: report });
}

async function profit(req, res) {
  const report = await reportService.profit(req.validated.query);
  res.json({ data: report });
}

async function deadStock(req, res) {
  const report = await reportService.deadStock(req.validated.query);
  res.json({ data: report });
}

async function reorder(req, res) {
  const report = await reportService.reorder(req.validated.query);
  res.json({ data: report });
}

async function margins(req, res) {
  const report = await reportService.margins(req.validated.query);
  res.json({ data: report });
}

async function stockOverview(req, res) {
  const report = await reportService.stockOverview(req.validated.query);
  res.json({ data: report });
}

async function productReport(req, res) {
  const report = await reportService.productReport({
    ...req.validated.params,
    ...req.validated.query,
  });
  res.json({ data: report });
}

async function productSales(req, res) {
  const result = await reportService.productSales({
    ...req.validated.params,
    ...req.validated.query,
  });
  res.json({ data: result });
}

async function productPriceChanges(req, res) {
  const result = await reportService.productPriceChanges({
    ...req.validated.params,
    ...req.validated.query,
  });
  res.json({ data: result });
}

module.exports = {
  deliveryCharges,
  salesSummary,
  xReport,
  salesByDay,
  salesByMonth,
  topProducts,
  stockValue,
  supplierPayables,
  kaat,
  stockLoss,
  profit,
  deadStock,
  reorder,
  margins,
  stockOverview,
  productReport,
  productSales,
  productPriceChanges,
};
