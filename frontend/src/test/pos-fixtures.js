import { screen } from '@testing-library/react';
import { authResponse, permissionsWith, testUser } from './mock-api';

const CREATED_AT = '2026-12-01T05:00:00.000Z';

export const manager = Object.freeze({
  ...testUser,
  id: 'manager-1',
  name: 'Mona Manager',
  email: 'manager@example.com',
  role: 'manager',
  // The backend's manager defaults: voiding supplier payments, cost at the till and the online
  // store start off.
  permissions: permissionsWith(true, {
    voidSupplierPayments: false,
    tillCost: false,
    onlineOrders: false,
  }),
});

export const superAdmin = Object.freeze({
  ...testUser,
  id: 'admin-1',
  name: 'Sana Admin',
  email: 'admin@example.com',
  role: 'super_admin',
  permissions: permissionsWith(true),
});

export const settings = Object.freeze({
  shopName: 'Corner Mart',
  address: '',
  phone: '',
  currencyLabel: 'Rs',
  timezone: 'Asia/Karachi',
  receiptFooter: '',
  maxCashierDiscountPercent: 5,
  scaleBarcode: { enabled: false, prefix: '27', codeDigits: 5, valueType: 'weight' },
});

/** A `{ data }` API response. */
export const ok = (data, status = 200) => ({ status, body: { data } });

export const apiError = (status, code, message, details) => ({
  status,
  body: { error: { code, message, details } },
});

export const onePage = (total) => ({ page: 1, limit: 20, total, totalPages: 1 });

/** Routes every signed-in page needs: the session and the shop settings. */
export const signedInAs = (user) => ({
  'POST /api/auth/refresh': authResponse(user),
  'GET /api/settings': ok({ settings }),
});

/** Daal sold by weight at Rs 500/kg, with a 500 g unit. */
export const daal = Object.freeze({
  id: 'product-daal',
  name: 'Daal Mash',
  sku: null,
  category: { id: 'category-daal', name: 'Daal' },
  unitType: 'weight',
  shopOnly: false,
  salePrice: 50000,
  units: [
    {
      id: 'unit-500g',
      label: '500 g',
      quantity: 500,
      barcode: '2000000000015',
      priceOverride: null,
      price: 25000,
    },
  ],
  avgCost: 40000,
  lastCost: 40000,
  isActive: true,
  stock: {
    warehouse: { quantity: 20000, lowStockThreshold: 5000 },
    shop: { quantity: 3000, lowStockThreshold: 5000 },
  },
  createdAt: CREATED_AT,
  updatedAt: CREATED_AT,
});

/** Biscuits sold per packet at Rs 50, with a "Box of 8" barcode. */
export const biscuits = Object.freeze({
  ...daal,
  id: 'product-biscuits',
  name: 'Biscuits',
  category: { id: 'category-snacks', name: 'Snacks' },
  unitType: 'piece',
  salePrice: 5000,
  units: [
    {
      id: 'unit-box',
      label: 'Box of 8',
      quantity: 8,
      barcode: '8964000000017',
      priceOverride: null,
      price: 40000,
    },
  ],
  stock: {
    warehouse: { quantity: 80, lowStockThreshold: 0 },
    shop: { quantity: 16, lowStockThreshold: 0 },
  },
});

/** The till's view of a product (`GET /api/products/catalog`). */
export const toCatalogProduct = (product) => ({
  id: product.id,
  name: product.name,
  sku: product.sku,
  categoryId: product.category.id,
  unitType: product.unitType,
  shopOnly: product.shopOnly,
  salePrice: product.salePrice,
  units: product.units,
  scaleCode: product.scaleCode ?? null,
  processingRecipe: product.processingRecipe ?? [],
  shopQuantity: product.stock.shop.quantity,
  hasExpiredStock: false,
});

/**
 * The till catalog: details without stock, and the stock apart (see use-pos.js). `toProduct`
 * turns a fixture into a till product (default `toCatalogProduct`).
 */
export const catalogRoute = (products = [daal, biscuits], toProduct = toCatalogProduct) => {
  const catalog = products.map(toProduct);
  return {
    'GET /api/products/catalog/details': ok({
      products: catalog.map(
        ({ shopQuantity: _q, heldOnline: _h, hasExpiredStock: _e, ...details }) => details,
      ),
    }),
    'GET /api/products/catalog/stock': ok({
      stock: catalog.map((product) => ({
        productId: product.id,
        shopQuantity: product.shopQuantity,
        heldOnline: product.heldOnline ?? 0,
        hasExpiredStock: product.hasExpiredStock,
      })),
    }),
  };
};

/** Parsed JSON body of the last `method url` request sent through `mockApi`. */
export function lastBody(fetchMock, method, url) {
  const call = fetchMock.mock.calls.findLast(
    ([callUrl, options = {}]) => callUrl === url && (options.method ?? 'GET') === method,
  );
  return call && JSON.parse(call[1].body);
}

/** Waits for the "Sale … complete." note a finished till sale shows instead of a window. */
export const findSaleDone = () => screen.findByText(/^Sale \S+ complete\./);

/** Prints the last sale from its note and returns the receipt in the print area. */
export async function printLastReceipt(user) {
  jest.spyOn(window, 'print').mockImplementation(() => {});
  await user.click(await screen.findByRole('button', { name: 'Print receipt' }));
  return document.querySelector('.print-area');
}
