const { Schema, model } = require('mongoose');

const NUMBER_PADDING = 6;
// Internal-use EAN-13 range: "2" + an 11-digit sequence + the check digit.
const BARCODE_PREFIX = '2';
const BARCODE_SEQUENCE_DIGITS = 11;

/** Named monotonically increasing sequences (sale, purchase_order, transfer, ...). */
const counterSchema = new Schema(
  {
    _id: { type: String },
    seq: { type: Number, default: 0 },
  },
  { versionKey: false },
);

const Counter = model('Counter', counterSchema);

/** Atomically increments the named sequence and returns the new value (the first is 1). */
async function nextSequence(name, { session } = {}) {
  const counter = await Counter.findOneAndUpdate(
    { _id: name },
    { $inc: { seq: 1 } },
    { returnDocument: 'after', upsert: true, session },
  ).lean();
  return counter.seq;
}

/** Gives the next document number, such as `INV-000123`. */
async function nextNumber(name, prefix, { session } = {}) {
  const seq = await nextSequence(name, { session });
  return `${prefix}-${String(seq).padStart(NUMBER_PADDING, '0')}`;
}

/** EAN-13 check digit of a 12-digit string: weights 1 and 3 alternate from the left. */
function ean13CheckDigit(digits) {
  const sum = [...digits].reduce(
    (total, digit, index) => total + Number(digit) * (index % 2 === 0 ? 1 : 3),
    0,
  );
  return String((10 - (sum % 10)) % 10);
}

/** Gives the next unique in-store EAN-13 barcode. */
async function nextBarcode({ session } = {}) {
  const seq = await nextSequence('barcode', { session });
  if (seq >= 10 ** BARCODE_SEQUENCE_DIGITS) {
    throw new Error('The in-store barcode range is exhausted');
  }
  const digits = BARCODE_PREFIX + String(seq).padStart(BARCODE_SEQUENCE_DIGITS, '0');
  return digits + ean13CheckDigit(digits);
}

module.exports = { Counter, nextSequence, nextNumber, nextBarcode, ean13CheckDigit };
