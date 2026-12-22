import { screen, waitFor, within } from '@testing-library/react';
import { mockApi, permissionsWith } from '@/test/mock-api';
import { manager, ok, signedInAs, superAdmin } from '@/test/pos-fixtures';
import { renderApp } from '@/test/render';

const order = (fields = {}) => ({
  id: 'order-1',
  shop365Id: '6750a1b2c3d4e5f6a7b90001',
  number: 'S365-B90001',
  status: 'pending',
  placedAt: '2026-12-10T05:00:00.000Z',
  customer: { name: 'Bilal', phone: '03001234567', address: 'House 12, Model Town' },
  deliveryMode: 'platform',
  deliveryFee: 10000,
  voucherDiscount: 0,
  total: 106000,
  paymentMethod: 'cash_on_delivery',
  items: [
    {
      title: 'Daal Mash',
      sizeName: '1 kg',
      quantity: 2,
      unitPrice: 48000,
      lineTotal: 96000,
      extras: [],
      productId: 'product-daal',
      linked: true,
    },
  ],
  statusHistory: [],
  cancelReason: null,
  ...fields,
});

const page = (orders, newCount = 1) =>
  ok({ orders, newCount, pagination: { page: 1, limit: 50, total: orders.length, pages: 1 } });

const routes = (user, orders, extra = {}) => ({
  ...signedInAs(user),
  'GET /api/online-orders?view=open&page=1&limit=50': page(orders),
  'GET /api/online-orders?view=open&page=1&limit=1': page(orders),
  ...extra,
});

beforeEach(() => {
  window.print = jest.fn();
});

