import { useLayoutEffect, useRef, useState } from 'react';
import { Barcode } from '@/components/Barcode';
import { formatDate, formatMoney } from '@/lib/format';
import { isValidEan13 } from '@/lib/scale-barcode';
import {
  DEFAULT_BAR_HEIGHT,
  STICKER_GAP_MM,
  STICKER_PADDING_MM,
  barcodeArea,
  fitBarcode,
} from './sticker-layout';

// A sticker a hair shorter than the page, so rounding never pushes it onto a second page.
const PAGE_ROUNDING_GUARD_MM = 0.3;
const BARCODE_TEXT_ROOM_MM = 0.8;

const mm = (value) => `${value}mm`;

/**
 * One printed sticker: product name, optional price, optional manufacturing and expiry dates
 * (`YYYY-MM-DD`, null to leave out), and the barcode with its number.
 * `size` is the sticker size in mm. The page size and page breaks come from stickerPageCss().
 */
export function BarcodeSticker({
  name,
  unit,
  size,
  showPrice,
  currencyLabel,
  manufacturedOn = null,
  expiresOn = null,
}) {
  const barcodeRef = useRef(null);
  const [fit, setFit] = useState(null);
  const dates = [
    manufacturedOn && `MFG ${formatDate(manufacturedOn)}`,
    expiresOn && `EXP ${formatDate(expiresOn)}`,
  ].filter(Boolean);
  const area = barcodeArea(size, { showPrice, showDates: dates.length > 0 });
  // Bar height the SVG is drawn with right now.
  const barHeight = fit?.barHeight ?? DEFAULT_BAR_HEIGHT;

  // Sizes the SVG from its viewBox once Barcode has drawn it, so bars land on whole printer dots;
  // then the bars are redrawn taller to fill the free height. Measuring the redrawn SVG gives the
  // same fit again, so this settles after one extra pass.
  useLayoutEffect(() => {
    const viewBox = barcodeRef.current?.querySelector('svg')?.getAttribute('viewBox');
    const [, , viewBoxWidth, viewBoxHeight] = (viewBox ?? '').split(/\s+/).map(Number);
    if (!(viewBoxWidth > 0 && viewBoxHeight > 0)) {
      return;
    }

    setFit(
      fitBarcode({
        viewBoxWidth,
        viewBoxHeight,
        barHeight,
        isEan13: isValidEan13(unit.barcode),
        area: { width: area.width, height: area.height - BARCODE_TEXT_ROOM_MM },
      }),
    );
  }, [unit.barcode, area.width, area.height, barHeight]);

  return (
    <div
      className="barcode-sticker flex flex-col items-center justify-center overflow-hidden bg-white text-center text-black"
      style={{
        width: mm(size.width),
        height: mm(size.height - PAGE_ROUNDING_GUARD_MM),
        padding: `${mm(STICKER_PADDING_MM.y)} ${mm(STICKER_PADDING_MM.x)}`,
        gap: mm(STICKER_GAP_MM),
      }}
    >
      <span
        className="line-clamp-2 w-full font-semibold break-words"
        style={{ fontSize: '2.6mm', lineHeight: 1.2 }}
      >
        {name} {unit.label}
      </span>
      {showPrice && (
        <span className="font-bold" style={{ fontSize: '3.4mm', lineHeight: 1.2 }}>
          {formatMoney(unit.price, currencyLabel)}
        </span>
      )}
      {dates.length > 0 && (
        <span
          className="w-full truncate font-medium whitespace-nowrap"
          style={{ fontSize: '2.2mm', lineHeight: 1.2 }}
        >
          {dates.join('  ')}
        </span>
      )}
      <div
        ref={barcodeRef}
        // The number under the bars sits right on the SVG's bottom edge, so let it draw past
        // the edge and keep a little room below it; otherwise rounding can clip the digits.
        className="shrink-0 [&>svg]:block [&>svg]:h-(--barcode-height) [&>svg]:w-(--barcode-width) [&>svg]:overflow-visible"
        style={{
          paddingBottom: mm(BARCODE_TEXT_ROOM_MM),
          paddingLeft: mm(fit?.quietLeft ?? 0),
          paddingRight: mm(fit?.quietRight ?? 0),
          '--barcode-width': fit ? mm(fit.width) : '100%',
          '--barcode-height': fit ? mm(fit.height) : 'auto',
        }}
      >
        <Barcode code={unit.barcode} height={barHeight} />
      </div>
    </div>
  );
}
