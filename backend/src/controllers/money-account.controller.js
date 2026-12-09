const moneyAccountService = require('../services/money-account.service');

async function listAccounts(req, res) {
  const accounts = await moneyAccountService.listAccounts(req.validated.query);
  res.json({ data: { accounts } });
}

async function createAccount(req, res) {
  const account = await moneyAccountService.createAccount({
    ...req.validated.body,
    userId: req.auth.userId,
  });
  res.status(201).json({ data: { account } });
}

async function updateAccount(req, res) {
  const account = await moneyAccountService.updateAccount(req.validated.params.accountId, {
    ...req.validated.body,
    userId: req.auth.userId,
  });
  res.json({ data: { account } });
}

async function getLedger(req, res) {
  const ledger = await moneyAccountService.getLedger({
    accountId: req.validated.params.accountId,
    ...req.validated.query,
  });
  res.json({ data: ledger });
}

async function addMoneyIn(req, res) {
  const { entry, account, replayed } = await moneyAccountService.addMoneyIn({
    userId: req.auth.userId,
    accountId: req.validated.params.accountId,
    ...req.validated.body,
  });
  res.status(replayed ? 200 : 201).json({ data: { entry, account } });
}

async function createTransfer(req, res) {
  const { entries, accounts, replayed } = await moneyAccountService.createTransfer({
    userId: req.auth.userId,
    ...req.validated.body,
  });
  res.status(replayed ? 200 : 201).json({ data: { entries, accounts } });
}

async function voidEntry(req, res) {
  const result = await moneyAccountService.voidEntry({
    userId: req.auth.userId,
    entryId: req.validated.params.entryId,
    reason: req.validated.body.reason,
  });
  res.json({ data: result });
}

module.exports = {
  listAccounts,
  createAccount,
  updateAccount,
  getLedger,
  addMoneyIn,
  createTransfer,
  voidEntry,
};
