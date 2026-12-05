import { screen, within } from '@testing-library/react';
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
};

const topProduct = (product, quantity, revenue) => ({
  productId: product.id,
  name: product.name,
  unitType: product.unitType,
  quantity,
  revenue,
});

const routes = {
  ...signedInAs(manager),
  [`GET /api/reports/sales-summary?${RANGE}`]: ok(salesReport),
  [`GET /api/reports/top-products?${RANGE}`]: ok({
    products: [topProduct(daal, 2500, 125000), topProduct(biscuits, 8, 40000)],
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
    expect(statCard('Refunds').getByText('Rs 50')).toBeInTheDocument();
    expect(statCard('Gross profit').getByText('Rs 300')).toBeInTheDocument();
    expect(screen.getByLabelText('From')).toHaveTextContent('01-Dec-2026');
    expect(screen.getByLabelText('To')).toHaveTextContent('05-Dec-2026');

    const byCashier = screen.getByRole('table', { name: 'Sales by cashier' });
    expect(rowFor(byCashier, testUser.name).getByText('Rs 1,500')).toBeInTheDocument();
    const byDay = screen.getByRole('table', { name: 'Sales by day' });
    expect(rowFor(byDay, '02-Dec-2026').getByText('3')).toBeInTheDocument();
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

  it('loads the sales reports again for a new start day', async () => {
    const fetchMock = mockApi({
      ...routes,
      [`GET /api/reports/sales-summary?${NEXT_RANGE}`]: ok({
        ...salesReport,
        summary: { ...salesReport.summary, netSales: 20000 },
      }),
      [`GET /api/reports/top-products?${NEXT_RANGE}`]: ok({ products: [] }),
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
      `/api/reports/top-products?${NEXT_RANGE}`,
      expect.anything(),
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
