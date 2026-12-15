const cashCountService = require('../services/cash-count.service');

async function getToday(req, res) {
  res.json({ data: await cashCountService.getToday(req.auth) });
}

async function createCashCount(req, res) {
  const { cashCount, replayed } = await cashCountService.createCashCount({
    actor: req.auth,
    ...req.validated.body,
  });
  res.status(replayed ? 200 : 201).json({ data: { cashCount } });
}

async function approveCashCount(req, res) {
  res.json({
    data: await cashCountService.approveCashCount({
      actor: req.auth,
      cashCountId: req.validated.params.cashCountId,
    }),
  });
}

async function rejectCashCount(req, res) {
  res.json({
    data: await cashCountService.rejectCashCount({
      actor: req.auth,
      cashCountId: req.validated.params.cashCountId,
      ...req.validated.body,
    }),
  });
}

async function listCashCounts(req, res) {
  res.json({ data: await cashCountService.listCashCounts(req.validated.query) });
}

module.exports = { getToday, createCashCount, approveCashCount, rejectCashCount, listCashCounts };
