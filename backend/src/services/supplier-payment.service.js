const { Types } = require('mongoose');
const { recordAudit } = require('../lib/audit');
const { zonedDayRange } = require('../lib/dates');
const { badRequest, conflict, notFound } = require('../lib/errors');
const { withIdempotency } = require('../lib/idempotency');
const { paginate } = require('../lib/pagination');
const { runInTransaction } = require('../lib/transaction');
const { nextNumber } = require('../models/Counter');
const { MoneyAccount } = require('../models/MoneyAccount');
const { PurchaseOrder } = require('../models/PurchaseOrder');
const { Supplier } = require('../models/Supplier');
const {
  SupplierPayment,
  PAYMENT_REFS,
  toPublicPayment,
} = require('../models/SupplierPayment');
const { linkAttachments } = require('./attachment.service');
const { postAccountEntry } = require('./money-account.service');
const { getSettings } = require('./settings.service');
const { getSupplier } = require('./supplier.service');

async function toPublicPayments(payments) {
  await SupplierPayment.populate(payments, PAYMENT_REFS);
  return payments.map(toPublicPayment);
}

/** "PAY-000001 (Ahmed Traders)", as audits and account entries name a payment. */
const paymentLabel = (payment, supplier) => `${payment.paymentNumber} (${supplier.name})`;

/** The ledger links a payment's entries to the supplier's page, so `id` is the supplier. */
const entryRef = (payment, supplier) => ({
  kind: 'supplier_payment',
  id: supplier._id,
  label: paymentLabel(payment, supplier),
});

async function listPayments({ supplierId, page, limit }) {
  await getSupplier(supplierId);
  const { items, pagination } = await paginate(
    SupplierPayment,
    { supplier: supplierId },
    { page, limit, sort: { paidAt: -1, _id: -1 } },
  );
  return { payments: await toPublicPayments(items), pagination };
}

/** Every supplier's payments, newest first. Dates are whole shop-timezone days. */
async function listAllPayments({ supplierId, accountId, dateFrom, dateTo, page, limit }) {
  const filter = {};
  if (supplierId) {
    filter.supplier = supplierId;
  }
  if (accountId) {
    filter.account = accountId;
  }
  if (dateFrom || dateTo) {
    const { timezone } = await getSettings();
    const { start, end } = zonedDayRange({ dateFrom, dateTo, timeZone: timezone });
    filter.paidAt = { $gte: start, $lt: end };
  }

  const { items, pagination } = await paginate(SupplierPayment, filter, {
    page,
    limit,
    sort: { paidAt: -1, _id: -1 },
  });
  await SupplierPayment.populate(items, { path: 'supplier', select: 'name' });
  const payments = (await toPublicPayments(items)).map((payment, index) => ({
    ...payment,
    supplier: { id: payment.supplierId, name: items[index].supplier.name },
  }));
  return { payments, pagination };
}

/**
 * Writes a payment and takes its amount out of `accountId`, inside the caller's transaction.
 * `supplier` needs `_id` and `name`. The caller changes the supplier balance.
 */
async function recordPayment(
  {
    supplier,
    accountId,
    amount,
    paidAt,
    paidTo,
    reference,
    purchaseOrderId,
    note,
    attachmentIds,
    userId,
    clientRequestId,
  },
  session,
) {
  const account = await MoneyAccount.findById(accountId, 'type').session(session).lean();
  if (!account) {
    throw notFound('ACCOUNT_NOT_FOUND', 'Account not found');
  }
  const paymentId = new Types.ObjectId();
  const attachments = await linkAttachments(
    { attachmentIds, userId, owner: { kind: 'supplier_payment', id: paymentId } },
    session,
  );
  const paymentNumber = await nextNumber('supplier_payment', 'PAY', { session });
  const [payment] = await SupplierPayment.create(
    [
      {
        _id: paymentId,
        paymentNumber,
        supplier: supplier._id,
        amount,
        account: accountId,
        method: account.type,
        paidAt,
        paidTo,
        reference,
        purchaseOrder: purchaseOrderId,
        attachments,
        note,
        createdBy: userId,
        clientRequestId,
      },
    ],
    { session },
  );
  await postAccountEntry(
    {
      accountId,
      amount: -amount,
      type: 'supplier_payment',
      occurredAt: paidAt,
      note: payment.note,
      ref: entryRef(payment, supplier),
      userId,
    },
    session,
  );
  return payment;
}

/** A payment can be for any order of the same supplier that was not cancelled. */
async function assertPayableOrder(purchaseOrderId, supplierId, session) {
  const order = await PurchaseOrder.exists({
    _id: purchaseOrderId,
    supplier: supplierId,
    status: { $ne: 'cancelled' },
  }).session(session);
  if (!order) {
    throw badRequest(
      'PURCHASE_ORDER_INVALID',
      'Choose a purchase order of this supplier that is not cancelled',
    );
  }
}

/**
 * Pays a supplier from one of our money accounts. Paying more than we owe keeps the rest as an
 * advance (a balance below zero). Replaying the same `clientRequestId` returns the recorded payment.
 */
async function createPayment({ userId, supplierId, clientRequestId, purchaseOrderId, ...details }) {
  const { doc, replayed } = await withIdempotency(
    SupplierPayment,
    { clientRequestId, userId },
    () =>
      runInTransaction(async (session) => {
        const supplier = await Supplier.findOneAndUpdate(
          { _id: supplierId },
          { $inc: { balance: -details.amount } },
          { session },
        );
        if (!supplier) {
          throw notFound('SUPPLIER_NOT_FOUND', 'Supplier not found');
        }
        if (purchaseOrderId) {
          await assertPayableOrder(purchaseOrderId, supplierId, session);
        }
        const payment = await recordPayment(
          {
            ...details,
            supplier,
            purchaseOrderId,
            paidAt: details.paidAt ?? new Date(),
            userId,
            clientRequestId,
          },
          session,
        );
        await recordAudit(
          {
            actorId: userId,
            action: 'supplier_payment.create',
            entityType: 'supplier_payment',
            entityId: payment._id,
            entityLabel: paymentLabel(payment, supplier),
            changes: [{ field: 'amount', from: null, to: payment.amount }],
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

/**
 * Voids a completed payment: its amount is owed again and goes back to its account as a
 * reversal entry. Payments from before money accounts have no account to put it back in.
 */
async function voidPayment({ userId, supplierId, paymentId, reason }) {
  const voided = await runInTransaction(async (session) => {
    const payment = await SupplierPayment.findOneAndUpdate(
      { _id: paymentId, supplier: supplierId, status: 'completed' },
      { $set: { status: 'voided', voidedAt: new Date(), voidedBy: userId, voidReason: reason } },
      { returnDocument: 'after', session },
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
    if (payment.account) {
      await postAccountEntry(
        {
          accountId: payment.account,
          amount: payment.amount,
          type: 'reversal',
          note: reason,
          ref: entryRef(payment, supplier),
          userId,
        },
        session,
      );
    }
    await recordAudit(
      {
        actorId: userId,
        action: 'supplier_payment.void',
        entityType: 'supplier_payment',
        entityId: payment._id,
        entityLabel: paymentLabel(payment, supplier),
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

module.exports = { listPayments, listAllPayments, recordPayment, createPayment, voidPayment };
