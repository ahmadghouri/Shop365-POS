import { screen } from '@testing-library/react';
import { mockApi } from '@/test/mock-api';
import { manager, ok, onePage, signedInAs } from '@/test/pos-fixtures';
import { renderApp } from '@/test/render';

const suppliers = (names, from = 0) =>
  names.map((name, index) => ({ id: `supplier-${from + index}`, name, isActive: true }));
const pages = (page) => ({ page, limit: 100, total: 102, totalPages: 2 });

const routes = {
  ...signedInAs(manager),
  'GET /api/suppliers?limit=100&status=all': ok({
    suppliers: suppliers(['ABID TRADERS', 'AL HAYAT TRADERS']),
    pagination: pages(1),
  }),
  'GET /api/suppliers?page=2&limit=100&status=all': ok({
    suppliers: suppliers(['WALLS ICE CREAM'], 100),
    pagination: pages(2),
  }),
  'GET /api/purchase-orders?page=1': ok({ purchaseOrders: [], pagination: onePage(0) }),
  'GET /api/purchase-orders?page=1&supplierId=supplier-100': ok({
    purchaseOrders: [],
    pagination: onePage(0),
  }),
};

const openFilter = async (user) => {
  await user.click(await screen.findByRole('combobox', { name: 'Filter by supplier' }));
  await screen.findByRole('option', { name: 'ABID TRADERS' });
};
const optionNames = () => screen.getAllByRole('option').map((option) => option.textContent);

describe('SupplierSelect', () => {
  it('searches every page of suppliers and picks one with the keyboard', async () => {
    const fetchMock = mockApi(routes);
    const { user } = renderApp('/purchase-orders');

    await openFilter(user);
    expect(optionNames()).toEqual([
      'All suppliers',
      'ABID TRADERS',
      'AL HAYAT TRADERS',
      'WALLS ICE CREAM',
    ]);
    await user.keyboard('cream walls');
    expect(optionNames()).toEqual(['WALLS ICE CREAM']);
    await user.keyboard('{Enter}');

    expect(screen.getByRole('combobox', { name: 'Filter by supplier' })).toHaveTextContent(
      'WALLS ICE CREAM',
    );
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/purchase-orders?page=1&supplierId=supplier-100',
      expect.anything(),
    );
  });

  it('says when nothing matches and starts clean when opened again', async () => {
    mockApi(routes);
    const { user } = renderApp('/purchase-orders');

    await openFilter(user);
    await user.keyboard('zzz');
    expect(screen.getByText('No supplier found.')).toBeInTheDocument();
    expect(screen.queryByRole('option')).not.toBeInTheDocument();

    await user.keyboard('{Escape}');
    await openFilter(user);
    expect(optionNames()).toHaveLength(4);
  });
});
