/**
 * Layout math for barcode stickers on a thermal label printer
 * (tuned for a 203 DPI printer such as the TSC TTP-244 Pro).
 *
 * The barcode SVG itself comes unchanged from components/Barcode.jsx. This module only decides
 * how big that SVG is printed, so each bar lands on whole printer dots and the quiet zones stay
 * clear.
 */

/** Sticker size used until the user saves another one, in millimetres. */
export const DEFAULT_STICKER_SIZE = Object.freeze({ width: 50, height: 30 });

/** Accepted sticker sizes. The TTP-244 Pro prints at most 108 mm wide. */
export const STICKER_LIMITS = Object.freeze({
  width: { min: 25, max: 108 },
  height: { min: 15, max: 150 },
});

/** Inner sticker margin, so nothing is cut when the label stock drifts slightly. */
export const STICKER_PADDING_MM = Object.freeze({ x: 1.5, y: 1 });

/**
 * Blank space between the text lines and the bars. Thermal print spreads slightly, so text
 * placed right against the bars runs into them.
 */
export const STICKER_GAP_MM = 1;

/** Space kept for the product name (up to two lines), the optional price and dates line. */
const NAME_BLOCK_MM = 6.5;
const PRICE_BLOCK_MM = 4.5;
const DATES_BLOCK_MM = 3;

const DOT_MM = 25.4 / 203;
// components/Barcode.jsx draws one barcode module 1.6 SVG units wide.
const SVG_UNITS_PER_MODULE = 1.6;
// Never print a module wider than this many dots; larger bars waste space without helping scans.
const MAX_DOTS_PER_MODULE = 4;

// Quiet zones in modules. JsBarcode's EAN-13 already starts with 12 blank modules (room for
// the first digit), which covers the 11 the standard asks for on the left.
const QUIET_ZONE_MODULES = Object.freeze({
  ean13: { left: 0, right: 7 },
  code128: { left: 10, right: 10 },
});

const STORAGE_KEY = 'barcode-sticker-size';

const clamp = (value, { min, max }) => Math.min(Math.max(value, min), max);

/** Returns a whole-millimetre size inside STICKER_LIMITS, or null when a value is not a number. */
export function normalizeStickerSize({ width, height }) {
  const parsedWidth = Math.round(Number(width));
  const parsedHeight = Math.round(Number(height));
  if (!Number.isFinite(parsedWidth) || !Number.isFinite(parsedHeight)) {
    return null;
  }

  return {
    width: clamp(parsedWidth, STICKER_LIMITS.width),
    height: clamp(parsedHeight, STICKER_LIMITS.height),
  };
}

/** The sticker size saved in this browser (each till has its own printer), or the default. */
export function readStickerSize() {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY));
    return (stored && normalizeStickerSize(stored)) ?? { ...DEFAULT_STICKER_SIZE };
  } catch {
    return { ...DEFAULT_STICKER_SIZE };
  }
}

export function saveStickerSize(size) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(size));
  } catch {
    // Storage can be unavailable (private mode). The size still applies to this print.
  }
}

/** Width and height (mm) left for the barcode and its quiet zones on one sticker. */
export function barcodeArea({ width, height }, { showPrice, showDates = false }) {
  return {
    width: width - 2 * STICKER_PADDING_MM.x,
    height:
      height -
      2 * STICKER_PADDING_MM.y -
      NAME_BLOCK_MM -
      (showPrice ? PRICE_BLOCK_MM + STICKER_GAP_MM : 0) -
      (showDates ? DATES_BLOCK_MM + STICKER_GAP_MM : 0) -
      STICKER_GAP_MM,
  };
}

/** Bar height (SVG units) components/Barcode.jsx uses by default; bars are never drawn shorter. */
export const DEFAULT_BAR_HEIGHT = 40;
// Cap the bars near the standard EAN-13 proportion (bar height about 0.7 x symbol width).
const MAX_BAR_HEIGHT_RATIO = 0.7;

/**
 * Print size of a barcode SVG inside `area` (mm). `viewBoxWidth` / `viewBoxHeight` are the SVG
 * size as drawn with `barHeight` units of bar height.
 *
 * Bar width: prefers a whole number of printer dots per module, so every bar has the exact same
 * width on paper. Only when even one dot per module does not fit does it fall back to a
 * fractional scale that fills the width.
 * Bar height: grows into the free height of the sticker (up to 0.7 x the barcode width), which
 * makes the barcode bigger and easier to scan without touching the bar widths.
 *
 * Returns `barHeight` (SVG units, for <Barcode height>) and, in millimetres, the SVG `width` and
 * `height` at that bar height plus the `quietLeft` / `quietRight` margins.
 */
export function fitBarcode({
  viewBoxWidth,
  viewBoxHeight,
  barHeight = DEFAULT_BAR_HEIGHT,
  isEan13,
  area,
}) {
  const quiet = isEan13 ? QUIET_ZONE_MODULES.ean13 : QUIET_ZONE_MODULES.code128;
  const quietLeftUnits = quiet.left * SVG_UNITS_PER_MODULE;
  const quietRightUnits = quiet.right * SVG_UNITS_PER_MODULE;
  const totalWidthUnits = viewBoxWidth + quietLeftUnits + quietRightUnits;
  // The number under the bars (and EAN guard bars) take this much height on top of the bars.
  const textUnits = viewBoxHeight - barHeight;
  const minHeightUnits = textUnits + DEFAULT_BAR_HEIGHT;

  const mmPerUnitPerDot = DOT_MM / SVG_UNITS_PER_MODULE;
  const dotsPerModule = Math.min(
    MAX_DOTS_PER_MODULE,
    Math.floor(area.width / (totalWidthUnits * mmPerUnitPerDot)),
    Math.floor(area.height / (minHeightUnits * mmPerUnitPerDot)),
  );

  const mmPerUnit =
    dotsPerModule >= 1
      ? dotsPerModule * mmPerUnitPerDot
      : Math.min(area.width / totalWidthUnits, area.height / minHeightUnits);

  const fittedBarHeight = Math.max(
    DEFAULT_BAR_HEIGHT,
    Math.floor(
      Math.min(area.height / mmPerUnit - textUnits, viewBoxWidth * MAX_BAR_HEIGHT_RATIO),
    ),
  );

  return {
    barHeight: fittedBarHeight,
    width: viewBoxWidth * mmPerUnit,
    height: (textUnits + fittedBarHeight) * mmPerUnit,
    quietLeft: quietLeftUnits * mmPerUnit,
    quietRight: quietRightUnits * mmPerUnit,
  };
}

/**
 * Print-only CSS: one sticker per page with no page margin (which also drops the browser's
 * header and footer), and a page break after every sticker except the last, so no blank page
 * is fed at the end.
 */
export function stickerPageCss({ width, height }) {
  return `
@media print {
  @page { size: ${width}mm ${height}mm; margin: 0; }
  html, body { margin: 0 !important; padding: 0 !important; }
  .barcode-sticker { break-after: page; page-break-after: always; }
  .barcode-sticker:last-child { break-after: auto; page-break-after: auto; }
}`;
}
