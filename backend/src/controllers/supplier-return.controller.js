const returnService = require('../services/supplier-return.service');

async function listReturns(req, res) {
  const result = await returnService.listReturns({
    supplierId: req.validated.params.supplierId,
    ...req.validated.query,
  });
  res.json({ data: result });
}

async function getReturn(req, res) {
  const supplierReturn = await returnService.getReturn(req.validated.params);
  res.json({ data: { supplierReturn } });
}

async function createReturn(req, res) {
  const { supplierReturn, supplier, replayed } = await returnService.createReturn({
    userId: req.auth.userId,
    supplierId: req.validated.params.supplierId,
    ...req.validated.body,
  });
  res.status(replayed ? 200 : 201).json({ data: { supplierReturn, supplier } });
}

module.exports = { listReturns, getReturn, createReturn };
