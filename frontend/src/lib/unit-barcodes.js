/** Every barcode that scans as `unit`: its main one first, then the extra ones. */
export const unitBarcodes = (unit) =>
  [unit.barcode, ...(unit.extraBarcodes ?? [])].filter(Boolean);
