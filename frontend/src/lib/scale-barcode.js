const EAN13_PATTERN = /^\d{13}$/;
const PREFIX_LENGTH = 2;

/** True for 13 digits whose last one is the EAN-13 check digit (weights 1 and 3 from the left). */
export function isValidEan13(code) {
  if (!EAN13_PATTERN.test(code)) {
    return false;
  }
  const digits = [...code].map(Number);
  const sum = digits
    .slice(0, 12)
    .reduce((total, digit, index) => total + digit * (index % 2 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === digits[12];
}

/**
 * Reads a label-scale barcode: prefix (2) + product scale code (`codeDigits`) + grams + check digit.
 * Returns `{ scaleCode, quantity }`, or null when scale barcodes are off or `code` is not one.
 */
export function parseScaleBarcode(code, settings) {
  if (!settings?.enabled || !code.startsWith(settings.prefix) || !isValidEan13(code)) {
    return null;
  }
  const codeEnd = PREFIX_LENGTH + settings.codeDigits;
  const quantity = Number(code.slice(codeEnd, 12));
  return quantity > 0 ? { scaleCode: Number(code.slice(PREFIX_LENGTH, codeEnd)), quantity } : null;
}

/** The scale code as the label prints it, such as 1234 -> "01234". */
export const formatScaleCode = (scaleCode, settings) =>
  String(scaleCode).padStart(settings.codeDigits, '0');
