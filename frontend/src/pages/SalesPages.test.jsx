import { screen, within } from '@testing-library/react';
import { mockApi, testUser } from '@/test/mock-api';
import {
  apiError,
  biscuits,
  daal,
  lastBody,
  manager,
  ok,
  onePage,
  settings,
  signedInAs,
  superAdmin,
} from '@/test/pos-fixtures';
import { renderApp } from '@/test/render';

const cashierRef = { id: testUser.id, name: testUser.name };

const sale = {
  id: 'sale-1',
  invoiceNo: 'INV-000001',
  cashier: cashierRef,
  items: [
    {
      id: 'line-1',
      productId: daal.id,
      name: daal.name,
      unitType: 'weight',
      unitId: null,
      unitLabel: null,
      barcode: null,
      count: null,
      quantity: 1000,
      unitPrice: 50000,
      lineTotal: 50000,
      returnedQuantity: 0,
    },
    {
      id: 'line-2',
      productId: biscuits.id,
      name: biscuits.name,
      unitType: 'piece',
      unitId: 'unit-box',
      unitLabel: 'Box of 8',
      barcode: '8964000000017',
      count: 1,
      quantity: 8,
      unitPrice: 40000,
      lineTotal: 40000,
      returnedQuantity: 0,
    },
  ],
  subtotal: 90000,
  discount: 0,
  roundOff: 0,
  total: 90000,
  paymentMethod: 'cash',
  paymentReference: null,
  cashReceived: 100000,
  change: 10000,
  status: 'completed',
  void: null,
  returns: [],
  createdAt: '2026-12-01T06:00:00.000Z',
};

const saleRow = {
  id: sale.id,
  invoiceNo: sale.invoiceNo,
  cashier: cashierRef,
  itemCount: 2,
  total: sale.total,
  paymentMethod: 'cash',
  status: 'completed',
  createdAt: sale.createdAt,
};

const today = new Intl.DateTimeFormat('en-CA', {
  timeZone: settings.timezone,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
}).format(new Date());

describe('SalesPage', () => {
  it("lists today's sales with a link to each one", async () => {
    mockApi({
      ...signedInAs(testUser),
      [`GET /api/sales?page=1&dateFrom=${today}&dateTo=${today}`]: ok({
        sales: [saleRow],
        pagination: onePage(1),
      }),
    });
    renderApp('/sales');

    const link = await screen.findByRole('link', { name: 'INV-000001' });
    expect(link).toHaveAttribute('href', '/sales/sale-1');
    expect(within(link.closest('tr')).getByText('Rs 900')).toBeInTheDocument();
  });

  it('opens the sale with its items when any part of the row is clicked', async () => {
    mockApi({
      ...signedInAs(testUser),
      [`GET /api/sales?page=1&dateFrom=${today}&dateTo=${today}`]: ok({
        sales: [saleRow],
        pagination: onePage(1),
      }),
      'GET /api/sales/sale-1': ok({ sale }),
    });
    const { user } = renderApp('/sales');

    await user.click(await screen.findByText('Rs 900'));

    const items = await screen.findByRole('table', { name: 'Sold items' });
    expect(within(items).getByText(daal.name)).toBeInTheDocument();
    expect(within(items).getByText(`${biscuits.name} Box of 8`)).toBeInTheDocument();
    const details = screen.getByText('Cash received').closest('dl');
    expect(within(details).getByText(testUser.name)).toBeInTheDocument();
  });

  it('searches invoices from every day, not only the chosen dates', async () => {
    mockApi({
      ...signedInAs(manager),
      'GET /api/sales?page=1&search=INV-000001': ok({ sales: [saleRow], pagination: onePage(1) }),
    });
    renderApp('/sales?search=INV-000001');

    expect(await screen.findByRole('link', { name: 'INV-000001' })).toBeInTheDocument();
    expect(screen.getByText('Searching sales from all dates.')).toBeInTheDocument();
    expect(screen.queryByLabelText('From')).not.toBeInTheDocument();
  });

  const lookupRoutes = {
    ...signedInAs(manager),
    [`GET /api/sales?page=1&dateFrom=${today}&dateTo=${today}`]: ok({
      sales: [],
      pagination: onePage(0),
    }),
    'GET /api/sales?page=1&search=INV-000001': ok({ sales: [saleRow], pagination: onePage(1) }),
    'GET /api/sales?page=1&search=INV-000009': ok({ sales: [], pagination: onePage(0) }),
    'GET /api/sales/sale-1': ok({ sale }),
  };

  it.each([
    ['a scanned receipt barcode', 'INV-000001'],
    ['a typed invoice number', '1'],
  ])('opens the sale from %s', async (_source, typed) => {
    mockApi(lookupRoutes);
    const { user } = renderApp('/sales');

    const search = await screen.findByRole('searchbox', { name: 'Search sales' });
    await user.type(search, `${typed}{Enter}`);

    expect(await screen.findByRole('table', { name: 'Sold items' })).toBeInTheDocument();
  });

  it('says so when no sale has the scanned number', async () => {
    mockApi(lookupRoutes);
    const { user } = renderApp('/sales');

    const search = await screen.findByRole('searchbox', { name: 'Search sales' });
    await user.type(search, 'INV-000009{Enter}');

    expect(await screen.findByText('No sale found for INV-000009.')).toBeInTheDocument();
  });

  it('shows how each sale was paid and filters by payment method', async () => {
    const fetchMock = mockApi({
      ...signedInAs(manager),
      [`GET /api/sales?page=1&dateFrom=${today}&dateTo=${today}`]: ok({
        sales: [saleRow],
        pagination: onePage(1),
      }),
      [`GET /api/sales?page=1&dateFrom=${today}&dateTo=${today}&paymentMethod=card`]: ok({
        sales: [{ ...saleRow, id: 'sale-2', invoiceNo: 'INV-000002', paymentMethod: 'card' }],
        pagination: onePage(1),
      }),
    });
    const { user } = renderApp('/sales');

    const link = await screen.findByRole('link', { name: 'INV-000001' });
    expect(within(link.closest('tr')).getByText('Cash')).toBeInTheDocument();
    await user.click(screen.getByRole('combobox', { name: 'Filter by payment' }));
    await user.click(await screen.findByRole('option', { name: 'Card' }));

    const cardLink = await screen.findByRole('link', { name: 'INV-000002' });
    expect(within(cardLink.closest('tr')).getByText('Card')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('paymentMethod=card'),
      expect.anything(),
    );
  });
});

