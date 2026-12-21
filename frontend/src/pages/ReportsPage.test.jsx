import { screen, waitFor, within } from '@testing-library/react';
import { mockApi, testUser } from '@/test/mock-api';
import { biscuits, daal, manager, ok, signedInAs } from '@/test/pos-fixtures';
import { renderApp } from '@/test/render';

const RANGE = 'dateFrom=2026-12-01&dateTo=2026-12-05';
const NEXT_RANGE = 'dateFrom=2026-12-04&dateTo=2026-12-05';

const cashierRef = { id: testUser.id, name: testUser.name };

const salesReport = {
  summary: {
    saleCount: 3,
    grossSales: 160000,
    discounts: 10000,
    netSales: 150000,
    refunds: 5000,
    averageBasket: 50000,
    grossProfit: 30000,
  },
  byCashier: [{ cashier: cashierRef, saleCount: 3, netSales: 150000 }],
  byDay: [{ date: '2026-12-02', saleCount: 3, netSales: 150000 }],
  byPaymentMethod: [
    { method: 'cash', saleCount: 2, received: 110000, refunds: 5000, net: 105000 },
    { method: 'jazzcash', saleCount: 0, received: 0, refunds: 0, net: 0 },
    { method: 'easypaisa', saleCount: 0, received: 0, refunds: 0, net: 0 },
    { method: 'bank', saleCount: 0, received: 0, refunds: 0, net: 0 },
    { method: 'card', saleCount: 1, received: 40000, refunds: 0, net: 40000 },
  ],
};

const period = (key, value, saleCount = 0, netSales = 0, refunds = 0, grossProfit = 0) => ({
  [key]: value,
  saleCount,
  netSales,
  refunds,
  revenue: netSales - refunds,
  grossProfit,
});
const salesByDay = (dateFrom, dateTo, days) => ({
  dateFrom,
  dateTo,
  days,
  hours: Array.from({ length: 24 }, (_, hour) =>
    hour === 9 ? { hour, saleCount: 3, netSales: 150000 } : { hour, saleCount: 0, netSales: 0 },
  ),
  totals: {},
});
const DECEMBER_DAYS = ['01', '02', '03', '04', '05'].map((day) =>
  day === '02'
    ? period('date', '2026-12-02', 3, 150000, 5000, 30000)
    : period('date', `2026-12-${day}`),
);
const months = (year) =>
  Array.from({ length: 12 }, (_, index) => {
    const month = `${year}-${String(index + 1).padStart(2, '0')}`;
    return index === 11 ? period('month', month, 3, 150000, 5000, 30000) : period('month', month);
  });

const topProduct = (product, quantity, revenue) => ({
  productId: product.id,
  name: product.name,
  unitType: product.unitType,
  quantity,
  revenue,
});

const profitReport = {
  totals: { revenue: 150000, cost: 100000, grossProfit: 50000, margin: 33.3, costPendingLines: 0 },
  products: [
    {
      productId: daal.id,
      name: daal.name,
      unitType: 'weight',
      category: 'Pulses',
      units: [],
      quantity: 2500,
      revenue: 150000,
      cost: 100000,
      grossProfit: 50000,
      margin: 33.3,
      costPending: 0,
      costPendingLines: 0,
    },
  ],
  categories: [
    {
      id: 'cat-1',
      name: 'Pulses',
      revenue: 150000,
      cost: 100000,
      grossProfit: 50000,
      margin: 33.3,
      costPendingLines: 0,
    },
  ],
};

