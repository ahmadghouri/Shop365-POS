const { Schema, model } = require('mongoose');
const { UNIT_TYPES } = require('./Product');
const { LOCATIONS } = require('./Stock');

const PROCESSING_STATUSES = Object.freeze(['in_process', 'received', 'cancelled']);
/** One product made into another (chana daal into besan), or several mixed into one (masala). */
const PROCESSING_KINDS = Object.freeze(['single', 'mix']);

/** A product sent to the mill. `unitCost` is its avgCost when sent, paisa per price unit. */
const inputSchema = new Schema(
  {
    product: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    productName: { type: String, required: true },
    unitType: { type: String, enum: UNIT_TYPES, required: true },
    quantity: { type: Number, required: true, min: 1 },
    unitCost: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

const outputSchema = new Schema(
  {
    product: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    productName: { type: String, required: true },
    unitType: { type: String, enum: UNIT_TYPES, required: true },
  },
  { _id: false },
);

const salePriceChangeSchema = new Schema(
  {
    from: { type: Number, required: true, min: 0 },
    to: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

/**
 * Stock sent out to be ground or mixed (chana daal into besan) and the product received back.
 * Sending takes the inputs out of stock; receiving fills the receive fields, cancelling puts the
 * inputs back.
 */
const processingOrderSchema = new Schema(
  {
    processingNumber: { type: String, required: true, unique: true },
    status: { type: String, enum: PROCESSING_STATUSES, default: 'in_process' },
    // Null on orders sent before it was asked: read from their number of inputs.
    kind: { type: String, enum: PROCESSING_KINDS, default: null },
    fromLocation: { type: String, enum: LOCATIONS, required: true },
    inputs: { type: [inputSchema], required: true },
    // Paisa: the inputs at their unitCost.
    inputValue: { type: Number, required: true, min: 0 },
    output: { type: outputSchema, required: true },
    // Base units of the output it should make; null on orders sent before it was asked for.
    plannedQuantity: { type: Number, min: 1, default: null },
    // The mill or person doing the work.
    processor: { type: String, trim: true, maxlength: 120, default: '' },
    note: { type: String, trim: true, maxlength: 500, default: '' },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    clientRequestId: { type: String, required: true, unique: true },

    receivedQuantity: { type: Number, default: null },
    toLocation: { type: String, enum: LOCATIONS, default: null },
    // Inputs minus the received quantity when all share the output's unit type, else null.
    kaat: { type: Number, default: null },
    // Paisa paid to the mill.
    processingCost: { type: Number, min: 0, default: 0 },
    // The output's cost per price unit: inputValue plus processingCost over the received quantity.
    unitCost: { type: Number, min: 0, default: null },
    // Set when the charge was paid from an account, with the ledger entry that took it out.
    account: { type: Schema.Types.ObjectId, ref: 'MoneyAccount', default: null },
    accountEntry: { type: Schema.Types.ObjectId, ref: 'AccountEntry', default: null },
    expiryDate: { type: Date, default: null },
    // The output's sale price changed on receiving, in paisa per price unit.
    salePrice: { type: salePriceChangeSchema, default: null },
    receiveNote: { type: String, trim: true, maxlength: 500, default: '' },
    receivedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    receivedAt: { type: Date, default: null },
    receiveRequestId: { type: String, default: null },

    cancelReason: { type: String, trim: true, maxlength: 500, default: '' },
    cancelledBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    cancelledAt: { type: Date, default: null },
  },
  { timestamps: true },
);

processingOrderSchema.index({ createdAt: -1 });
processingOrderSchema.index({ status: 1, createdAt: -1 });
processingOrderSchema.index({ 'inputs.product': 1, createdAt: -1 });
processingOrderSchema.index({ 'output.product': 1, createdAt: -1 });

const toUserRef = (user) => (user ? { id: String(user._id), name: user.name } : null);

const toPublicProduct = (side) => ({
  productId: String(side.product),
  productName: side.productName,
  unitType: side.unitType,
});

function toPublicReceived(order, includeCost) {
  const { account, salePrice } = order;
  return {
    quantity: order.receivedQuantity,
    toLocation: order.toLocation,
    kaat: order.kaat,
    expiryDate: order.expiryDate,
    ...(includeCost ? { processingCost: order.processingCost, unitCost: order.unitCost } : {}),
    account: account ? { id: String(account._id), name: account.name } : null,
    salePrice: salePrice ? { from: salePrice.from, to: salePrice.to } : null,
    note: order.receiveNote,
    receivedBy: toUserRef(order.receivedBy),
    receivedAt: order.receivedAt,
  };
}

/**
 * Expects `createdBy`, `receivedBy` and `cancelledBy` populated with `name` and `account` with
 * `name`. Costs and values only with `includeCost`.
 */
function toPublicProcessingOrder(order, { includeCost = false } = {}) {
  return {
    id: String(order._id),
    processingNumber: order.processingNumber,
    status: order.status,
    kind: order.kind ?? (order.inputs.length > 1 ? 'mix' : 'single'),
    fromLocation: order.fromLocation,
    inputs: order.inputs.map((input) => ({
      ...toPublicProduct(input),
      quantity: input.quantity,
      ...(includeCost ? { unitCost: input.unitCost } : {}),
    })),
    ...(includeCost ? { inputValue: order.inputValue } : {}),
    output: toPublicProduct(order.output),
    plannedQuantity: order.plannedQuantity ?? null,
    processor: order.processor,
    note: order.note,
    createdBy: toUserRef(order.createdBy),
    createdAt: order.createdAt,
    received: order.status === 'received' ? toPublicReceived(order, includeCost) : null,
    cancelled:
      order.status === 'cancelled'
        ? {
            reason: order.cancelReason,
            cancelledBy: toUserRef(order.cancelledBy),
            cancelledAt: order.cancelledAt,
          }
        : null,
  };
}

const ProcessingOrder = model('ProcessingOrder', processingOrderSchema);

module.exports = {
  ProcessingOrder,
  PROCESSING_STATUSES,
  PROCESSING_KINDS,
  toPublicProcessingOrder,
};
