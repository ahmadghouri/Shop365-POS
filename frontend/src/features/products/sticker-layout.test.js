import {
  DEFAULT_STICKER_SIZE,
  barcodeArea,
  fitBarcode,
  normalizeStickerSize,
  readStickerSize,
  saveStickerSize,
  stickerPageCss,
} from './sticker-layout';

const DOT_MM = 25.4 / 203;
// SVG sizes components/Barcode.jsx produces (module = 1.6 units).
const EAN13_SVG = { viewBoxWidth: 174, viewBoxHeight: 54, isEan13: true };
const LONG_CODE128_SVG = { viewBoxWidth: 268, viewBoxHeight: 54, isEan13: false };

describe('sticker size', () => {
  afterEach(() => localStorage.clear());

  it('defaults to 50 x 30 mm', () => {
    expect(readStickerSize()).toEqual({ width: 50, height: 30 });
    expect(DEFAULT_STICKER_SIZE).toEqual({ width: 50, height: 30 });
  });

  it('remembers a saved size and clamps it to the printer limits', () => {
    saveStickerSize({ width: 40, height: 25 });
    expect(readStickerSize()).toEqual({ width: 40, height: 25 });

    expect(normalizeStickerSize({ width: '500', height: '2' })).toEqual({ width: 108, height: 15 });
    expect(normalizeStickerSize({ width: '', height: 'abc' })).toBeNull();
  });

  it('falls back to the default when storage holds junk', () => {
    localStorage.setItem('barcode-sticker-size', '{not json');
    expect(readStickerSize()).toEqual({ width: 50, height: 30 });
  });
});

describe('fitBarcode', () => {
  it('prints an EAN-13 on a 50 x 30 mm sticker at 3 whole dots per module', () => {
    const area = barcodeArea({ width: 50, height: 30 }, { showPrice: false });
    const fit = fitBarcode({ ...EAN13_SVG, area });
    const moduleMm = (fit.width / EAN13_SVG.viewBoxWidth) * 1.6;

    expect(moduleMm / DOT_MM).toBeCloseTo(3);
    // Bars grow taller into the free height, at most 0.7 x the barcode width.
    expect(fit.barHeight).toBeGreaterThan(40);
    expect(fit.barHeight).toBeLessThanOrEqual(174 * 0.7);
    expect(fit.height).toBeCloseTo((14 + fit.barHeight) * (fit.width / 174));
    // Right quiet zone of 7 modules; the left one is built into the EAN-13 SVG.
    expect(fit.quietLeft).toBe(0);
    expect(fit.quietRight).toBeCloseTo(7 * moduleMm);
    expect(fit.width + fit.quietLeft + fit.quietRight).toBeLessThanOrEqual(area.width);
    expect(fit.height).toBeLessThanOrEqual(area.height);
  });

  it('keeps 10-module quiet zones on both sides of a CODE128', () => {
    const area = barcodeArea({ width: 50, height: 30 }, { showPrice: true });
    const fit = fitBarcode({ ...LONG_CODE128_SVG, area });
    const moduleMm = (fit.width / LONG_CODE128_SVG.viewBoxWidth) * 1.6;

    expect(moduleMm / DOT_MM).toBeCloseTo(2);
    expect(fit.quietLeft).toBeCloseTo(10 * moduleMm);
    expect(fit.quietRight).toBeCloseTo(10 * moduleMm);
    expect(fit.width + fit.quietLeft + fit.quietRight).toBeLessThanOrEqual(area.width);
  });

  it('fills the free height of a 40 x 30 mm sticker with taller bars at 2 dots per module', () => {
    const area = barcodeArea({ width: 40, height: 30 }, { showPrice: false });
    const fit = fitBarcode({ ...EAN13_SVG, area });
    const moduleMm = (fit.width / EAN13_SVG.viewBoxWidth) * 1.6;

    expect(moduleMm / DOT_MM).toBeCloseTo(2);
    expect(fit.height).toBeGreaterThan(54 * (fit.width / 174));
    expect(fit.height).toBeLessThanOrEqual(area.height);
  });

  it('measures the same fit from an SVG already drawn with taller bars', () => {
    const area = barcodeArea({ width: 40, height: 30 }, { showPrice: false });
    const first = fitBarcode({ ...EAN13_SVG, area });
    const again = fitBarcode({
      ...EAN13_SVG,
      viewBoxHeight: 14 + first.barHeight,
      barHeight: first.barHeight,
      area,
    });

    expect(again).toEqual(first);
  });

  it('never draws bars shorter than the default, even on a very short sticker', () => {
    const area = { width: 47, height: 3 };
    const fit = fitBarcode({ ...EAN13_SVG, area });

    expect(fit.barHeight).toBe(40);
    expect(fit.height).toBeLessThanOrEqual(area.height + 1e-9);
  });

  it('falls back to a fitting fractional scale when one dot per module is too wide', () => {
    const area = { width: 20, height: 10 };
    const fit = fitBarcode({ ...LONG_CODE128_SVG, area });

    expect(fit.width + fit.quietLeft + fit.quietRight).toBeCloseTo(area.width);
    expect(fit.height).toBeLessThanOrEqual(area.height);
    expect(fit.height).toBeCloseTo((14 + fit.barHeight) * (fit.width / 268));
  });
});

describe('stickerPageCss', () => {
  it('sets a margin-less page of the sticker size and breaks between stickers only', () => {
    const css = stickerPageCss({ width: 50, height: 30 });

    expect(css).toContain('@page { size: 50mm 30mm; margin: 0; }');
    expect(css).toContain('.barcode-sticker { break-after: page;');
    expect(css).toContain('.barcode-sticker:last-child { break-after: auto;');
  });
});
