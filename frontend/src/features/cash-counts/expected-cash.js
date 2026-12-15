/** `[label, paisa]` parts that add up to a count's expected cash; refunds are negative. */
export const expectedParts = (expected) => [
  ['Opening float', expected.openingFloat],
  ['Cash sales', expected.cashSales],
  ['Cash refunds', -expected.cashRefunds],
  ['Khata received', expected.khataPayments],
];
