import JsBarcode from 'jsbarcode';
import { isValidEan13 } from '@/lib/scale-barcode';

/** EAN-13 when the code is 13 digits with a valid check digit, otherwise CODE128. */
const barcodeFormat = (code) => (isValidEan13(code) ? 'EAN13' : 'CODE128');

/** Scannable SVG barcode of `code`. `showText` draws the code under the bars. */
export function Barcode({ code, height = 40, showText = true, className }) {
  return (
    <svg
      role="img"
      aria-label={`Barcode ${code}`}
      className={className}
      ref={(svg) => {
        if (svg) {
          JsBarcode(svg, code, {
            format: barcodeFormat(code),
            height,
            width: 1.6,
            fontSize: 12,
            margin: 0,
            displayValue: showText,
          });
        }
      }}
    />
  );
}
