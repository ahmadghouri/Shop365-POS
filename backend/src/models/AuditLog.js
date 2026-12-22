const { Schema, model } = require('mongoose');

// Add a new action here (one string) before logging it with recordAudit.
const AUDIT_ACTIONS = Object.freeze([
  'product.create',
  'product.update',
  'product.delete',
  'category.create',
  'category.update',
  'stock.adjust',
  'stock.transfer',
  'stock.count',
  'stock.convert',
  'supplier_return.create',
  'purchase_order.receive',
  'supplier_payment.create',
  'supplier_payment.void',
  'sale.void',
  'sale.return',
  'sale.offline_price',
  'customer.create',
  'customer.update',
  'customer_payment.create',
  'customer_payment.void',
  'cash_count.approve',
  'cash_count.reject',
  'user.create',
  'user.update',
  'user.role',
  'user.password',
  'user.permissions',
  'settings.update',
  'money_account.create',
  'money_account.update',
  'money_in.create',
  'money_transfer.create',
  'account_entry.void',
  'expense.create',
  'expense.void',
  'processing.create',
  'processing.receive',
  'processing.cancel',
  'write_off.create',
  'write_off.approve',
  'write_off.reject',
  'write_off.cancel',
  'write_off.reverse',
  'online_store.connect',
  'online_store.disconnect',
  'online_store.link',
  'online_store.unlink',
  'online_store.catalog',
  'online_order.accept',
  'online_order.packing',
  'online_order.reject',
  'online_order.rider',
  'online_order.platform',
  'online_order.sale',
  'online_store.money_accounts',
]);

const changeSchema = new Schema(
  {
    field: { type: String, required: true },
    from: { type: Schema.Types.Mixed, default: null },
    to: { type: Schema.Types.Mixed, default: null },
    // Set on stock quantity changes so the base units (g, ml, pcs) can be shown as kg, L or pcs.
    unitType: { type: String },
  },
  { _id: false },
);

/** Append-only record of who changed what. Written by lib/audit.js only. */
const auditLogSchema = new Schema(
  {
    actor: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    actorName: { type: String, default: '' },
    action: { type: String, enum: AUDIT_ACTIONS, required: true },
    entityType: { type: String, required: true },
    entityId: { type: Schema.Types.ObjectId, default: null },
    entityLabel: { type: String, default: '' },
    changes: { type: [changeSchema], default: [] },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

auditLogSchema.index({ createdAt: -1, _id: -1 });
auditLogSchema.index({ actor: 1, createdAt: -1 });
auditLogSchema.index({ entityType: 1, createdAt: -1 });

function toPublicAuditLog(entry) {
  return {
    id: String(entry._id),
    actor: { id: String(entry.actor), name: entry.actorName },
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId ? String(entry.entityId) : null,
    entityLabel: entry.entityLabel,
    changes: entry.changes.map(({ field, from, to, unitType }) =>
      unitType ? { field, from, to, unitType } : { field, from, to },
    ),
    createdAt: entry.createdAt,
  };
}

const AuditLog = model('AuditLog', auditLogSchema);

module.exports = { AuditLog, AUDIT_ACTIONS, toPublicAuditLog };
