const { recordAudit } = require('../lib/audit');
const { badRequest, conflict, notFound } = require('../lib/errors');
const { withIdempotency } = require('../lib/idempotency');
const { paginate } = require('../lib/pagination');
const { runInTransaction } = require('../lib/transaction');
const { nextNumber } = require('../models/Counter');
const { Supplier } = require('../models/Supplier');
const { SupplierPayment, toPublicPayment } = require('../models/SupplierPayment');
const { getSupplier } = require('./supplier.service');

async function toPublicPayments(payments) {
  await SupplierPayment.populate(payments, { path: 'createdBy', select: 'name' });
  return payments.map(toPublicPayment);
}

async function listPayments({ supplierId, page, limit }) {
  await getSupplier(supplierId);
  const { items, pagination } = await paginate(
    SupplierPayment,
    { supplier: supplierId },
    { page, limit, sort: { paidAt: -1, _id: -1 } },
  );
  return { payments: await toPublicPayments(items), pagination };
}

/** Writes a payment document. The caller changes the supplier balance in the same transaction. */
async function recordPayment({ supplierId, amount, paidAt, note, userId, clientRequestId }, session) {
  const paymentNumber = await nextNumber('supplier_payment', 'PAY', { session });
  const [payment] = await SupplierPayment.create(
    [
      {
        paymentNumber,
        supplier: supplierId,
        amount,
        paidAt,
        note,
        createdBy: userId,
        clientRequestId,
      },
    ],
    { session },
  );
  return payment;
}

/** Explains why the conditional balance update matched nothing. */
async function overpaymentError(supplierId, session) {
  const supplier = await Supplier.findById(supplierId, 'balance').session(session).lean();
  if (!supplier) {
    return notFound('SUPPLIER_NOT_FOUND', 'Supplier not found');
  }
  return badRequest('SUPPLIER_OVERPAYMENT', 'The amount is more than what we owe this supplier', {
    balance: supplier.balance,
  });
}

/**
 * Pays a supplier in cash. The balance can never go below zero. Replaying the
 * same `clientRequestId` returns the recorded payment.
 */
async function createPayment({ userId, supplierId, clientRequestId, amount, paidAt, note }) {
  const { doc, replayed } = await withIdempotency(
    SupplierPayment,
    { clientRequestId, userId },
    () =>
      runInTransaction(async (session) => {
        const supplier = await Supplier.findOneAndUpdate(
          { _id: supplierId, balance: { $gte: amount } },
          { $inc: { balance: -amount } },
          { session },
        );
        if (!supplier) {
          throw await overpaymentError(supplierId, session);
        }
        const payment = await recordPayment(
          { supplierId, amount, paidAt: paidAt ?? new Date(), note, userId, clientRequestId },
          session,
        );
        await recordAudit(
          {
            actorId: userId,
            action: 'supplier_payment.create',
            entityType: 'supplier_payment',
            entityId: payment._id,
            entityLabel: `${payment.paymentNumber} (${supplier.name})`,
            changes: [{ field: 'amount', from: null, to: amount }],
          },
          { session },
        );
        return payment;
      }),
  );

  if (String(doc.supplier) !== supplierId) {
    throw conflict('IDEMPOTENCY_KEY_REUSED', 'This request id was already used for another supplier');
  }
  const [[payment], supplier] = await Promise.all([
    toPublicPayments([doc]),
    getSupplier(supplierId),
  ]);
  return { payment, supplier, replayed };
}

/** Voids a completed payment and adds its amount back to what we owe. */
async function voidPayment({ userId, supplierId, paymentId, reason }) {
  const voided = await runInTransaction(async (session) => {
    const payment = await SupplierPayment.findOneAndUpdate(
      { _id: paymentId, supplier: supplierId, status: 'completed' },
      { $set: { status: 'voided', voidedAt: new Date(), voidedBy: userId, voidReason: reason } },
      { new: true, session },
    );
    if (!payment) {
      const exists = await SupplierPayment.exists({ _id: paymentId, supplier: supplierId })
        .session(session);
      throw exists
        ? conflict('PAYMENT_ALREADY_VOIDED', 'This payment is already voided')
        : notFound('PAYMENT_NOT_FOUND', 'Payment not found');
    }
    const supplier = await Supplier.findOneAndUpdate(
      { _id: supplierId },
      { $inc: { balance: payment.amount } },
      { session, projection: 'name', lean: true },
    );
    await recordAudit(
      {
        actorId: userId,
        action: 'supplier_payment.void',
        entityType: 'supplier_payment',
        entityId: payment._id,
        entityLabel: `${payment.paymentNumber} (${supplier.name})`,
        changes: [{ field: 'status', from: 'completed', to: 'voided' }],
      },
      { session },
    );
    return payment;
  });

  const [[payment], supplier] = await Promise.all([
    toPublicPayments([voided]),
    getSupplier(supplierId),
  ]);
  return { payment, supplier };
}

module.exports = { listPayments, recordPayment, createPayment, voidPayment };
