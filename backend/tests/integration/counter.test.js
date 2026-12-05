const { Counter, nextSequence, nextNumber, nextBarcode } = require('../../src/models/Counter');
const { runInTransaction } = require('../../src/lib/transaction');
const { useTestDatabase } = require('../helpers/db');

useTestDatabase();

/** Independent EAN-13 check: the weighted sum of all 13 digits is a multiple of 10. */
function isValidEan13(code) {
  const sum = [...code].reduce(
    (total, digit, index) => total + Number(digit) * (index % 2 === 0 ? 1 : 3),
    0,
  );
  return /^\d{13}$/.test(code) && sum % 10 === 0;
}

describe('Counter', () => {
  it('starts each sequence at 1 and keeps sequences separate', async () => {
    expect(await nextSequence('sale')).toBe(1);
    expect(await nextSequence('sale')).toBe(2);
    expect(await nextSequence('transfer')).toBe(1);
  });

  it('formats numbers with 6-digit padding that grows past 6 digits', async () => {
    expect(await nextNumber('sale', 'INV')).toBe('INV-000001');

    await Counter.updateOne({ _id: 'sale' }, { seq: 999_999 });
    expect(await nextNumber('sale', 'INV')).toBe('INV-1000000');
  });

  it('gives unique numbers to 20 concurrent calls', async () => {
    const numbers = await Promise.all(
      Array.from({ length: 20 }, () => nextNumber('purchase_order', 'PO')),
    );

    expect(new Set(numbers).size).toBe(20);
    expect([...numbers].sort()).toEqual(
      Array.from({ length: 20 }, (_, index) => `PO-${String(index + 1).padStart(6, '0')}`),
    );
  });

  it('gives unique numbers to concurrent transactions', async () => {
    const numbers = await Promise.all(
      Array.from({ length: 5 }, () =>
        runInTransaction((session) => nextNumber('transfer', 'TRF', { session })),
      ),
    );

    expect(new Set(numbers).size).toBe(5);
  });

  it('releases the number when the transaction rolls back', async () => {
    await expect(
      runInTransaction(async (session) => {
        await nextNumber('sale', 'INV', { session });
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');

    expect(await nextNumber('sale', 'INV')).toBe('INV-000001');
  });

  it('generates in-store EAN-13 barcodes with a valid check digit', async () => {
    expect(await nextBarcode()).toBe('2000000000015');

    const barcodes = await Promise.all(Array.from({ length: 20 }, () => nextBarcode()));
    expect(new Set(barcodes).size).toBe(20);
    for (const barcode of barcodes) {
      expect(barcode).toMatch(/^2\d{12}$/);
      expect(isValidEan13(barcode)).toBe(true);
    }
  });

  it('computes the check digit for a long sequence', async () => {
    await Counter.create({ _id: 'barcode', seq: 12_345_678_900 });

    const barcode = await nextBarcode();
    expect(barcode).toBe('2123456789010');
    expect(isValidEan13(barcode)).toBe(true);
  });

  it('refuses to leave the 11-digit barcode range', async () => {
    await Counter.create({ _id: 'barcode', seq: 99_999_999_999 });

    await expect(nextBarcode()).rejects.toThrow(/exhausted/);
  });
});
