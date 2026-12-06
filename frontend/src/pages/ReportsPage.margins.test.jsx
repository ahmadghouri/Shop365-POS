import { screen, waitFor, within } from '@testing-library/react';
import { mockApi } from '@/test/mock-api';
import { biscuits, daal, manager, ok, signedInAs } from '@/test/pos-fixtures';
import { renderApp } from '@/test/render';

const RANGE = 'dateFrom=2026-12-01&dateTo=2026-12-05';
const boxUnits = [{ label: 'Box of 8', quantity: 8 }];

const marginRow = (product, values) => ({
  productId: product.id,
  name: product.name,
  category: product.category,
  unitType: product.unitType,
  units: [],
  stock: { warehouse: 0, shop: 0, total: 0 },
  lastCost: 0,
  avgCost: 0,
  salePrice: product.salePrice,
  margin: 0,
  marginPercent: 0,
  unitPrices: [],
  flag: null,
  ...values,
});

const margins = {
  lowMarginPercent: 5,
  products: [
    marginRow(biscuits, {
      units: boxUnits,
      stock: { warehouse: 80, shop: 3, total: 83 },
      lastCost: 4200,
      avgCost: 4000,
      margin: 1000,
      marginPercent: 20,
      unitPrices: [
        {
          label: 'Box of 8',
          quantity: 8,
          price: 30000,
          cost: 32000,
          margin: -2000,
          marginPercent: -6.7,
          flag: 'negative',
        },
      ],
      flag: 'negative',
    }),
    marginRow(daal, { avgCost: 45000, lastCost: 45000, margin: 5000, marginPercent: 10 }),
  ],
};

const routes = {
  ...signedInAs(manager),
  'GET /api/reports/margins': ok(margins),
  'GET /api/reports/margins?search=bisc': ok({ ...margins, products: [margins.products[0]] }),
  [`GET /api/reports/profit?${RANGE}`]: ok({
    totals: { revenue: 40000, cost: 32000, grossProfit: 8000, margin: 20 },
    products: [
      {
        productId: biscuits.id,
        name: biscuits.name,
        unitType: 'piece',
        category: 'Snacks',
        units: boxUnits,
        quantity: 19,
        revenue: 40000,
        cost: 32000,
        grossProfit: 8000,
        margin: 20,
      },
    ],
    categories: [],
  }),
  'GET /api/reports/dead-stock?days=30': ok({
    days: 30,
    total: 64000,
    products: [
      {
        productId: biscuits.id,
        name: biscuits.name,
        unitType: 'piece',
        category: 'Snacks',
        units: boxUnits,
        quantity: { warehouse: 16, shop: 0, total: 16 },
        avgCost: 4000,
        value: 64000,
      },
    ],
  }),
};

const rowFor = (table, text) => within(within(table).getByText(text).closest('tr'));

describe('ReportsPage product margins', () => {
  it('lists cost, price and margin per product with unit rows, flags and box-wise stock', async () => {
    mockApi(routes);
    renderApp(`/reports?${RANGE}`);

    const table = await screen.findByRole('table', { name: 'Product margins' });
    await within(table).findByText('Daal Mash');
    const product = rowFor(table, 'Biscuits');
    expect(product.getByText('10 × Box of 8 + 3 pcs (83 pcs)')).toBeInTheDocument();
    expect(product.getByText('Rs 50 per piece')).toBeInTheDocument();
    expect(product.getByText('20%')).toBeInTheDocument();
    expect(product.getByText('Loss')).toBeInTheDocument();
    const box = rowFor(table, 'Box of 8');
    expect(box.getByText('Rs 300')).toBeInTheDocument();
    expect(box.getByText('Rs 320')).toBeInTheDocument();
    expect(box.getByText('-Rs 20')).toBeInTheDocument();
    expect(box.getByText('-6.7%')).toBeInTheDocument();
    expect(rowFor(table, 'Daal Mash').getByText('10%')).toBeInTheDocument();
    expect(screen.getByText(/Low margin: under 5%\./)).toBeInTheDocument();
  });

  it('shows only problem products when asked, and searches by name', async () => {
    const fetchMock = mockApi(routes);
    const { user } = renderApp(`/reports?${RANGE}`);

    const table = await screen.findByRole('table', { name: 'Product margins' });
    await within(table).findByText('Daal Mash');
    await user.click(screen.getByLabelText('Show only problems'));
    expect(within(table).queryByText('Daal Mash')).not.toBeInTheDocument();
    expect(within(table).getByText('Biscuits')).toBeInTheDocument();

    await user.click(screen.getByLabelText('Show only problems'));
    await user.type(screen.getByLabelText('Search margins'), 'bisc');
    await waitFor(() => expect(within(table).queryByText('Daal Mash')).not.toBeInTheDocument());
    expect(fetchMock).toHaveBeenCalledWith('/api/reports/margins?search=bisc', expect.anything());
  });

  it('shows sold and dead stock quantities in whole boxes', async () => {
    mockApi(routes);
    renderApp(`/reports?${RANGE}`);

    const profit = await screen.findByRole('table', { name: 'Profit by product' });
    expect(
      await within(profit).findByText('2 × Box of 8 + 3 pcs (19 pcs)'),
    ).toBeInTheDocument();
    const deadStock = screen.getByRole('table', { name: 'Dead stock' });
    expect(await within(deadStock).findByText('2 × Box of 8 (16 pcs)')).toBeInTheDocument();
  });
});
