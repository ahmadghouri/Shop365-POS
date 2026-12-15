const { canSeeCost } = require('../models/User');
const expenseService = require('../services/expense.service');

async function listExpenses(req, res) {
  const result = await expenseService.listExpenses({
    ...req.validated.query,
    includeCost: await canSeeCost(req.auth),
  });
  res.json({ data: result });
}

async function createExpense(req, res) {
  const { expense, replayed } = await expenseService.createExpense({
    ...req.validated.body,
    userId: req.auth.userId,
    includeCost: await canSeeCost(req.auth),
  });
  res.status(replayed ? 200 : 201).json({ data: { expense } });
}

async function getExpense(req, res) {
  const expense = await expenseService.getExpense({
    expenseId: req.validated.params.expenseId,
    includeCost: await canSeeCost(req.auth),
  });
  res.json({ data: { expense } });
}

async function voidExpense(req, res) {
  const expense = await expenseService.voidExpense({
    userId: req.auth.userId,
    expenseId: req.validated.params.expenseId,
    reason: req.validated.body.reason,
    includeCost: await canSeeCost(req.auth),
  });
  res.json({ data: { expense } });
}

module.exports = { listExpenses, createExpense, getExpense, voidExpense };