const routes = {
  ...signedInAs(manager),
  [`GET /api/reports/sales-summary?${RANGE}`]: ok(salesReport),
  [`GET /api/reports/sales-by-day?${RANGE}`]: ok(
    salesByDay('2026-12-01', '2026-12-05', DECEMBER_DAYS),
  ),
  'GET /api/reports/sales-by-month': ok({ months: months(2026), totals: {} }),
  [`GET /api/reports/top-products?${RANGE}&sort=revenue`]: ok({
    products: [topProduct(daal, 2500, 125000), topProduct(biscuits, 8, 40000)],
  }),
  [`GET /api/reports/kaat?${RANGE}`]: ok({
    total: 12000,
    products: [{ id: daal.id, name: daal.name, unitType: 'weight', quantity: 3000, value: 12000 }],
    suppliers: [{ id: 'supplier-1', name: 'Karachi Traders', value: 12000 }],
  }),
  [`GET /api/reports/profit?${RANGE}`]: ok(profitReport),
  [`GET /api/reports/stock-loss?${RANGE}`]: ok({
    total: 15000,
    noCostItems: 1,
    count: 2,
    reasons: [
      { reason: 'expiry', value: 10000 },
      { reason: 'damage', value: 5000 },
    ],
    products: [
      { id: daal.id, name: daal.name, unitType: 'weight', quantity: 2000, value: 10000 },
      { id: biscuits.id, name: biscuits.name, unitType: 'piece', quantity: 5, value: 5000 },
    ],
    people: [{ id: 'user-1', name: 'Ali', count: 2, value: 15000 }],
  }),
  'GET /api/reports/dead-stock?days=30': ok({
    days: 30,
    total: 7000,
    products: [
      {
        productId: biscuits.id,
        name: biscuits.name,
        unitType: 'piece',
        category: 'Snacks',
        units: [],
        quantity: { warehouse: 5, shop: 2, total: 7 },
        avgCost: 1000,
        value: 7000,
      },
    ],
  }),
  'GET /api/reports/stock-value': ok({
    warehouse: 800000,
    shop: 120000,
    total: 920000,
    lowStock: { warehouse: 1, shop: 2 },
    expiredBatches: 4,
  }),
  'GET /api/reports/supplier-payables': ok({
    total: 36000,
    suppliers: [
      { id: 'supplier-1', name: 'Karachi Traders', balance: 26000 },
      { id: 'supplier-2', name: 'Lahore Foods', balance: 10000 },
    ],
  }),
};

const statCard = (name) => within(screen.getByRole('group', { name }));
const rowFor = (table, text) => within(within(table).getByText(text).closest('tr'));

