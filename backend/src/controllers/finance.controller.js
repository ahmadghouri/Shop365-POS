const financeService = require('../services/finance.service');

async function getSummary(req, res) {
  const summary = await financeService.getSummary(req.validated.query);
  res.json({ data: { summary } });
}

module.exports = { getSummary };
