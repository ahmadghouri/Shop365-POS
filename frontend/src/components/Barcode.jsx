import JsBarcode from 'jsbarcode';

/** EAN-13 when the code is 13 digits with a valid check digit, otherwise CODE128. */
function barcodeFormat(code) {
  if (!/^\d{13}$/.test(code)) {
    return 'CODE128';
  }
  const digits = [...code].map(Number);
  const sum = digits
    .slice(0, 12)
    .reduce((total, digit, index) => total + digit * (index % 2 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === digits[12] ? 'EAN13' : 'CODE128';
}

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
