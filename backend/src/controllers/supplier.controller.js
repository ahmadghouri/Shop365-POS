const supplierService = require('../services/supplier.service');
const paymentService = require('../services/supplier-payment.service');

async function listSuppliers(req, res) {
  const result = await supplierService.listSuppliers(req.validated.query);
  res.json({ data: result });
}

async function createSupplier(req, res) {
  const supplier = await supplierService.createSupplier(req.validated.body);
  res.status(201).json({ data: { supplier } });
}

async function getSupplier(req, res) {
  const supplier = await supplierService.getSupplier(req.validated.params.supplierId);
  res.json({ data: { supplier } });
}

async function updateSupplier(req, res) {
  const supplier = await supplierService.updateSupplier({
    supplierId: req.validated.params.supplierId,
    ...req.validated.body,
  });
  res.json({ data: { supplier } });
}

async function getStatement(req, res) {
  const statement = await supplierService.getStatement({
    supplierId: req.validated.params.supplierId,
    ...req.validated.query,
  });
  res.json({ data: statement });
}

async function listPayments(req, res) {
  const result = await paymentService.listPayments({
    supplierId: req.validated.params.supplierId,
    ...req.validated.query,
  });
  res.json({ data: result });
}

async function listAllPayments(req, res) {
  const result = await paymentService.listAllPayments(req.validated.query);
  res.json({ data: result });
}

async function createPayment(req, res) {
  const { payment, supplier, replayed } = await paymentService.createPayment({
    userId: req.auth.userId,
    supplierId: req.validated.params.supplierId,
    ...req.validated.body,
  });
  res.status(replayed ? 200 : 201).json({ data: { payment, supplier } });
}

async function voidPayment(req, res) {
  const result = await paymentService.voidPayment({
    userId: req.auth.userId,
    ...req.validated.params,
    reason: req.validated.body.reason,
  });
  res.json({ data: result });
}

module.exports = {
  listSuppliers,
  createSupplier,
  getSupplier,
  updateSupplier,
  getStatement,
  listPayments,
  listAllPayments,
  createPayment,
  voidPayment,
};
