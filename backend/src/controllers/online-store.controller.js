const onlineStoreService = require('../services/online-store.service');

async function getConnection(req, res) {
  const connection = await onlineStoreService.getConnection();
  res.json({ data: { connection } });
}

async function saveConnection(req, res) {
  const connection = await onlineStoreService.saveConnection(req.validated.body, req.auth.userId);
  res.json({ data: { connection } });
}

async function checkConnection(req, res) {
  const connection = await onlineStoreService.checkConnection();
  res.json({ data: { connection } });
}

async function disconnect(req, res) {
  const connection = await onlineStoreService.disconnect(req.auth.userId);
  res.json({ data: { connection } });
}

async function saveMoneyAccounts(req, res) {
  const connection = await onlineStoreService.saveMoneyAccounts(
    req.validated.body,
    req.auth.userId,
  );
  res.json({ data: { connection } });
}

module.exports = { getConnection, saveConnection, checkConnection, disconnect, saveMoneyAccounts };