describe('ReportsPage', () => {
  it('shows the sales summary for the days in the URL', async () => {
    mockApi(routes);
    renderApp(`/reports?${RANGE}`);

    const netSales = await screen.findByRole('group', { name: 'Net sales' });
    expect(await within(netSales).findByText('Rs 1,500')).toBeInTheDocument();
    expect(statCard('Sales').getByText('3')).toBeInTheDocument();
    expect(statCard('Average basket').getByText('Rs 500')).toBeInTheDocument();
    expect(statCard('Discounts').getByText('Rs 100')).toBeInTheDocument();
    expect(statCard('Refunds').getByText('Rs 50')).toBeInTheDocument();
    expect(statCard('Gross profit').getByText('Rs 300')).toBeInTheDocument();
    expect(screen.getByLabelText('From')).toHaveTextContent('01-Dec-2026');
    expect(screen.getByLabelText('To')).toHaveTextContent('05-Dec-2026');

    const byCashier = screen.getByRole('table', { name: 'Sales by cashier' });
    expect(rowFor(byCashier, testUser.name).getByText('Rs 1,500')).toBeInTheDocument();
    const byDay = screen.getByRole('table', { name: 'Sales by day' });
    expect(rowFor(byDay, '02-Dec-2026').getByText('3')).toBeInTheDocument();
    const byPayment = screen.getByRole('table', { name: 'Sales by payment method' });
    expect(rowFor(byPayment, 'Cash').getByText('Rs 1,050')).toBeInTheDocument();
    expect(rowFor(byPayment, 'Card').getAllByText('Rs 400')).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Export Sales by payment method as CSV' })).toBeEnabled();
  });

  it('shows top products, stock value and supplier payables', async () => {
    mockApi(routes);
    renderApp(`/reports?${RANGE}`);

    const topProducts = await screen.findByRole('table', { name: 'Top products' });
    await within(topProducts).findByText('Daal Mash');
    expect(rowFor(topProducts, 'Daal Mash').getByText('2.5 kg')).toBeInTheDocument();
    expect(rowFor(topProducts, 'Daal Mash').getByText('Rs 1,250')).toBeInTheDocument();
    expect(rowFor(topProducts, 'Biscuits').getByText('8 pcs')).toBeInTheDocument();

    const stockValue = screen.getByRole('table', { name: 'Stock value' });
    await within(stockValue).findByText('Total');
    expect(rowFor(stockValue, 'Warehouse').getByText('Rs 8,000')).toBeInTheDocument();
    expect(rowFor(stockValue, 'Total').getByText('Rs 9,200')).toBeInTheDocument();
    // The total row adds up the low stock items of both locations.
    expect(rowFor(stockValue, 'Total').getByText('3')).toBeInTheDocument();
    expect(
      screen.getByText('At average cost. Expired batches still in stock: 4.'),
    ).toBeInTheDocument();

    const payables = screen.getByRole('table', { name: 'Supplier payables' });
    const supplierLink = await within(payables).findByRole('link', { name: 'Karachi Traders' });
    expect(supplierLink).toHaveAttribute('href', '/suppliers/supplier-1');
    expect(rowFor(payables, 'Karachi Traders').getByText('Rs 260')).toBeInTheDocument();
    expect(screen.getByText('Total owed: Rs 360. Largest balances:')).toBeInTheDocument();
  });

  it('shows the kaat by product and supplier for the chosen days', async () => {
    mockApi(routes);
    renderApp(`/reports?${RANGE}`);

    expect(
      await screen.findByText('Short on delivery but billed by suppliers, at cost. Total: Rs 120.'),
    ).toBeInTheDocument();
    const byProduct = screen.getByRole('table', { name: 'Kaat by product' });
    expect(rowFor(byProduct, 'Daal Mash').getByText('3 kg')).toBeInTheDocument();
    expect(rowFor(byProduct, 'Daal Mash').getByText('Rs 120')).toBeInTheDocument();
    const bySupplier = screen.getByRole('table', { name: 'Kaat by supplier' });
    expect(rowFor(bySupplier, 'Karachi Traders').getByText('Rs 120')).toBeInTheDocument();
  });

  it('loads the sales reports again for a new start day', async () => {
    const fetchMock = mockApi({
      ...routes,
      [`GET /api/reports/sales-summary?${NEXT_RANGE}`]: ok({
        ...salesReport,
        summary: { ...salesReport.summary, netSales: 20000 },
      }),
      [`GET /api/reports/top-products?${NEXT_RANGE}&sort=revenue`]: ok({ products: [] }),
      [`GET /api/reports/sales-by-day?${NEXT_RANGE}`]: ok(
        salesByDay('2026-12-04', '2026-12-05', DECEMBER_DAYS.slice(3)),
      ),
      [`GET /api/reports/kaat?${NEXT_RANGE}`]: ok({ total: 0, products: [], suppliers: [] }),
    });
    const { user } = renderApp(`/reports?${RANGE}`);

    const netSales = await screen.findByRole('group', { name: 'Net sales' });
    await within(netSales).findByText('Rs 1,500');
    await user.click(screen.getByLabelText('From'));
    await user.click(screen.getByRole('button', { name: /December 4th, 2026/ }));

    expect(await within(netSales).findByText('Rs 200')).toBeInTheDocument();
    const topProducts = screen.getByRole('table', { name: 'Top products' });
    expect(await within(topProducts).findByText('No sales in these days.')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/reports/top-products?${NEXT_RANGE}&sort=revenue`,
      expect.anything(),
    );
  });

  it('shows every day of the range with refunds and profit, and a chart summary', async () => {
    mockApi(routes);
    renderApp(`/reports?${RANGE}`);

    const byDay = await screen.findByRole('table', { name: 'Sales by day' });
    await within(byDay).findByText('02-Dec-2026');
    expect(within(byDay).getAllByRole('row')).toHaveLength(6);
    const row = rowFor(byDay, '02-Dec-2026');
    expect(row.getByText('Rs 1,500')).toBeInTheDocument();
    expect(row.getByText('Rs 50')).toBeInTheDocument();
    expect(row.getByText('Rs 1,450')).toBeInTheDocument();
    expect(row.getByText('Rs 300')).toBeInTheDocument();
    expect(
      screen.getByRole('img', {
        name: 'Revenue by day. Total Rs 1,450. Highest: 02-Dec-2026, Rs 1,450.',
      }),
    ).toBeInTheDocument();

    const byHour = screen.getByRole('table', { name: 'Sales by hour' });
    expect(rowFor(byHour, '09:00 to 10:00').getByText('Rs 1,500')).toBeInTheDocument();
  });

  it('shows sales by month and reloads them for a chosen year', async () => {
    const fetchMock = mockApi({
      ...routes,
      'GET /api/reports/sales-by-month?year=2025': ok({ months: months(2025), totals: {} }),
    });
    const { user } = renderApp(`/reports?${RANGE}`);

    const byMonth = await screen.findByRole('table', { name: 'Sales by month' });
    expect(await within(byMonth).findByText('Dec 2026')).toBeInTheDocument();
    expect(rowFor(byMonth, 'Dec 2026').getByText('Rs 1,450')).toBeInTheDocument();

    await user.click(screen.getByRole('combobox', { name: 'Months' }));
    await user.click(await screen.findByRole('option', { name: '2025' }));

    expect(await within(byMonth).findByText('Dec 2025')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith('/api/reports/sales-by-month?year=2025', expect.anything());
  });

  it('ranks top products by quantity on request', async () => {
    const fetchMock = mockApi({
      ...routes,
      [`GET /api/reports/top-products?${RANGE}&sort=quantity`]: ok({
        products: [topProduct(biscuits, 8, 40000), topProduct(daal, 2500, 125000)],
      }),
    });
    const { user } = renderApp(`/reports?${RANGE}`);

    await screen.findByRole('table', { name: 'Top products' });
    await user.click(screen.getByRole('combobox', { name: 'Rank top products' }));
    await user.click(await screen.findByRole('option', { name: 'By quantity' }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        `/api/reports/top-products?${RANGE}&sort=quantity`,
        expect.anything(),
      ),
    );
  });

  it('defaults to this month up to today', async () => {
    const today = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Karachi',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
    const fetchMock = mockApi(routes);
    renderApp('/reports');

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        `/api/reports/sales-by-day?dateFrom=${today.slice(0, 8)}01&dateTo=${today}`,
        expect.anything(),
      ),
    );
  });

  it('redirects a cashier to the dashboard', async () => {
    mockApi(signedInAs(testUser));
    renderApp('/reports');

    expect(
      await screen.findByRole('heading', { name: `Welcome, ${testUser.name}` }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Reports' })).not.toBeInTheDocument();
  });
});

describe('ReportsPage profit, dead stock, CSV and print', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('shows profit by category and product with the margin', async () => {
    mockApi(routes);
    renderApp(`/reports?${RANGE}`);

    const byProduct = await screen.findByRole('table', { name: 'Profit by product' });
    await within(byProduct).findByText('Daal Mash');
    const row = rowFor(byProduct, 'Daal Mash');
    expect(row.getByText('2.5 kg')).toBeInTheDocument();
    expect(row.getByText('Rs 1,500')).toBeInTheDocument();
    expect(row.getByText('Rs 500')).toBeInTheDocument();
    expect(row.getByText('33.3%')).toBeInTheDocument();
    const byCategory = screen.getByRole('table', { name: 'Profit by category' });
    expect(rowFor(byCategory, 'Pulses').getByText('Rs 1,000')).toBeInTheDocument();
    expect(
      screen.getByText(/Revenue Rs 1,500, cost Rs 1,000, gross profit Rs 500 \(margin 33.3%\)/),
    ).toBeInTheDocument();
    // Every cost is final, so there is no warning.
    expect(screen.queryByText(/Cost pending/)).not.toBeInTheDocument();
  });

  it('takes the stock loss off gross profit and breaks it down by reason, product and person', async () => {
    mockApi(routes);
    renderApp(`/reports?${RANGE}`);

    expect(
      (await screen.findByText(/profit after losses Rs 350/)).closest('p'),
    ).toHaveTextContent('Gross profit Rs 500 − stock loss Rs 150 = profit after losses Rs 350');
    expect(screen.getByText(/approved in these days, at average cost/)).toHaveTextContent(
      'Total: Rs 150 on 2 write-offs. 1 item approved without a cost counted as Rs 0',
    );
    expect(screen.getByRole('link', { name: 'write-offs' })).toHaveAttribute(
      'href',
      '/inventory/write-offs',
    );
    const byReason = screen.getByRole('table', { name: 'Stock loss by reason' });
    expect(rowFor(byReason, 'Expired').getByText('Rs 100')).toBeInTheDocument();
    expect(rowFor(byReason, 'Damage').getByText('Rs 50')).toBeInTheDocument();
    const byProduct = screen.getByRole('table', { name: 'Stock loss by product' });
    expect(rowFor(byProduct, 'Daal Mash').getByText('2 kg')).toBeInTheDocument();
    expect(rowFor(byProduct, 'Daal Mash').getByText('Rs 100')).toBeInTheDocument();
    const byPerson = screen.getByRole('table', { name: 'Stock loss by person who asked' });
    expect(rowFor(byPerson, 'Ali').getByText('Rs 150')).toBeInTheDocument();
  });

  it('marks profit that leaves out items sold before their stock arrived', async () => {
    const [daalProfit] = profitReport.products;
    mockApi({
      ...routes,
      [`GET /api/reports/profit?${RANGE}`]: ok({
        totals: { ...profitReport.totals, costPendingLines: 1 },
        products: [
          { ...daalProfit, costPending: 500, costPendingLines: 1 },
          { ...daalProfit, productId: biscuits.id, name: biscuits.name, unitType: 'piece' },
        ],
        categories: [{ ...profitReport.categories[0], costPendingLines: 1 }],
      }),
    });
    renderApp(`/reports?${RANGE}`);

    expect(
      await screen.findByText(
        'Cost pending for 1 sold item. They were sold before the stock arrived, so profit ' +
          'leaves out their cost until the purchase is received.',
      ),
    ).toBeInTheDocument();
    const byProduct = screen.getByRole('table', { name: 'Profit by product' });
    expect(rowFor(byProduct, 'Daal Mash').getByText('Cost pending: 500 g')).toBeInTheDocument();
    expect(rowFor(byProduct, 'Biscuits').queryByText(/Cost pending/)).not.toBeInTheDocument();
    const byCategory = screen.getByRole('table', { name: 'Profit by category' });
    expect(rowFor(byCategory, 'Pulses').getByText('Cost pending')).toBeInTheDocument();
  });

  it('shows dead stock and reloads it for a new number of days', async () => {
    const fetchMock = mockApi({
      ...routes,
      'GET /api/reports/dead-stock?days=60': ok({ days: 60, total: 0, products: [] }),
    });
    const { user } = renderApp(`/reports?${RANGE}`);

    const deadStock = await screen.findByRole('table', { name: 'Dead stock' });
    await within(deadStock).findByText('Biscuits');
    expect(rowFor(deadStock, 'Biscuits').getByText('7 pcs')).toBeInTheDocument();
    expect(rowFor(deadStock, 'Biscuits').getByText('Rs 70')).toBeInTheDocument();

    const days = screen.getByLabelText('Days');
    await user.clear(days);
    await user.type(days, '60');

    expect(
      await within(deadStock).findByText('Every product in stock sold in these days.'),
    ).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith('/api/reports/dead-stock?days=60', expect.anything());
  });

  it('exports a report table as CSV', async () => {
    mockApi(routes);
    URL.createObjectURL = jest.fn(() => 'blob:csv');
    URL.revokeObjectURL = jest.fn();
    const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const { user } = renderApp(`/reports?${RANGE}`);

    const payables = await screen.findByRole('table', { name: 'Supplier payables' });
    await within(payables).findByText('Karachi Traders');
    await user.click(screen.getByRole('button', { name: 'Export Supplier payables as CSV' }));

    expect(click.mock.contexts[0].download).toBe('supplier-payables.csv');
    const csv = await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.readAsText(URL.createObjectURL.mock.calls[0][0]);
    });
    // The BOM itself is covered in lib/csv.test.js; decoders may drop it.
    expect(csv.replace(String.fromCharCode(0xfeff), '')).toBe(
      'Supplier,Balance\r\nKarachi Traders,Rs 260\r\nLahore Foods,Rs 100',
    );
  });

  it('prints every report table through the browser', async () => {
    mockApi(routes);
    const print = jest.spyOn(window, 'print').mockImplementation(() => {});
    const { user } = renderApp(`/reports?${RANGE}`);

    await screen.findByRole('table', { name: 'Profit by product' });
    await user.click(screen.getByRole('button', { name: 'Print / Save as PDF' }));

    expect(print).toHaveBeenCalledTimes(1);
  });
});
