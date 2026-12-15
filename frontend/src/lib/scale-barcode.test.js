import { formatScaleCode, isValidEan13, parseScaleBarcode } from './scale-barcode';

const settings = Object.freeze({ enabled: true, prefix: '27', codeDigits: 5, valueType: 'weight' });

// 27 + scale code 01234 + 1235 g + check digit 4.
const LABEL = '2701234012354';

describe('parseScaleBarcode', () => {
  it('reads the scale code and the weight in grams', () => {
    expect(parseScaleBarcode(LABEL, settings)).toEqual({ scaleCode: 1234, quantity: 1235 });
  });

  it('splits the digits by the configured code length', () => {
    expect(parseScaleBarcode(LABEL, { ...settings, codeDigits: 4 })).toEqual({
      scaleCode: 123,
      quantity: 401235,
    });
  });

  it.each([
    ['a bad check digit', '2701234012355'],
    ['another prefix', '2801234012351'],
    ['a short code', '270123401235'],
    ['letters', '27012340123A4'],
    ['a zero weight', '2701234000009'],
  ])('rejects %s', (_label, code) => {
    expect(parseScaleBarcode(code, settings)).toBeNull();
  });

  it('reads nothing while scale barcodes are off or not loaded', () => {
    expect(parseScaleBarcode(LABEL, { ...settings, enabled: false })).toBeNull();
    expect(parseScaleBarcode(LABEL, undefined)).toBeNull();
  });
});

describe('isValidEan13', () => {
  it('checks the length and the check digit', () => {
    expect(isValidEan13('2000000000015')).toBe(true);
    expect(isValidEan13('2000000000016')).toBe(false);
    expect(isValidEan13('200000000001')).toBe(false);
  });
});

describe('formatScaleCode', () => {
  it('pads the code to the configured length', () => {
    expect(formatScaleCode(1234, settings)).toBe('01234');
  });
});
