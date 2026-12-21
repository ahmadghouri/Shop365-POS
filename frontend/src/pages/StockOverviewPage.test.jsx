import { screen, waitFor, within } from '@testing-library/react';
import { mockApi } from '@/test/mock-api';
import { biscuits, daal, manager, ok, onePage, signedInAs } from '@/test/pos-fixtures';
import { renderApp } from '@/test/render';

const RANGE = 'dateFrom=2026-12-01&dateTo=2026-12-05';
const overviewUrl = (filters = '') =>
  `GET /api/reports/stock-overview?${filters}${RANGE}&sort=value&page=1`;
const NO_SALES = {
  quantity: 0,
  revenue: 0,
  cost: 0,
  grossProfit: 0,
  margin: null,
  costPending: 0,
  discount: 0,
};

const row = (product, values) => ({
  productId: product.id,
  name: product.name,
  category: product.category,
  unitType: product.unitType,
  units: [],
  shopOnly: false,
  isActive: true,
  quantity: { warehouse: 0, shop: 0, total: 0 },
  lowStockThreshold: { warehouse: 0, shop: 0 },
  avgCost: 0,
  lastCost: 0,
  salePrice: product.salePrice,
  stockValue: 0,
  retailValue: 0,
  expectedProfit: 0,
  margin: null,
  noCost: false,
  sold: NO_SALES,
  writtenOff: { quantity: 0, value: 0 },
  profitAfterLoss: 0,
  ...values,
});

// Daal: 22 kg at Rs 400/kg cost and Rs 500/kg price. Biscuits: inactive, 80 in the warehouse
// and 3 sold past the shop stock, at Rs 40 cost and Rs 50 price.
const daalRow = row(daal, {
  quantity: { warehouse: 20_000, shop: 2_000, total: 22_000 },
  avgCost: 40_000,
  lastCost: 41_000,
  stockValue: 880_000,
  retailValue: 1_100_000,
  expectedProfit: 220_000,
  margin: 20,
  sold: {
    quantity: 1_500,
    revenue: 70_000,
    cost: 60_000,
    grossProfit: 10_000,
    margin: 14.3,
    costPending: 0,
    discount: 3_000,
  },
  // 250 g written off at Rs 160/kg.
  writtenOff: { quantity: 250, value: 4_000 },
  profitAfterLoss: 6_000,
});
const biscuitsRow = row(biscuits, {
  units: [{ label: 'Box of 8', quantity: 8 }],
  isActive: false,
  quantity: { warehouse: 80, shop: -3, total: 77 },
  avgCost: 4_000,
  lastCost: 4_200,
  stockValue: 320_000,
  retailValue: 400_000,
  expectedProfit: 80_000,
  margin: 20,
});

const overview = (products, values = {}) => ({
  summary: {
    warehouseValue: 1_120_000,
    shopValue: 80_000,
    stockValue: 1_200_000,
    retailValue: 1_500_000,
    expectedProfit: 300_000,
    margin: 20,
    noCostProducts: 0,
    discount: 4_500,
    stockLoss: { value: 4_000, count: 1 },
  },
  totals: {
    stockValue: 1_200_000,
    retailValue: 1_500_000,
    expectedProfit: 300_000,
    margin: 20,
    sold: {
      revenue: 70_000,
      cost: 60_000,
      grossProfit: 10_000,
      margin: 14.3,
      costPendingLines: 0,
      discount: 3_000,
    },
    writtenOff: { value: 4_000 },
    profitAfterLoss: 6_000,
  },
  products,
  pagination: onePage(products.length),
  ...values,
});

const routes = {
  ...signedInAs(manager),
  'GET /api/categories?status=all': ok({
    categories: [daal.category, biscuits.category].map((category) => ({ ...category, isActive: true })),
  }),
  [overviewUrl()]: ok(overview([daalRow, biscuitsRow])),
};

const card = (label) => within(screen.getByRole('group', { name: label }));
const rowOf = (table, text) => within(within(table).getByText(text).closest('tr'));

