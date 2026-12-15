import { formatMonth, formatStockInUnits } from './format';

const biscuits = {
  unitType: 'piece',
  units: [
    { label: 'Packet', quantity: 1 },
    { label: 'Box of 8', quantity: 8 },
    { label: 'Half box', quantity: 4 },
  ],
};
const atta = {
  unitType: 'weight',
  units: [
    { label: '1 kg', quantity: 1000 },
    { label: '50 kg bag', quantity: 50_000 },
  ],
};

describe('formatStockInUnits', () => {
  it.each([
    [83, biscuits, '10 × Box of 8 + 3 pcs (83 pcs)'],
    [16, biscuits, '2 × Box of 8 (16 pcs)'],
    [8, biscuits, '1 × Box of 8 (8 pcs)'],
    [212_000, atta, '4 × 50 kg bag + 12 kg (212 kg)'],
    [50_500, atta, '1 × 50 kg bag + 500 g (50.5 kg)'],
  ])('shows %s in whole units', (quantity, product, expected) => {
    expect(formatStockInUnits(quantity, product)).toBe(expected);
  });

  it.each([
    [7, biscuits, '7 pcs'],
    [0, biscuits, '0 pcs'],
    [-16, biscuits, '-16 pcs'],
    [40_000, atta, '40 kg'],
    [5, { unitType: 'piece', units: [] }, '5 pcs'],
    [5, { unitType: 'piece' }, '5 pcs'],
    [5, { unitType: 'piece', units: [{ label: 'Packet', quantity: 1 }] }, '5 pcs'],
  ])('falls back to the plain quantity for %s below one unit or without units', (quantity, product, expected) => {
    expect(formatStockInUnits(quantity, product)).toBe(expected);
  });
});

describe('formatMonth', () => {
  it('shows the month with or without the year, whatever the time zone', () => {
    expect(formatMonth('2026-03')).toBe('Mar 2026');
    expect(formatMonth('2026-12', { withYear: false })).toBe('Dec');
  });
});
