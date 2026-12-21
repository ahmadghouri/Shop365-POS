const { recordAudit } = require('../lib/audit');
const { badRequest, conflict, notFound } = require('../lib/errors');
const { withIdempotency } = require('../lib/idempotency');
const { paginate } = require('../lib/pagination');
const { runInTransaction } = require('../lib/transaction');
const { nextNumber } = require('../models/Counter');
const { Customer } = require('../models/Customer');
const { CustomerPayment, toPublicCustomerPayment } = require('../models/CustomerPayment');
const { getCustomer } = require('./customer.service');
const { recordDrawerEntry } = require('./drawer.service');

async function toPublicPayments(payments) {
  await CustomerPayment.populate(payments, { path: 'createdBy', select: 'name' });
  return payments.map(toPublicCustomerPayment);
}

async function listPayments({ customerId, page, limit }) {
  await getCustomer(customerId);
  const { items, pagination } = await paginate(
    CustomerPayment,
    { customer: customerId },
    { page, limit, sort: { paidAt: -1, _id: -1 } },
  );
  return { payments: await toPublicPayments(items), pagination };
}

/** Explains why the conditional balance update matched nothing. */
async function overpaymentError(customerId, session) {
  const customer = await Customer.findById(customerId, 'balance').session(session).lean();
  if (!customer) {
    return notFound('CUSTOMER_NOT_FOUND', 'Customer not found');
  }
  return badRequest('CUSTOMER_OVERPAYMENT', 'The amount is more than what this customer owes', {
    balance: customer.balance,
  });
}

/**
 * Cash a customer pays against their khata. The balance never goes below zero. Replaying
 * `clientRequestId` returns the recorded payment.
 */
async function createPayment({ actor, customerId, clientRequestId, amount, note }) {
  const { userId } = actor;
  const { doc, replayed } = await withIdempotency(
    CustomerPayment,
    { clientRequestId, userId },
    () =>
      runInTransaction(async (session) => {
        const customer = await Customer.findOneAndUpdate(
          { _id: customerId, balance: { $gte: amount } },
          { $inc: { balance: -amount } },
          { session },
        );
        if (!customer) {
          throw await overpaymentError(customerId, session);
        }
        const paymentNumber = await nextNumber('customer_payment', 'KP', { session });
        const [payment] = await CustomerPayment.create(
          [
            {
              paymentNumber,
              customer: customerId,
              amount,
              paidAt: new Date(),
              note,
              createdBy: userId,
              clientRequestId,
            },
          ],
          { session },
        );
        await recordDrawerEntry(
          {
            cashier: userId,
            method: 'cash',
            amount,
            kind: 'khata_payment',
            ref: { kind: 'customer_payment', id: payment._id, label: paymentNumber },
          },
          session,
        );
        await recordAudit(
          {
            actorId: userId,
            action: 'customer_payment.create',
            entityType: 'customer',
            entityId: customer._id,
            entityLabel: customer.name,
            changes: [{ field: 'payment', from: null, to: amount }],
          },
          { session },
        );
        return payment;
      }),
  );

  if (!doc.customer.equals(customerId)) {
    throw conflict('IDEMPOTENCY_KEY_REUSED', 'This request id was already used for another customer');
  }
  const [[payment], customer] = await Promise.all([
    toPublicPayments([doc]),
    getCustomer(customerId),
  ]);
  return { payment, customer, replayed };
}

/** Voids a completed payment, so the amount is owed again. */
async function voidPayment({ userId, customerId, paymentId, reason }) {
  const voided = await runInTransaction(async (session) => {
    const payment = await CustomerPayment.findOneAndUpdate(
      { _id: paymentId, customer: customerId, status: 'completed' },
      { $set: { status: 'voided', voidedAt: new Date(), voidedBy: userId, voidReason: reason } },
      { returnDocument: 'after', session },
    );
    if (!payment) {
      const exists = await CustomerPayment.exists({ _id: paymentId, customer: customerId })
        .session(session);
      throw exists
        ? conflict('PAYMENT_ALREADY_VOIDED', 'This payment is already voided')
        : notFound('PAYMENT_NOT_FOUND', 'Payment not found');
    }
    const customer = await Customer.findOneAndUpdate(
      { _id: customerId },
      { $inc: { balance: payment.amount } },
      { session, lean: true },
    );
    // The cash goes back out of the drawer of whoever took it.
    await recordDrawerEntry(
      {
        cashier: payment.createdBy,
        method: 'cash',
        amount: -payment.amount,
        kind: 'khata_payment_void',
        ref: { kind: 'customer_payment', id: payment._id, label: payment.paymentNumber },
      },
      session,
    );
    await recordAudit(
      {
        actorId: userId,
        action: 'customer_payment.void',
        entityType: 'customer',
        entityId: payment.customer,
        entityLabel: customer?.name ?? '',
        changes: [{ field: 'payment', from: payment.amount, to: null }],
      },
      { session },
    );
    return payment;
  });

  const [[payment], customer] = await Promise.all([
    toPublicPayments([voided]),
    getCustomer(customerId),
  ]);
  return { payment, customer };
}

module.exports = { listPayments, createPayment, voidPayment };
