const { Schema, model } = require('mongoose');
const { UNIT_TYPES } = require('./Product');
const { LOCATIONS } = require('./Stock');

/** One side of a conversion. `unitCost` is paisa per price unit (kg, L or piece). */
const conversionSideSchema = new Schema(
  {
    product: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    productName: { type: String, required: true },
    unitType: { type: String, enum: UNIT_TYPES, required: true },
    quantity: { type: Number, required: true, min: 1 },
    unitCost: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

/** Stock of one product turned into another at one location (a 50 kg bag into loose atta). */
const stockConversionSchema = new Schema(
  {
    conversionNumber: { type: String, required: true, unique: true },
    location: { type: String, enum: LOCATIONS, required: true },
    from: { type: conversionSideSchema, required: true },
    to: { type: conversionSideSchema, required: true },
    // Value taken out of `from` at its average cost; it becomes the cost of `to`.
    value: { type: Number, required: true, min: 0 },
    expiryDate: { type: Date, default: null },
    note: { type: String, trim: true, maxlength: 500, default: '' },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    clientRequestId: { type: String, required: true, unique: true },
  },
  { timestamps: true },
);

stockConversionSchema.index({ createdAt: -1 });

const toPublicSide = (side, includeCost) => ({
  productId: String(side.product),
  productName: side.productName,
  unitType: side.unitType,
  quantity: side.quantity,
  ...(includeCost ? { unitCost: side.unitCost } : {}),
});

/** Expects `createdBy` populated with `name`. Costs and value only with `includeCost`. */
function toPublicConversion(conversion, { includeCost = false } = {}) {
  return {
    id: String(conversion._id),
    conversionNumber: conversion.conversionNumber,
    location: conversion.location,
    from: toPublicSide(conversion.from, includeCost),
    to: toPublicSide(conversion.to, includeCost),
    ...(includeCost ? { value: conversion.value } : {}),
    expiryDate: conversion.expiryDate,
    note: conversion.note,
    createdBy: { id: String(conversion.createdBy._id), name: conversion.createdBy.name },
    createdAt: conversion.createdAt,
  };
}

const StockConversion = model('StockConversion', stockConversionSchema);

module.exports = { StockConversion, toPublicConversion };
