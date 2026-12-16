const inventoryService = require('../services/inventory.service');
const { canSeeCost } = require('../models/User');

async function listMovements(req, res) {
  const result = await inventoryService.listMovements({
    ...req.validated.query,
    includeCost: await canSeeCost(req.auth),
  });
  res.json({ data: result });
}

async function createAdjustment(req, res) {
  const { movement, stock, replayed } = await inventoryService.createAdjustment({
    userId: req.auth.userId,
    role: req.auth.role,
    ...req.validated.body,
    includeCost: await canSeeCost(req.auth),
  });
  res.status(replayed ? 200 : 201).json({ data: { movement, stock } });
}

async function listBatches(req, res) {
  const result = await inventoryService.listBatches(req.validated.query);
  res.json({ data: result });
}

async function listTransfers(req, res) {
  const result = await inventoryService.listTransfers(req.validated.query);
  res.json({ data: result });
}

async function getTransfer(req, res) {
  const transfer = await inventoryService.getTransfer(req.validated.params.transferId);
  res.json({ data: { transfer } });
}

async function createTransfer(req, res) {
  const { transfer, replayed } = await inventoryService.createTransfer({
    userId: req.auth.userId,
    ...req.validated.body,
  });
  res.status(replayed ? 200 : 201).json({ data: { transfer } });
}

module.exports = {
  listMovements,
  createAdjustment,
  listBatches,
  listTransfers,
  getTransfer,
  createTransfer,
};
