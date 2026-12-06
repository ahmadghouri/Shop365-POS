const customerService = require('../services/customer.service');
const paymentService = require('../services/customer-payment.service');

async function listCustomers(req, res) {
  const result = await customerService.listCustomers(req.validated.query);
  res.json({ data: result });
}

async function createCustomer(req, res) {
  const customer = await customerService.createCustomer({
    userId: req.auth.userId,
    ...req.validated.body,
  });
  res.status(201).json({ data: { customer } });
}

async function getCustomer(req, res) {
  const customer = await customerService.getCustomer(req.validated.params.customerId);
  res.json({ data: { customer } });
}

async function updateCustomer(req, res) {
  const customer = await customerService.updateCustomer({
    userId: req.auth.userId,
    customerId: req.validated.params.customerId,
    ...req.validated.body,
  });
  res.json({ data: { customer } });
}

async function getStatement(req, res) {
  const statement = await customerService.getStatement({
    customerId: req.validated.params.customerId,
    ...req.validated.query,
  });
  res.json({ data: statement });
}

async function listPayments(req, res) {
  const result = await paymentService.listPayments({
    customerId: req.validated.params.customerId,
    ...req.validated.query,
  });
  res.json({ data: result });
}

async function createPayment(req, res) {
  const { payment, customer, replayed } = await paymentService.createPayment({
    actor: req.auth,
    customerId: req.validated.params.customerId,
    ...req.validated.body,
  });
  res.status(replayed ? 200 : 201).json({ data: { payment, customer } });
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
  listCustomers,
  createCustomer,
  getCustomer,
  updateCustomer,
  getStatement,
  listPayments,
  createPayment,
  voidPayment,
};
