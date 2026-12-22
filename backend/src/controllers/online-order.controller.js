const onlineOrderService = require('../services/online-order.service');
const { syncOnce } = require('../services/online-sync.service');

async function listOnlineOrders(req, res) {
  res.json({ data: await onlineOrderService.listOnlineOrders(req.validated.query) });
}

async function getOnlineOrder(req, res) {
  const order = await onlineOrderService.getOnlineOrder(req.validated.params.orderId);
  res.json({ data: { order } });
}

async function changeStatus(req, res) {
  const order = await onlineOrderService.changeStatus(
    req.validated.params.orderId,
    req.validated.body,
    req.auth.userId,
  );
  res.json({ data: { order } });
}

/** The shop's own Shop365 riders, to pick one for an order. */
async function listRiders(req, res) {
  res.json({ data: await onlineOrderService.listRiders() });
}

async function assignRider(req, res) {
  const order = await onlineOrderService.assignRider(
    req.validated.params.orderId,
    req.validated.body.riderId,
    req.auth.userId,
  );
  res.json({ data: { order } });
}

async function sendToPlatform(req, res) {
  const order = await onlineOrderService.sendToPlatform(req.validated.params.orderId, req.auth.userId);
  res.json({ data: { order } });
}

/** Pulls orders and pushes stock now, instead of waiting for the next cycle. */
async function syncNow(req, res) {
  res.json({ data: await syncOnce() });
}

module.exports = {
  listOnlineOrders,
  getOnlineOrder,
  changeStatus,
  listRiders,
  assignRider,
  sendToPlatform,
  syncNow,
};
