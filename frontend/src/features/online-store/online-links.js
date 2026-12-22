/**
 * The sale sizes of a product that can be linked to Shop365: one piece of a piece product,
 * then each unit. Weight and volume products sell online by unit only.
 */
export function onlineSizesOf(product) {
  const units = product.units.map((unit) => ({
    key: unit.id,
    unitId: unit.id,
    label: unit.label,
    barcode: unit.barcode ?? null,
  }));
  if (product.unitType !== 'piece') {
    return units;
  }
  return [{ key: 'piece', unitId: null, label: '1 piece', barcode: null }, ...units];
}

/** Every Shop365 item that can hold stock: products without sizes, and each size. */
export function shop365Options(products) {
  return products.flatMap((product) => {
    if (product.sizes.length === 0) {
      return [
        {
          key: `${product.id}:`,
          productId: product.id,
          sizeId: null,
          title: product.title,
          sizeName: null,
          label: product.title,
          sku: product.sku,
          barcode: product.barcode,
          linked: Boolean(product.posRef),
        },
      ];
    }
    return product.sizes.map((size) => ({
      key: `${product.id}:${size.id}`,
      productId: product.id,
      sizeId: size.id,
      title: product.title,
      sizeName: size.name,
      label: `${product.title}, ${size.name}`,
      sku: size.sku,
      barcode: size.barcode,
      linked: Boolean(size.posRef),
    }));
  });
}

const normalize = (text) => (text ?? '').toLowerCase().replace(/\s+/g, '');

/**
 * The Shop365 item that most likely is this size: same barcode, then same SKU, then the
 * same product name with the same size name (or no size for one piece). Linked items are
 * skipped.
 */
export function suggestShop365Item(product, size, options) {
  const free = options.filter((option) => !option.linked);
  const byBarcode = size.barcode && free.find((option) => option.barcode === size.barcode);
  if (byBarcode) return byBarcode;

  // The POS SKU names the whole product, so it only identifies an item without sizes.
  const bySku =
    !size.unitId &&
    product.sku &&
    free.find((option) => option.sizeId === null && normalize(option.sku) === normalize(product.sku));
  if (bySku) return bySku;

  return (
    free.find(
      (option) =>
        normalize(option.title) === normalize(product.name) &&
        (size.unitId
          ? normalize(option.sizeName) === normalize(size.label)
          : option.sizeId === null),
    ) ?? null
  );
}
