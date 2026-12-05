const reportService = require('../services/report.service');

async function salesSummary(req, res) {
  const report = await reportService.salesSummary({ actor: req.auth, ...req.validated.query });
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

module.exports = { salesSummary, topProducts, stockValue, supplierPayables };
