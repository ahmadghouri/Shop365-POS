import { formatMoney } from './format';
import { parseCost, parseMoney } from './money';

describe('unit costs with 4 decimals', () => {
  it.each([
    ['44.443', 4_444.3],
    ['44.4433', 4_444.33],
    ['44', 4_400],
    ['0.0001', 0.01],
    [' 12.5 ', 1_250],
  ])('parseCost(%p) is %p paisa', (text, paisa) => {
    expect(parseCost(text)).toBe(paisa);
  });

  it.each(['44.44431', '1e3', '-1', '', 'abc', '4.'])('parseCost(%p) is null', (text) => {
    expect(parseCost(text)).toBeNull();
  });

  it('leaves prices and amounts at 2 decimals', () => {
    expect(parseMoney('44.44')).toBe(4_444);
    expect(parseMoney('44.443')).toBeNull();
  });

  it('shows the decimals of a paisa only when a cost has them', () => {
    expect(formatMoney(4_444.3)).toBe('Rs 44.443');
    expect(formatMoney(4_444.33)).toBe('Rs 44.4433');
    expect(formatMoney(4_450)).toBe('Rs 44.50');
    expect(formatMoney(4_400)).toBe('Rs 44');
    expect(formatMoney(-4_444.3)).toBe('-Rs 44.443');
  });
});
