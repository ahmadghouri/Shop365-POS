const { assertPermission } = require('../middleware/authenticate');
const autoReorderService = require('../services/auto-reorder.service');
const purchaseHistoryService = require('../services/purchase-history.service');
const purchaseOrderService = require('../services/purchase-order.service');
const settingsService = require('../services/settings.service');

async function listPurchaseOrders(req, res) {
  const result = await purchaseOrderService.listPurchaseOrders(req.validated.query);
  res.json({ data: result });
}

async function listPurchaseHistory(req, res) {
  const result = await purchaseHistoryService.listPurchaseHistory(req.validated.query);
  res.json({ data: result });
}

async function findLastPurchases(req, res) {
  const lastPurchases = await purchaseHistoryService.findLastPurchases(
    req.validated.query.productIds,
  );
  res.json({ data: { lastPurchases } });
}

async function createPurchaseOrder(req, res) {
  const purchaseOrder = await purchaseOrderService.createPurchaseOrder({
    userId: req.auth.userId,
    ...req.validated.body,
  });
  res.status(201).json({ data: { purchaseOrder } });
}

async function getPurchaseOrder(req, res) {
  const purchaseOrder = await purchaseOrderService.getPurchaseOrder(
    req.validated.params.purchaseOrderId,
  );
  res.json({ data: { purchaseOrder } });
}

async function updatePurchaseOrder(req, res) {
  const purchaseOrder = await purchaseOrderService.updatePurchaseOrder({
    purchaseOrderId: req.validated.params.purchaseOrderId,
    ...req.validated.body,
  });
  res.json({ data: { purchaseOrder } });
}

async function orderPurchaseOrder(req, res) {
  const purchaseOrder = await purchaseOrderService.orderPurchaseOrder(
    req.validated.params.purchaseOrderId,
  );
  res.json({ data: { purchaseOrder } });
}

async function cancelPurchaseOrder(req, res) {
  const purchaseOrder = await purchaseOrderService.cancelPurchaseOrder(
    req.validated.params.purchaseOrderId,
  );
  res.json({ data: { purchaseOrder } });
}

async function receivePurchaseOrder(req, res) {
  // Paying now records a supplier payment, so it needs that switch too.
  if (req.validated.body.paidAmount > 0) {
    await assertPermission(req.auth, 'supplierPayments');
  }
  const result = await purchaseOrderService.receivePurchaseOrder({
    userId: req.auth.userId,
    purchaseOrderId: req.validated.params.purchaseOrderId,
    ...req.validated.body,
  });
  res.json({ data: result });
}

async function listAutoOrders(req, res) {
  res.json({ data: await autoReorderService.listAutoOrders() });
}

async function draftLowStockOrders(req, res) {
  res.json({ data: await autoReorderService.draftLowStockOrders() });
}

async function updateAutoExtraPercent(req, res) {
  const settings = await settingsService.updateSettings(
    { reorderExtraPercent: req.validated.body.extraPercent },
    req.auth.userId,
  );
  res.json({ data: { settings } });
}

module.exports = {
  listAutoOrders,
  draftLowStockOrders,
  updateAutoExtraPercent,
  listPurchaseOrders,
  listPurchaseHistory,
  findLastPurchases,
  createPurchaseOrder,
  getPurchaseOrder,
  updatePurchaseOrder,
  orderPurchaseOrder,
  cancelPurchaseOrder,
  receivePurchaseOrder,
};
