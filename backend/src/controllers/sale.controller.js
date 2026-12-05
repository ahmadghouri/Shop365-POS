const saleService = require('../services/sale.service');

async function createSale(req, res) {
  const { sale, stock, replayed } = await saleService.createSale({
    actor: req.auth,
    ...req.validated.body,
  });
  res.status(replayed ? 200 : 201).json({ data: { sale, stock } });
}

async function listSales(req, res) {
  const result = await saleService.listSales({ actor: req.auth, ...req.validated.query });
  res.json({ data: result });
}

async function getSale(req, res) {
  const sale = await saleService.getSale({ actor: req.auth, saleId: req.validated.params.saleId });
  res.json({ data: { sale } });
}

async function voidSale(req, res) {
  const sale = await saleService.voidSale({
    actor: req.auth,
    saleId: req.validated.params.saleId,
    reason: req.validated.body.reason,
  });
  res.json({ data: { sale } });
}

async function createReturn(req, res) {
  const result = await saleService.createReturn({
    actor: req.auth,
    saleId: req.validated.params.saleId,
    ...req.validated.body,
  });
  res.status(201).json({ data: result });
}

module.exports = { createSale, listSales, getSale, voidSale, createReturn };