describe('OnlineOrdersPage', () => {
  it('shows a new order with its customer and items, and never prints by itself', async () => {
    mockApi(routes(superAdmin, [order()]));
    const { user } = renderApp('/online-orders');

    const card = await screen.findByLabelText('Order S365-B90001');
    expect(within(card).getByText('New')).toBeInTheDocument();
    expect(within(card).getByText(/Bilal/)).toBeInTheDocument();
    expect(within(card).getByText('2 x Daal Mash (1 kg)')).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(window.print).not.toHaveBeenCalled();

    await user.click(within(card).getByRole('button', { name: 'Print slip' }));
    await waitFor(() => expect(window.print).toHaveBeenCalledTimes(1));
  });

  it('prints a slip laid out like the till receipt, with where to deliver and what to collect', async () => {
    let slip;
    window.print = jest.fn(() => {
      slip = document.querySelector('.print-area').textContent;
    });
    const rider = { name: 'Kashif', phone: '03011111111', stage: 'assigned' };
    mockApi(routes(superAdmin, [order({ rider, voucherDiscount: 5000, total: 101000 })]));
    const { user } = renderApp('/online-orders');

    const card = await screen.findByLabelText('Order S365-B90001');
    await user.click(within(card).getByRole('button', { name: 'Print slip' }));
    await waitFor(() => expect(window.print).toHaveBeenCalledTimes(1));

    for (const text of [
      'IDS365-B90001',
      'Units2',
      'RiderKashif',
      'Deliver to:Bilal03001234567House 12, Model Town',
      '1Daal Mash (1 kg)2480960',
      'Sub-total960.00',
      'Delivery100.00',
      'Voucher-50.00',
      'Amount due1,010.00',
      'PaymentCash on delivery',
    ]) {
      expect(slip).toContain(text);
    }
  });

  it('calls it a total, not an amount due, when the order is not cash on delivery', async () => {
    let slip;
    window.print = jest.fn(() => {
      slip = document.querySelector('.print-area').textContent;
    });
    mockApi(routes(superAdmin, [order({ paymentMethod: 'jazzcash', status: 'cancelled' })]));
    const { user } = renderApp('/online-orders');

    await user.click(await screen.findByRole('button', { name: 'Print slip' }));
    await waitFor(() => expect(slip).toContain('Total1,060.00PaymentJazzCash'));
    expect(slip).not.toContain('Amount due');
    expect(slip).toContain('CANCELLED');
  });

  it('accepts an order', async () => {
    let sent;
    mockApi(
      routes(superAdmin, [order()], {
        'POST /api/online-orders/order-1/status': (request) => {
          sent = request.body;
          return ok({ order: order({ status: 'confirmed' }) });
        },
      }),
    );
    const { user } = renderApp('/online-orders');
    const card = await screen.findByLabelText('Order S365-B90001');

    await user.click(within(card).getByRole('button', { name: 'Accept' }));

    await waitFor(() => expect(sent).toEqual({ status: 'confirmed' }));
    expect(window.print).not.toHaveBeenCalled();
  });

  it('rejects only with a reason', async () => {
    let sent;
    mockApi(
      routes(superAdmin, [order()], {
        'POST /api/online-orders/order-1/status': (request) => {
          sent = request.body;
          return ok({ order: order({ status: 'cancelled' }) });
        },
      }),
    );
    const { user } = renderApp('/online-orders');
    const card = await screen.findByLabelText('Order S365-B90001');

    await user.click(within(card).getByRole('button', { name: 'Reject' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Reject order S365-B90001?' });
    expect(within(dialog).getByRole('button', { name: 'Reject order' })).toBeDisabled();
    await user.type(within(dialog).getByLabelText('Reason'), 'Out of stock');
    await user.click(within(dialog).getByRole('button', { name: 'Reject order' }));

    await waitFor(() => expect(sent).toEqual({ status: 'cancelled', reason: 'Out of stock' }));
  });

  describe('riders', () => {
    const riders = ok({
      riders: [
        { shop365Id: 'rider-asif', name: 'Asif', phone: '03001111111', isOnline: true, busy: false },
        { shop365Id: 'rider-kamran', name: 'Kamran', phone: '03002222222', isOnline: false, busy: false },
        { shop365Id: 'rider-zain', name: 'Zain', phone: '', isOnline: true, busy: true },
      ],
    });

    it('gives a packing order to a free rider; offline and busy riders cannot take it', async () => {
      let sent;
      mockApi(
        routes(superAdmin, [order({ status: 'preparing', deliveryMode: 'restaurant' })], {
          'GET /api/online-orders/riders': riders,
          'POST /api/online-orders/order-1/rider': (request) => {
            sent = request.body;
            return ok({ order: order({ status: 'preparing' }) });
          },
        }),
      );
      const { user } = renderApp('/online-orders');
      const card = await screen.findByLabelText('Order S365-B90001');

      await user.click(within(card).getByRole('button', { name: 'Assign rider' }));
      const dialog = await screen.findByRole('dialog', { name: 'Rider for order S365-B90001' });
      expect(await within(dialog).findByText('Offline')).toBeInTheDocument();
      expect(within(dialog).getByText('On a delivery')).toBeInTheDocument();
      expect(within(dialog).getByRole('button', { name: 'Give to Kamran' })).toBeDisabled();
      expect(within(dialog).getByRole('button', { name: 'Give to Zain' })).toBeDisabled();
      await user.click(within(dialog).getByRole('button', { name: 'Give to Asif' }));

      await waitFor(() => expect(sent).toEqual({ riderId: 'rider-asif' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    });

    it('shows the rider of an order and offers to change them', async () => {
      const rider = { shop365Id: 'rider-asif', name: 'Asif', phone: '03001111111', stage: 'accepted' };
      mockApi(routes(superAdmin, [order({ status: 'preparing', deliveryMode: 'restaurant', rider })]));
      renderApp('/online-orders');

      const card = await screen.findByLabelText('Order S365-B90001');
      expect(within(card).getByText(/on the way to the shop/)).toHaveTextContent(
        'Rider Asif (03001111111), on the way to the shop',
      );
      expect(within(card).getByRole('button', { name: 'Change rider' })).toBeInTheDocument();
    });

    it('sends a packing order to the Shop365 riders after asking', async () => {
      let called = false;
      mockApi(
        routes(superAdmin, [order({ status: 'preparing', deliveryMode: 'restaurant' })], {
          'POST /api/online-orders/order-1/send-to-platform': () => {
            called = true;
            return ok({ order: order({ status: 'preparing' }) });
          },
        }),
      );
      const { user } = renderApp('/online-orders');
      const card = await screen.findByLabelText('Order S365-B90001');

      await user.click(within(card).getByRole('button', { name: 'Send to Shop365 riders' }));
      const dialog = await screen.findByRole('alertdialog');
      await user.click(within(dialog).getByRole('button', { name: 'Send' }));

      await waitFor(() => expect(called).toBe(true));
    });

    it('has no rider buttons before packing, and none to resend once Shop365 riders have it', async () => {
      mockApi(
        routes(superAdmin, [
          order(),
          order({ id: 'order-2', number: 'S365-B90002', status: 'preparing', deliveryMode: 'platform' }),
        ]),
      );
      renderApp('/online-orders');

      const newCard = await screen.findByLabelText('Order S365-B90001');
      expect(within(newCard).queryByRole('button', { name: 'Assign rider' })).not.toBeInTheDocument();
      const packing = screen.getByLabelText('Order S365-B90002');
      expect(within(packing).getByText('Shop365 riders will pick it up.')).toBeInTheDocument();
      expect(within(packing).getByRole('button', { name: 'Assign rider' })).toBeInTheDocument();
      expect(
        within(packing).queryByRole('button', { name: 'Send to Shop365 riders' }),
      ).not.toBeInTheDocument();
    });
  });

  it('warns about items that are not linked to a POS product', async () => {
    const unlinked = order({
      items: [{ ...order().items[0], productId: null, linked: false }],
    });
    mockApi(routes(superAdmin, [unlinked]));
    renderApp('/online-orders');

    expect(await screen.findByText(/One item is not linked to a POS product/)).toBeInTheDocument();
  });

  it('links a delivered order to its sale, or says why it is not a sale yet', async () => {
    const at = '2026-12-10T05:00:05.000Z';
    const sold = order({ status: 'delivered', sale: { id: 'sale-9', invoiceNo: 'INV-000009' } });
    const waiting = order({
      id: 'order-2',
      number: 'S365-B90002',
      status: 'delivered',
      sale: null,
      saleError: {
        code: 'ONLINE_ACCOUNT_INACTIVE',
        message: 'The money account for Cash on delivery is inactive. Choose another in Settings, Online store.',
        at,
      },
    });
    mockApi(routes(superAdmin, [sold, waiting]));
    renderApp('/online-orders');

    const soldCard = await screen.findByLabelText('Order S365-B90001');
    expect(within(soldCard).getByRole('link', { name: 'INV-000009' })).toHaveAttribute(
      'href',
      '/sales/sale-9',
    );
    const waitingCard = screen.getByLabelText('Order S365-B90002');
    expect(within(waitingCard).getByText(/Not a sale yet: The money account/)).toBeInTheDocument();
  });

  it('shows the link with a badge only to people who handle online orders', async () => {
    const onlineManager = { ...manager, permissions: permissionsWith(true) };
    mockApi(routes(onlineManager, [order()]));
    renderApp('/');

    const link = await screen.findByRole('link', { name: /Online orders/ });
    await waitFor(() => expect(link.closest('li')).toHaveTextContent('Online orders1'));
  });

  it('hides the link from a manager without the online store switch', async () => {
    mockApi(routes(manager, []));
    renderApp('/');

    await screen.findByRole('link', { name: /Dashboard/ });
    expect(screen.queryByRole('link', { name: /Online orders/ })).not.toBeInTheDocument();
  });
});