describe('SaleDetailPage', () => {
  async function openReturnDialog(routes = {}) {
    const fetchMock = mockApi({
      ...signedInAs(manager),
      'GET /api/sales/sale-1': ok({ sale }),
      ...routes,
    });
    const { user } = renderApp('/sales/sale-1');
    await user.click(await screen.findByRole('button', { name: 'Return items' }));
    const dialog = await screen.findByRole('dialog', { name: 'Return items from INV-000001' });
    return { fetchMock, user, dialog };
  }

  it('shows a card sale with its reference and the refund given back by card', async () => {
    const cardSale = {
      ...sale,
      paymentMethod: 'card',
      paymentReference: 'AUTH 77',
      cashReceived: 0,
      change: 0,
      returns: [
        {
          id: 'return-1',
          items: [{ lineId: 'line-2', quantity: 8, refund: 40000, restock: true }],
          refundTotal: 40000,
          creditRefund: 0,
          reason: 'Torn',
          createdBy: { id: manager.id, name: manager.name },
          createdAt: '2026-12-01T07:00:00.000Z',
        },
      ],
    };
    mockApi({ ...signedInAs(manager), 'GET /api/sales/sale-1': ok({ sale: cardSale }) });
    renderApp('/sales/sale-1');

    const payment = await screen.findByText('Payment');
    expect(payment.nextSibling).toHaveTextContent('Card (Ref AUTH 77)');
    expect(screen.queryByText('Cash received')).not.toBeInTheDocument();
    expect(screen.getByText(/Refund Rs 400 by Card/)).toBeInTheDocument();
  });

  it('lets a super admin void the sale or return items', async () => {
    mockApi({ ...signedInAs(superAdmin), 'GET /api/sales/sale-1': ok({ sale }) });
    renderApp('/sales/sale-1');

    expect(await screen.findByRole('button', { name: 'Void sale' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Return items' })).toBeInTheDocument();
  });

  it('lets a cashier reprint but not void or return', async () => {
    mockApi({ ...signedInAs(testUser), 'GET /api/sales/sale-1': ok({ sale }) });
    renderApp('/sales/sale-1');

    expect(await screen.findByRole('button', { name: 'Print receipt' })).toBeInTheDocument();
    // The receipt in the print area repeats the lines, so look inside the table.
    const table = screen.getByRole('table', { name: 'Sold items' });
    expect(within(table).getByText('1 × Rs 400')).toBeInTheDocument();
    // The printed receipt ends with the invoice barcode that the Sales page can scan.
    const barcode = screen.getByRole('img', { name: 'Barcode INV-000001', hidden: true });
    expect(barcode).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Void sale' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Return items' })).not.toBeInTheDocument();
  });

  it('returns a custom quantity in base units and a unit line as whole units', async () => {
    const { fetchMock, user, dialog } = await openReturnDialog({
      'POST /api/sales/sale-1/returns': ok({ sale }, 201),
    });

    expect(within(dialog).getByText('Up to 1 kg')).toBeInTheDocument();
    expect(within(dialog).getByText('Up to 1 × Box of 8')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('combobox', { name: 'Unit' }));
    await user.click(await screen.findByRole('option', { name: 'g' }));
    await user.type(within(dialog).getByLabelText('Quantity of Daal Mash returned'), '500');
    await user.click(within(dialog).getByRole('checkbox', { name: 'Put Daal Mash back in stock' }));
    await user.type(
      within(dialog).getByRole('spinbutton', { name: 'Count of Biscuits Box of 8 returned' }),
      '1',
    );
    await user.type(within(dialog).getByLabelText('Reason'), 'Spoiled');
    await user.click(within(dialog).getByRole('button', { name: 'Record return' }));

    expect(await screen.findByText('Return recorded for INV-000001.')).toBeInTheDocument();
    expect(lastBody(fetchMock, 'POST', '/api/sales/sale-1/returns')).toEqual({
      items: [
        { lineId: 'line-1', quantity: 500, restock: false },
        { lineId: 'line-2', quantity: 8, restock: true },
      ],
      reason: 'Spoiled',
    });
  });

  it('does not allow returning more than was sold', async () => {
    const { fetchMock, user, dialog } = await openReturnDialog();

    await user.type(
      within(dialog).getByRole('spinbutton', { name: 'Count of Biscuits Box of 8 returned' }),
      '2',
    );
    await user.type(within(dialog).getByLabelText('Reason'), 'Wrong item');
    await user.click(within(dialog).getByRole('button', { name: 'Record return' }));

    expect(
      await within(dialog).findByText('Biscuits: only 1 × Box of 8 can be returned.'),
    ).toBeInTheDocument();
    expect(lastBody(fetchMock, 'POST', '/api/sales/sale-1/returns')).toBeUndefined();
  });

  it('names the line when the server finds it over-returned', async () => {
    const { user, dialog } = await openReturnDialog({
      'POST /api/sales/sale-1/returns': apiError(
        400,
        'RETURN_EXCEEDS_SOLD',
        'You cannot return more than was sold',
        [{ lineId: 'line-1', requested: 500, available: 200 }],
      ),
    });

    await user.type(within(dialog).getByLabelText('Quantity of Daal Mash returned'), '0.5');
    await user.type(within(dialog).getByLabelText('Reason'), 'Spoiled');
    await user.click(within(dialog).getByRole('button', { name: 'Record return' }));

    expect(
      await within(dialog).findByText('Daal Mash: only 200 g can be returned.'),
    ).toBeInTheDocument();
  });

  it('shows past returns and hides void once a sale has one', async () => {
    const returned = {
      ...sale,
      items: [
        { ...sale.items[0], returnedQuantity: 500 },
        { ...sale.items[1], returnedQuantity: 8 },
      ],
      returns: [
        {
          id: 'return-1',
          items: [
            { lineId: 'line-1', quantity: 500, refund: 25000, restock: false },
            { lineId: 'line-2', quantity: 8, refund: 40000, restock: true },
          ],
          refundTotal: 65000,
          reason: 'Spoiled',
          createdBy: { id: manager.id, name: manager.name },
          createdAt: '2026-12-01T07:00:00.000Z',
        },
      ],
    };
    mockApi({ ...signedInAs(manager), 'GET /api/sales/sale-1': ok({ sale: returned }) });
    renderApp('/sales/sale-1');

    expect(
      await screen.findByText('Daal Mash 500 g (not restocked), Biscuits 1 × Box of 8'),
    ).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Sold items' });
    expect(within(table).getByText('1 × Box of 8')).toBeInTheDocument();
    expect(screen.getByText('Spoiled')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Void sale' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Return items' })).toBeInTheDocument();
  });
});
