const RECEIPT_CODE = /^(?:INV-?)?(\d{1,9})$/i;
/** The number of a temporary slip printed offline, e.g. "OFF-K7Q2-000001". */
const OFFLINE_CODE = /^OFF-[A-Z0-9]{4}-\d{6}$/i;

/**
 * A scanned or typed receipt number as the number to look up: "INV-000012", "inv-12" or "12"
 * become "INV-000012"; a temporary slip ("off-k7q2-000001") becomes "OFF-K7Q2-000001".
 */
export function toInvoiceNo(text) {
  const code = text.trim();
  if (OFFLINE_CODE.test(code)) {
    return code.toUpperCase();
  }
  const match = RECEIPT_CODE.exec(code);
  return match ? `INV-${match[1].padStart(6, '0')}` : null;
}

/** A code with the INV or OFF prefix is a receipt; product barcodes may not start with INV- or OFF-. */
export function isReceiptCode(code) {
  return /^(?:INV|OFF)/i.test(code.trim()) && toInvoiceNo(code) !== null;
}