describe('StockOverviewPage', () => {
  it('shows the value cards, each product with its stock, values and sales, and a totals row', async () => {
    mockApi(routes);
    renderApp(`/inventory/stock?${RANGE}`);

    const table = await screen.findByRole('table', { name: 'Stock overview' });
    await within(table).findByText('Daal Mash');
    expect(card('Warehouse value').getByText('Rs 11,200')).toBeInTheDocument();
    expect(card('Shop value').getByText('Rs 800')).toBeInTheDocument();
    expect(card('Total stock value').getByText('Rs 12,000')).toBeInTheDocument();
    expect(card('Retail value').getByText('Rs 15,000')).toBeInTheDocument();
    expect(card('Expected profit').getByText('Rs 3,000')).toBeInTheDocument();
    expect(card('Expected profit').getByText('Margin 20%')).toBeInTheDocument();
    expect(card('Discounts given').getByText('Rs 45')).toBeInTheDocument();
    expect(card('Stock loss').getByText('Rs 40')).toBeInTheDocument();
    expect(card('Stock loss').getByText('1 approved write-off, in the chosen days')).toBeInTheDocument();
    expect(screen.getByText(/profit after loss is profit earned minus that loss/)).toBeInTheDocument();
    expect(screen.getByText(/offer and pack prices are not used/)).toBeInTheDocument();

    const daalCells = rowOf(table, 'Daal Mash');
    for (const text of [
      '20 kg',
      '2 kg',
      '22 kg',
      'Rs 400/kg',
      'Rs 410/kg',
      'Rs 500/kg',
      'Rs 8,800',
      'Rs 11,000',
      'Rs 2,200',
      '20%',
      '1.5 kg',
      'Rs 700',
      'Rs 30',
      'Rs 100',
      '14.3%',
      '250 g',
      'Rs 40',
      'Rs 60',
    ]) {
      expect(daalCells.getByText(text)).toBeInTheDocument();
    }
    expect(daalCells.getByRole('link', { name: 'Daal Mash' })).toHaveAttribute(
      'href',
      `/inventory/stock/product-daal?${RANGE}`,
    );

    const biscuitCells = rowOf(table, 'Biscuits');
    expect(biscuitCells.getByText('Inactive')).toBeInTheDocument();
    expect(biscuitCells.getByText('80 pcs')).toBeInTheDocument();
    expect(biscuitCells.getByText('-3 pcs')).toBeInTheDocument();
    expect(biscuitCells.getByText('Minus stock')).toBeInTheDocument();
    expect(biscuitCells.getByText('77 pcs')).toBeInTheDocument();

    const totals = rowOf(table, 'Total (2 products)');
    for (const text of [
      'Rs 12,000',
      'Rs 15,000',
      'Rs 3,000',
      '20%',
      'Rs 700',
      'Rs 30',
      'Rs 100',
      '14.3%',
      'Rs 40',
      'Rs 60',
    ]) {
      expect(totals.getByText(text)).toBeInTheDocument();
    }
    expect(totals.queryByText('Rs 400/kg')).not.toBeInTheDocument();
    // Every cost is final, so there is no warning.
    expect(screen.queryByText(/Cost pending/)).not.toBeInTheDocument();
    expect(screen.queryByText(/no cost yet/)).not.toBeInTheDocument();
    const headers = within(table).getAllByRole('columnheader').map((cell) => cell.textContent);
    expect(headers).toContain('Expected margin %');
    expect(headers).toContain('Sold margin %');
    expect(headers).toEqual(expect.arrayContaining(['Written off', 'Loss', 'Profit after loss']));
  });

  it('shows products without a cost without an expected profit, and warns about them', async () => {
    const noCostRow = {
      ...biscuitsRow,
      isActive: true,
      quantity: { warehouse: 80, shop: 0, total: 80 },
      avgCost: 0,
      stockValue: 0,
      expectedProfit: null,
      margin: null,
      noCost: true,
    };
    const { summary } = overview([]);
    mockApi({
      ...routes,
      [overviewUrl()]: ok(overview([daalRow, noCostRow], { summary: { ...summary, noCostProducts: 1 } })),
    });
    renderApp(`/inventory/stock?${RANGE}`);

    const table = await screen.findByRole('table', { name: 'Stock overview' });
    await within(table).findByText('Biscuits');
    const cells = rowOf(table, 'Biscuits');
    expect(cells.getByText('No cost')).toBeInTheDocument();
    expect(cells.getAllByText('-').length).toBeGreaterThanOrEqual(2);
    expect(rowOf(table, 'Daal Mash').queryByText('No cost')).not.toBeInTheDocument();
    expect(
      screen.getByText(
        '1 product has stock but no cost yet, so it is left out of the expected profit and ' +
          'margin. Receive a purchase or set the cost to include it.',
      ),
    ).toBeInTheDocument();
  });

  it('marks the profit of products sold before their stock arrived', async () => {
    const soldEarly = {
      ...biscuitsRow,
      sold: { quantity: 3, revenue: 15_000, cost: 0, grossProfit: 15_000, margin: 100, costPending: 3 },
    };
    const { totals } = overview([]);
    mockApi({
      ...routes,
      [overviewUrl()]: ok(
        overview([daalRow, soldEarly], {
          totals: { ...totals, sold: { ...totals.sold, costPendingLines: 1 } },
        }),
      ),
    });
    renderApp(`/inventory/stock?${RANGE}`);

    const table = await screen.findByRole('table', { name: 'Stock overview' });
    await within(table).findByText('Biscuits');
    // The badge sits next to the profit earned, just before the sold margin.
    const badge = rowOf(table, 'Biscuits').getByText('Cost pending: 3 pcs');
    expect(badge.closest('td').nextElementSibling).toHaveTextContent('100%');
    expect(badge.closest('td')).toHaveTextContent('Rs 150');
    expect(rowOf(table, 'Daal Mash').queryByText(/Cost pending/)).not.toBeInTheDocument();
    expect(
      screen.getByText(
        'Cost pending for 1 sold item. They were sold before the stock arrived, so profit ' +
          'leaves out their cost until the purchase is received.',
      ),
    ).toBeInTheDocument();
  });

  it('asks again for one location, a category, a search or another order', async () => {
    const fetchMock = mockApi({
      ...routes,
      [overviewUrl('location=shop&')]: ok(
        overview([{ ...daalRow, stockValue: 80_000 }], {
          totals: { ...overview([]).totals, stockValue: 80_000 },
        }),
      ),
      [overviewUrl(`categoryId=${biscuits.category.id}&`)]: ok(overview([biscuitsRow])),
      [`GET /api/reports/stock-overview?search=dal&${RANGE}&sort=value&page=1`]: ok(
        overview([daalRow]),
      ),
      [`GET /api/reports/stock-overview?search=dal&${RANGE}&sort=revenue&page=1`]: ok(
        overview([daalRow]),
      ),
    });
    const { user } = renderApp(`/inventory/stock?${RANGE}`);
    const table = await screen.findByRole('table', { name: 'Stock overview' });
    await within(table).findByText('Daal Mash');

    await user.click(screen.getByRole('combobox', { name: 'Filter by location' }));
    await user.click(await screen.findByRole('option', { name: 'Shop' }));
    await waitFor(() => expect(within(table).getAllByText('Rs 800')).toHaveLength(2));
    const headers = within(table).getAllByRole('columnheader').map((cell) => cell.textContent);
    expect(headers).toContain('Shop');
    expect(headers).not.toContain('Warehouse');
    expect(headers).not.toContain('Total');

    await user.click(screen.getByRole('combobox', { name: 'Filter by location' }));
    await user.click(await screen.findByRole('option', { name: 'All locations' }));
    await user.click(screen.getByRole('combobox', { name: 'Filter by category' }));
    await user.click(await screen.findByRole('option', { name: 'Snacks' }));
    await waitFor(() => expect(within(table).queryByText('Daal Mash')).not.toBeInTheDocument());
    expect(within(table).getByText('Biscuits')).toBeInTheDocument();

    await user.click(screen.getByRole('combobox', { name: 'Filter by category' }));
    await user.click(await screen.findByRole('option', { name: 'All categories' }));
    await user.type(screen.getByLabelText('Search products'), 'dal');
    await waitFor(() => expect(within(table).queryByText('Biscuits')).not.toBeInTheDocument());
    await user.click(screen.getByRole('combobox', { name: 'Sort products' }));
    await user.click(await screen.findByRole('option', { name: 'By revenue' }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        `/api/reports/stock-overview?search=dal&${RANGE}&sort=revenue&page=1`,
        expect.anything(),
      ),
    );
    expect(within(table).getByText('Daal Mash')).toBeInTheDocument();
  });

  it('filters by the kind of stock and sorts by margin', async () => {
    mockApi({
      ...routes,
      [overviewUrl('stock=minus&')]: ok(overview([biscuitsRow])),
      [`GET /api/reports/stock-overview?stock=minus&${RANGE}&sort=marginLow&page=1`]: ok(
        overview([{ ...biscuitsRow, name: 'Lowest margin' }]),
      ),
    });
    const { user } = renderApp(`/inventory/stock?${RANGE}`);
    const table = await screen.findByRole('table', { name: 'Stock overview' });
    await within(table).findByText('Daal Mash');

    await user.click(screen.getByRole('combobox', { name: 'Filter by stock' }));
    await user.click(await screen.findByRole('option', { name: 'Minus stock' }));
    await waitFor(() => expect(within(table).queryByText('Daal Mash')).not.toBeInTheDocument());
    expect(within(table).getByText('Biscuits')).toBeInTheDocument();

    await user.click(screen.getByRole('combobox', { name: 'Sort products' }));
    await user.click(await screen.findByRole('option', { name: 'By margin, lowest first' }));
    expect(await within(table).findByText('Lowest margin')).toBeInTheDocument();
  });

  it('exports every product of the filters with the totals as CSV', async () => {
    const fetchMock = mockApi({
      ...routes,
      [`GET /api/reports/stock-overview?${RANGE}&sort=value&page=1&limit=5000`]: ok(
        overview([daalRow, biscuitsRow]),
      ),
    });
    URL.createObjectURL = jest.fn(() => 'blob:csv');
    URL.revokeObjectURL = jest.fn();
    const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const { user } = renderApp(`/inventory/stock?${RANGE}`);

    await within(await screen.findByRole('table', { name: 'Stock overview' })).findByText('Daal Mash');
    await user.click(screen.getByRole('button', { name: 'Export stock overview as CSV' }));

    await waitFor(() => expect(click).toHaveBeenCalled());
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/reports/stock-overview?${RANGE}&sort=value&page=1&limit=5000`,
      expect.anything(),
    );
    expect(click.mock.contexts[0].download).toBe('stock-overview.csv');
    const csv = await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.readAsText(URL.createObjectURL.mock.calls[0][0]);
    });
    const lines = csv.replace(String.fromCharCode(0xfeff), '').split('\r\n');
    expect(lines[0]).toBe(
      'Product,Category,Warehouse,Shop,Total,Avg cost,Last cost,Sale price,Stock value,' +
        'Retail value,Expected profit,Expected margin %,Sold,Revenue,Discount,Profit earned,' +
        'Sold margin %,Written off,Loss,Profit after loss',
    );
    expect(lines[1]).toBe(
      'Daal Mash,Daal,20 kg,2 kg,22 kg,Rs 400/kg,Rs 410/kg,Rs 500/kg,"Rs 8,800","Rs 11,000",' +
        '"Rs 2,200",20%,1.5 kg,Rs 700,Rs 30,Rs 100,14.3%,250 g,Rs 40,Rs 60',
    );
    expect(lines.at(-1)).toBe(
      'Total (2 products),,,,,,,,"Rs 12,000","Rs 15,000","Rs 3,000",20%,,Rs 700,Rs 30,Rs 100,14.3%,' +
        ',Rs 40,Rs 60',
    );
  });

  it('opens the product report from a row', async () => {
    mockApi({
      ...routes,
      [`GET /api/reports/products/product-daal?${RANGE}`]: ok({
        product: daalRow,
        period: {
          ...daalRow.sold,
          refunds: 0,
          returnedQuantity: 0,
          purchased: { quantity: 0, amount: 0 },
        },
        months: [],
      }),
      'GET /api/inventory/movements?page=1&productId=product-daal': ok({
        movements: [],
        pagination: onePage(0),
      }),
    });
    const { user } = renderApp(`/inventory/stock?${RANGE}`);

    await user.click(await screen.findByRole('link', { name: 'Daal Mash' }));

    expect(await screen.findByRole('heading', { level: 1, name: /Daal Mash/ })).toBeInTheDocument();
    expect(
      within(screen.getByRole('main')).getByRole('link', { name: 'Stock overview' }),
    ).toHaveAttribute('href', '/inventory/stock');
  });

  it('explains how each figure is worked out', async () => {
    mockApi(routes);
    const { user } = renderApp(`/inventory/stock?${RANGE}`);

    await user.click(await screen.findByRole('button', { name: 'How it is calculated' }));

    const dialog = await screen.findByRole('dialog', { name: 'How the stock overview is calculated' });
    for (const name of [
      'Avg cost',
      'Stock value',
      'Expected profit',
      'Expected margin %',
      'Revenue',
      'Discount',
      'Profit earned',
      'Sold margin %',
      'Written off',
      'Loss',
      'Profit after loss',
    ]) {
      expect(within(dialog).getByText(name)).toBeInTheDocument();
    }
    expect(
      within(dialog).getByRole('table', { name: 'Profit after loss examples' }),
    ).toHaveTextContent('1,200 - 720Rs 480');
    // Worked examples as situation, working and result.
    const avgCost = within(within(dialog).getByRole('table', { name: 'Avg cost examples' }));
    const outOfStock = within(avgCost.getByText('Stock is 0, 50 pcs at Rs 120 received').closest('tr'));
    expect(outOfStock.getByText('(0×100 + 50×120) ÷ 50')).toBeInTheDocument();
    expect(outOfStock.getByText('Rs 120')).toBeInTheDocument();
    expect(
      within(dialog).getByRole('table', { name: 'Expected margin % examples' }),
    ).toHaveTextContent('3,000 ÷ 15,000 × 10020%');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('is in the sidebar for managers who may see reports', async () => {
    mockApi(routes);
    renderApp(`/inventory/stock?${RANGE}`);

    expect(await screen.findByRole('link', { name: /Stock overview/ })).toHaveAttribute(
      'href',
      '/inventory/stock',
    );
  });
});
