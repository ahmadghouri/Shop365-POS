import { screen, within } from '@testing-library/react';
import { mockApi, testUser } from '@/test/mock-api';
import { daal, manager, ok, onePage, signedInAs } from '@/test/pos-fixtures';
import { renderApp } from '@/test/render';

const RANGE = 'dateFrom=2026-12-01&dateTo=2026-12-05';
const BASE = '/api/reports/products/product-daal';
const managerRef = { id: manager.id, name: manager.name };

const report = {
  product: {
    productId: daal.id,
    name: daal.name,
    category: daal.category,
    unitType: 'weight',
    units: [],
    shopOnly: false,
    isActive: true,
    quantity: { warehouse: 20_000, shop: -500, total: 19_500 },
    lowStockThreshold: { warehouse: 0, shop: 0 },
    avgCost: 40_000,
    lastCost: 41_000,
    salePrice: 50_000,
    stockValue: 800_000,
    retailValue: 1_000_000,
    expectedProfit: 200_000,
    margin: 20,
    noCost: false,
  },
  period: {
    quantity: 1_500,
    revenue: 70_000,
    cost: 60_000,
    grossProfit: 10_000,
    margin: 14.3,
    costPending: 0,
    refunds: 25_000,
    returnedQuantity: 500,
    purchased: { quantity: 5_000, amount: 200_500 },
  },
  months: [
    {
      month: '2026-11',
      quantity: 0,
      revenue: 0,
      cost: 0,
      grossProfit: 0,
      margin: null,
      purchasedQuantity: 10_000,
    },
    {
      month: '2026-12',
      quantity: 1_500,
      revenue: 70_000,
      cost: 60_000,
      grossProfit: 10_000,
      margin: 14.3,
      purchasedQuantity: 5_000,
    },
  ],
};

const routes = {
  ...signedInAs(manager),
  [`GET ${BASE}?${RANGE}`]: ok(report),
  'GET /api/inventory/movements?page=1&productId=product-daal': ok({
    movements: [
      {
        id: 'movement-1',
        product: { id: daal.id, name: daal.name, unitType: 'weight' },
        location: 'shop',
        type: 'sale',
        quantity: -1_500,
        balanceAfter: -500,
        reason: null,
        note: '',
        ref: { kind: 'sale', id: 'sale-1' },
        createdBy: managerRef,
        createdAt: '2026-12-02T06:00:00.000Z',
      },
      {
        id: 'movement-2',
        product: { id: daal.id, name: daal.name, unitType: 'weight' },
        location: 'warehouse',
        type: 'adjustment',
        quantity: -250,
        balanceAfter: 20_000,
        reason: 'wastage',
        note: '',
        ref: null,
        createdBy: managerRef,
        createdAt: '2026-12-01T06:00:00.000Z',
      },
    ],
    pagination: onePage(2),
  }),
  'GET /api/purchase-orders/purchase-history?productId=product-daal&page=1': ok({
    purchases: [
      {
        purchaseOrderId: 'po-1',
        poNumber: 'PO-000007',
        supplier: { id: 'supplier-1', name: 'Karachi Traders' },
        receivedAt: '2026-12-01T05:00:00.000Z',
        unitType: 'weight',
        quantity: 5_000,
        kaatQuantity: 100,
        unitCost: 40_000,
        total: 200_000,
        taxAmount: 500,
      },
    ],
    pagination: onePage(1),
  }),
  [`GET ${BASE}/sales?page=1`]: ok({
    sales: [
      {
        saleId: 'sale-1',
        invoiceNo: 'INV-000042',
        status: 'voided',
        createdAt: '2026-12-02T06:00:00.000Z',
        lineId: 'line-1',
        unitType: 'weight',
        unitId: null,
        unitLabel: null,
        count: null,
        quantity: 1_500,
        unitPrice: 50_000,
        lineTotal: 75_000,
        returnedQuantity: 500,
      },
    ],
    pagination: onePage(1),
  }),
  [`GET ${BASE}/price-changes?page=1`]: ok({
    changes: [
      {
        id: 'entry-2-0',
        createdAt: '2026-12-03T06:00:00.000Z',
        actor: managerRef,
        field: 'unitPrice',
        unit: '500 g',
        from: null,
        to: 24_000,
      },
      {
        id: 'entry-1-0',
        createdAt: '2026-12-02T06:00:00.000Z',
        actor: managerRef,
        field: 'salePrice',
        unit: null,
        from: 48_000,
        to: 50_000,
      },
    ],
    pagination: onePage(2),
  }),
};

