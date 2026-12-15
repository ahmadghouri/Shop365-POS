const { assertPermission } = require('../middleware/authenticate');
const { canSeeCost } = require('../models/User');
const processingService = require('../services/processing-order.service');

async function listProcessingOrders(req, res) {
  const result = await processingService.listProcessingOrders({
    ...req.validated.query,
    includeCost: await canSeeCost(req.auth),
  });
  res.json({ data: result });
}

async function getProcessingOrder(req, res) {
  const processingOrder = await processingService.getProcessingOrder({
    processingId: req.validated.params.processingId,
    includeCost: await canSeeCost(req.auth),
  });
  res.json({ data: { processingOrder } });
}

async function createProcessingOrder(req, res) {
  const { processingOrder, replayed } = await processingService.createProcessingOrder({
    userId: req.auth.userId,
    ...req.validated.body,
    includeCost: await canSeeCost(req.auth),
  });
  res.status(replayed ? 200 : 201).json({ data: { processingOrder } });
}

async function receiveProcessingOrder(req, res) {
  const { accountId, salePrice } = req.validated.body;
  // Paying the mill from an account and changing the sale price need those switches too.
  if (accountId) {
    await assertPermission(req.auth, 'accounts');
  }
  if (salePrice !== undefined) {
    await assertPermission(req.auth, 'catalog');
  }
  const processingOrder = await processingService.receiveProcessingOrder({
    userId: req.auth.userId,
    processingId: req.validated.params.processingId,
    ...req.validated.body,
    includeCost: await canSeeCost(req.auth),
  });
  res.json({ data: { processingOrder } });
}

async function cancelProcessingOrder(req, res) {
  const processingOrder = await processingService.cancelProcessingOrder({
    userId: req.auth.userId,
    processingId: req.validated.params.processingId,
    reason: req.validated.body.reason,
    includeCost: await canSeeCost(req.auth),
  });
  res.json({ data: { processingOrder } });
}

module.exports = {
  listProcessingOrders,
  getProcessingOrder,
  createProcessingOrder,
  receiveProcessingOrder,
  cancelProcessingOrder,
};