const card = (label) => within(screen.getByRole('group', { name: label }));
const rowOf = (table, text) => within(within(table).getByText(text).closest('tr'));
const findRow = async (table, text) => within((await within(table).findByText(text)).closest('tr'));

describe('ProductReportPage', () => {
  it('shows no expected profit for a product without a cost yet', async () => {
    mockApi({
      ...routes,
      [`GET ${BASE}?${RANGE}`]: ok({
        ...report,
        product: {
          ...report.product,
          avgCost: 0,
          stockValue: 0,
          expectedProfit: null,
          margin: null,
          noCost: true,
        },
      }),
    });
    renderApp(`/inventory/stock/product-daal?${RANGE}`);

    await screen.findByRole('heading', { level: 1, name: /Daal Mash/ });
    expect(card('Expected profit').getByText('-')).toBeInTheDocument();
    expect(card('Expected profit').getByText('No cost yet')).toBeInTheDocument();
  });

  it('shows the product, its stock and values, the range and the last months', async () => {
    mockApi(routes);
    renderApp(`/inventory/stock/product-daal?${RANGE}`);

    const heading = await screen.findByRole('heading', { level: 1, name: /Daal Mash/ });
    expect(within(heading).getByText('Active')).toBeInTheDocument();
    expect(screen.getByText('Daal · By weight (kg)')).toBeInTheDocument();
    expect(card('Warehouse stock').getByText('20 kg')).toBeInTheDocument();
    expect(card('Shop stock').getByText('-500 g')).toBeInTheDocument();
    expect(card('Shop stock').getByText('Minus stock')).toBeInTheDocument();
    expect(card('Total stock').getByText('19.5 kg')).toBeInTheDocument();
    expect(card('Avg cost').getByText('Rs 400/kg')).toBeInTheDocument();
    expect(card('Last cost').getByText('Rs 410/kg')).toBeInTheDocument();
    expect(card('Sale price').getByText('Rs 500/kg')).toBeInTheDocument();
    expect(card('Stock value').getByText('Rs 8,000')).toBeInTheDocument();
    expect(card('Retail value').getByText('Rs 10,000')).toBeInTheDocument();
    expect(card('Expected profit').getByText('Rs 2,000')).toBeInTheDocument();
    expect(card('Expected profit').getByText('Margin 20%')).toBeInTheDocument();

    expect(card('Sold').getByText('1.5 kg')).toBeInTheDocument();
    expect(card('Revenue').getByText('Rs 700')).toBeInTheDocument();
    expect(card('Cost of goods sold').getByText('Rs 600')).toBeInTheDocument();
    expect(card('Profit').getByText('Rs 100')).toBeInTheDocument();
    expect(card('Profit').getByText('Margin 14.3%')).toBeInTheDocument();
    expect(card('Refunds').getByText('Rs 250')).toBeInTheDocument();
    expect(card('Refunds').getByText('500 g returned')).toBeInTheDocument();
    expect(card('Bought').getByText('5 kg')).toBeInTheDocument();
    expect(card('Bought').getByText('Rs 2,005 with tax')).toBeInTheDocument();

    const months = screen.getByRole('table', { name: 'By month' });
    const december = rowOf(months, 'Dec 2026');
    for (const text of ['1.5 kg', 'Rs 700', 'Rs 100', '5 kg']) {
      expect(december.getByText(text)).toBeInTheDocument();
    }
    expect(rowOf(months, 'Nov 2026').getByText('10 kg')).toBeInTheDocument();
    // Every cost is final, so there is no warning.
    expect(screen.queryByText(/Cost pending/)).not.toBeInTheDocument();
  });

  it('warns when part of the sold quantity still waits for its cost', async () => {
    mockApi({
      ...routes,
      [`GET ${BASE}?${RANGE}`]: ok({ ...report, period: { ...report.period, costPending: 500 } }),
    });
    renderApp(`/inventory/stock/product-daal?${RANGE}`);

    expect(
      await screen.findByText(
        'Cost pending for 500 g sold. They were sold before the stock arrived, so profit ' +
          'leaves out their cost until the purchase is received.',
      ),
    ).toBeInTheDocument();
  });

  it('shows the stock history, purchases, sales and price changes in tabs', async () => {
    mockApi(routes);
    const { user } = renderApp(`/inventory/stock/product-daal?${RANGE}`);

    const stock = await screen.findByRole('table', { name: 'Stock history' });
    const sale = await findRow(stock, '-1.5 kg');
    expect(sale.getByText('Sale')).toBeInTheDocument();
    expect(sale.getByText('-500 g')).toBeInTheDocument();
    expect(sale.getByRole('link', { name: 'Open' })).toHaveAttribute('href', '/sales/sale-1');
    expect(rowOf(stock, '-250 g').getByText('Adjustment: Wastage')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Purchases' }));
    const purchases = await screen.findByRole('table', { name: 'Purchases' });
    const purchase = await findRow(purchases, 'PO-000007');
    expect(purchase.getByRole('link', { name: 'Karachi Traders' })).toHaveAttribute(
      'href',
      '/suppliers/supplier-1',
    );
    expect(purchase.getByRole('link', { name: 'PO-000007' })).toHaveAttribute(
      'href',
      '/purchase-orders/po-1',
    );
    expect(purchase.getByText('Kaat 100 g')).toBeInTheDocument();
    expect(purchase.getByText('Rs 400/kg')).toBeInTheDocument();
    expect(purchase.getByText('+ Rs 5 tax')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Sales' }));
    const sales = await screen.findByRole('table', { name: 'Sales' });
    const line = await findRow(sales, 'INV-000042');
    expect(line.getByRole('link', { name: 'INV-000042' })).toHaveAttribute('href', '/sales/sale-1');
    expect(line.getByText('1.5 kg × Rs 500/kg')).toBeInTheDocument();
    expect(line.getByText('Rs 750')).toBeInTheDocument();
    expect(line.getByText('500 g')).toBeInTheDocument();
    expect(line.getByText('Voided')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Price changes' }));
    const changes = await screen.findByRole('table', { name: 'Price changes' });
    const unitPrice = await findRow(changes, '500 g price');
    expect(unitPrice.getByText('Follows sale price')).toBeInTheDocument();
    expect(unitPrice.getByText('Rs 240')).toBeInTheDocument();
    const salePrice = rowOf(changes, 'Sale price');
    expect(salePrice.getByText('Rs 480/kg')).toBeInTheDocument();
    expect(salePrice.getByText('Rs 500/kg')).toBeInTheDocument();
    expect(salePrice.getByText(manager.name)).toBeInTheDocument();
  });

  it('opens on the sales tab for a cashier given only reports', async () => {
    const cashier = { ...testUser, permissions: { ...testUser.permissions, reports: true } };
    mockApi({ ...routes, ...signedInAs(cashier) });
    renderApp(`/inventory/stock/product-daal?${RANGE}`);

    expect(await screen.findByRole('table', { name: 'Sales' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Price changes' })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Stock history' })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Purchases' })).not.toBeInTheDocument();
  });
});
