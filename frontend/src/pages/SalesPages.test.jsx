import { screen, waitFor, within } from '@testing-library/react';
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
      regularPrice: null,
      lineTotal: 50000,
      returnedQuantity: 0,
      lineCost: 40000,
      costAdjustment: 0,
      costPending: 0,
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
      regularPrice: null,
      lineTotal: 40000,
      returnedQuantity: 0,
      lineCost: 32000,
      costAdjustment: 0,
      costPending: 0,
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
  costAdjustments: [],
  createdAt: '2026-12-01T06:00:00.000Z',
};

// Both lines sold before their stock arrived, at a cost of 0. Daal's 1 kg was settled at
// Rs 270/kg when the purchase came in; 2 of the 8 biscuits came back and 6 still wait.
const costedSale = {
  ...sale,
  items: [
    { ...sale.items[0], lineCost: 0, costAdjustment: 27000 },
    { ...sale.items[1], lineCost: 0, costPending: 6 },
  ],
  costAdjustments: [
    {
      id: 'cost-1',
      lineId: 'line-1',
      productName: daal.name,
      quantity: 1000,
      fromUnitCost: 0,
      toUnitCost: 27000,
      amount: 27000,
      kind: 'settled',
      source: { kind: 'purchase_order', label: 'PO-000007' },
      createdAt: '2026-12-02T06:00:00.000Z',
    },
    {
      id: 'cost-2',
      lineId: 'line-2',
      productName: biscuits.name,
      quantity: 1,
      fromUnitCost: 0,
      toUnitCost: 0,
      amount: 0,
      kind: 'closed',
      source: { kind: 'adjustment', label: 'Stock adjustment' },
      createdAt: '2026-12-03T06:00:00.000Z',
    },
    {
      id: 'cost-3',
      lineId: 'line-2',
      productName: biscuits.name,
      quantity: 1,
      fromUnitCost: 0,
      toUnitCost: 0,
      amount: 0,
      kind: 'cancelled',
      source: { kind: 'return', label: 'Return' },
      createdAt: '2026-12-04T06:00:00.000Z',
    },
  ],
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
  it("lists a cashier today's sales with a link to each one, and no date filter", async () => {
    mockApi({
      ...signedInAs(testUser),
      // The server keeps a cashier to today's sales, so no dates are sent.
      'GET /api/sales?page=1': ok({
        sales: [saleRow],
        pagination: onePage(1),
      }),
    });
    renderApp('/sales');

    const link = await screen.findByRole('link', { name: 'INV-000001' });
    expect(link).toHaveAttribute('href', '/sales/sale-1');
    expect(within(link.closest('tr')).getByText('Rs 900')).toBeInTheDocument();
    expect(
      screen.getByText('Your sales today. Open one to print its receipt again.'),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText('From')).not.toBeInTheDocument();
  });

  it('opens the sale with its items when any part of the row is clicked', async () => {
    mockApi({
      ...signedInAs(testUser),
      // The server keeps a cashier to today's sales, so no dates are sent.
      'GET /api/sales?page=1': ok({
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

  it('shows a cashier given voids and returns every sale, with the date filter', async () => {
    const cashier = { ...testUser, permissions: { ...testUser.permissions, voidsAndReturns: true } };
    mockApi({
      ...signedInAs(cashier),
      [`GET /api/sales?page=1&dateFrom=${today}&dateTo=${today}`]: ok({
        sales: [saleRow],
        pagination: onePage(1),
      }),
    });
    renderApp('/sales');

    expect(await screen.findByRole('link', { name: 'INV-000001' })).toBeInTheDocument();
    expect(
      screen.getByText('Every sale. Open one to reprint, void or take a return.'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('From')).toBeInTheDocument();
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

  it('opens a sale synced from an offline till by its slip number, and shows that number', async () => {
    const offlineNo = 'OFF-K7Q2-000001';
    mockApi({
      ...lookupRoutes,
      [`GET /api/sales?page=1&search=${offlineNo}`]: ok({
        sales: [{ ...saleRow, offlineNo }],
        pagination: onePage(1),
      }),
      'GET /api/sales/sale-1': ok({
        sale: { ...sale, offlineNo, syncedAt: '2026-12-01T07:00:00.000Z' },
      }),
    });
    const { user } = renderApp('/sales');

    const search = await screen.findByRole('searchbox', { name: 'Search sales' });
    await user.type(search, 'off-k7q2-000001{Enter}');

    expect(await screen.findByRole('table', { name: 'Sold items' })).toBeInTheDocument();
    expect(screen.getByText('Offline slip').nextSibling).toHaveTextContent(offlineNo);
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

describe('SalesPage day report', () => {
  const days = `dateFrom=${today}&dateTo=${today}`;
  const pageOf = (page, totalPages) => ({ page, limit: 100, total: totalPages * 100, totalPages });
  const dayRoutes = {
    [`GET /api/sales?page=1&${days}`]: ok({ sales: [saleRow], pagination: onePage(1) }),
    [`GET /api/reports/sales-summary?${days}`]: ok({
      summary: {
        saleCount: 2,
        grossSales: 200000,
        discounts: 5000,
        netSales: 195000,
        refunds: 15000,
        averageBasket: 97500,
      },
      byCashier: [{ cashier: { id: 'u1', name: 'Ali' }, saleCount: 2, netSales: 195000 }],
      byDay: [],
      byChannel: [
        { channel: 'till', saleCount: 2, netSales: 195000, refunds: 15000 },
        { channel: 'online', saleCount: 1, netSales: 70000, refunds: 0 },
      ],
      byPaymentMethod: [
        { method: 'cash', saleCount: 1, received: 95000, refunds: 15000, net: 80000 },
        { method: 'card', saleCount: 1, received: 100000, refunds: 0, net: 100000 },
      ],
    }),
    [`GET /api/void-items?page=1&limit=100&${days}`]: ok({
      // Newest first.
      voidItems: [
        {
          id: 'v2',
          kind: 'reduced',
          cashier: { id: 'u1', name: 'Ali' },
          productId: biscuits.id,
          productName: 'Biscuits',
          unitType: 'piece',
          unitId: null,
          unitLabel: null,
          quantity: 2,
          count: null,
          amount: 5000,
          voidedAt: '2026-12-17T10:30:00.000Z',
          invoiceNo: null,
        },
        {
          id: 'v1',
          kind: 'removed',
          cashier: { id: 'u1', name: 'Ali' },
          productId: daal.id,
          productName: 'Daal Mash',
          unitType: 'weight',
          unitId: null,
          unitLabel: null,
          quantity: 500,
          count: null,
          amount: 40000,
          voidedAt: '2026-12-17T09:30:00.000Z',
          invoiceNo: 'INV-000001',
        },
      ],
      byCashier: [{ cashier: { id: 'u1', name: 'Ali' }, count: 2, amount: 45000 }],
      pagination: onePage(2),
    }),
    // Newest first, over two pages; the slip lists them oldest first.
    [`GET /api/sales?page=1&limit=100&${days}`]: ok({
      sales: [
        { ...saleRow, id: 's3', invoiceNo: 'INV-000003', status: 'voided', total: 30000 },
        { ...saleRow, id: 's2', invoiceNo: 'INV-000002', paymentMethod: 'card', total: 100000 },
      ],
      pagination: pageOf(1, 2),
    }),
    [`GET /api/sales?page=2&limit=100&${days}`]: ok({
      sales: [{ ...saleRow, id: 's1', invoiceNo: 'INV-000001', total: 95000 }],
      pagination: pageOf(2, 2),
    }),
  };

  it('prints every bill of the day with the summary, payments and void items', async () => {
    const print = jest.spyOn(window, 'print').mockImplementation(() => {});
    mockApi({ ...signedInAs(manager), ...dayRoutes });
    const { user } = renderApp('/sales');

    await user.click(await screen.findByRole('button', { name: 'Print day report' }));

    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
    const printed = document.querySelector('.print-area');
    for (const text of [
      'Daily Sales Report',
      'Bills2',
      'DiscountsRs 50',
      'RefundsRs 150',
      'After refundsRs 1,800',
      'CashRs 800',
      'CardRs 1,000',
      'Shop365 online (1)Rs 700',
      'Ali (2)Rs 1,950',
      'All bills (3)',
      'INV-000003 VOIDRs 300',
      'Void items (2), taken off bills',
      'Daal MashRs 400',
      'Ali · 500 g · Item removed · sold as INV-000001',
      'BiscuitsRs 50',
      'Ali · 2 pcs · Quantity lowered · not sold',
      'Total void (2 items)Rs 450',
      'Ali (2)Rs 450',
      `Printed by:${manager.name}`,
    ]) {
      expect(printed).toHaveTextContent(text);
    }
    expect(printed.textContent.indexOf('INV-000001')).toBeLessThan(
      printed.textContent.indexOf('INV-000003'),
    );
    expect(printed.textContent.indexOf('Daal Mash')).toBeLessThan(
      printed.textContent.indexOf('Biscuits'),
    );
    print.mockRestore();
  });

  it('prints the X-Report with departments, payments and the drawer cash', async () => {
    const print = jest.spyOn(window, 'print').mockImplementation(() => {});
    const grocery = { name: 'GROCERY', gross: 9_238_300, discount: 32_971, net: 9_205_329 };
    mockApi({
      ...signedInAs(manager),
      ...dayRoutes,
      [`GET /api/reports/x-report?${days}`]: ok({
        departments: {
          sales: [grocery, { name: 'SHOP 365 MEAT', gross: 114_000, discount: 0, net: 114_000 }],
          refunds: [{ name: 'GROCERY', gross: 184_000, discount: 0, net: 184_000 }],
        },
        summary: {
          saleCount: 136,
          grossSales: 9_352_300,
          itemDiscounts: 25_500,
          billDiscounts: 7_471,
          roundOff: -29,
          netSales: 9_319_300,
          refunds: 184_000,
          returnsWithoutReceipt: 0,
          netTotal: 9_135_300,
        },
        payments: [
          { method: 'cash', net: 8_000_000 },
          { method: 'card', net: 1_000_000 },
        ],
        collected: 9_000_000,
        creditSales: 135_300,
        khataReceived: 50_000,
        earlierBillsVoided: 20_000,
        cashInDrawer: 8_030_000,
        voidItems: { count: 8, amount: 267_000 },
        online: { count: 3, amount: 288_000 },
      }),
    });
    const { user } = renderApp('/sales');

    await user.click(await screen.findByRole('button', { name: 'Print X-Report' }));

    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
    const printed = document.querySelector('.print-area');
    for (const text of [
      'X-Report',
      `Printed by:${manager.name}`,
      'GROCERY92,383.00329.7192,053.29',
      'SHOP 365 MEAT1,140.000.001,140.00',
      'Sale Totals:93,523.00329.7193,193.29',
      'Refund Totals:(1,840.00)0.00(1,840.00)',
      'Net-Totals:91,683.00329.7191,353.29',
      'Bill Discount:74.71',
      'Round Off:-0.29',
      'Cash Payments:80,000.00',
      'Credit Sale (khata):1,353.00',
      'Cash Receivings:500.00',
      'Earlier Bills Voided (cash):(200.00)',
      'Cash in Drawer:80,300.00',
      'Canceled (Void) Count:8',
      'Receipt Count:136',
      'Online Sale (3):2,880.00',
    ]) {
      expect(printed).toHaveTextContent(text);
    }
    print.mockRestore();
  });

  it('is not offered to a manager without reports', async () => {
    const noReports = { ...manager, permissions: { ...manager.permissions, reports: false } };
    mockApi({ ...signedInAs(noReports), ...dayRoutes });
    renderApp('/sales');

    expect(await screen.findByRole('link', { name: 'INV-000001' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Print/ })).not.toBeInTheDocument();
  });
});

describe('online sales', () => {
  const onlineRow = {
    ...saleRow,
    id: 'sale-9',
    invoiceNo: 'INV-000009',
    cashier: { id: superAdmin.id, name: 'Shop365 online' },
    paymentMethod: 'online',
    channel: 'online',
    onlineNumber: 'S365-B90001',
  };

  it('filters by channel and shows the Shop365 order number', async () => {
    const fetchMock = mockApi({
      ...signedInAs(manager),
      [`GET /api/sales?page=1&dateFrom=${today}&dateTo=${today}`]: ok({
        sales: [saleRow],
        pagination: onePage(1),
      }),
      [`GET /api/sales?page=1&dateFrom=${today}&dateTo=${today}&channel=online`]: ok({
        sales: [onlineRow],
        pagination: onePage(1),
      }),
    });
    const { user } = renderApp('/sales');

    await screen.findByRole('link', { name: 'INV-000001' });
    await user.click(screen.getByRole('combobox', { name: 'Filter by channel' }));
    await user.click(await screen.findByRole('option', { name: 'Online (Shop365)' }));

    const link = await screen.findByRole('link', { name: 'INV-000009' });
    const row = within(link.closest('tr'));
    expect(row.getByText('Online S365-B90001')).toBeInTheDocument();
    expect(row.getByText('Shop365')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('channel=online'),
      expect.anything(),
    );
  });

  it('shows the Shop365 order and money account, with no void or return', async () => {
    const onlineSale = {
      ...sale,
      id: 'sale-9',
      invoiceNo: 'INV-000009',
      cashier: onlineRow.cashier,
      paymentMethod: 'online',
      paymentReference: 'S365-B90001',
      cashReceived: 0,
      change: 0,
      channel: 'online',
      online: {
        orderId: 'order-1',
        number: 'S365-B90001',
        paymentMethod: 'cash_on_delivery',
        deliveryFee: 10000,
        accountId: 'acc-1',
        accountName: 'Shop365 online',
        otherItems: [{ title: 'Gift wrap', quantity: 2, lineTotal: 1000 }],
      },
    };
    mockApi({ ...signedInAs(superAdmin), 'GET /api/sales/sale-9': ok({ sale: onlineSale }) });
    renderApp('/sales/sale-9');

    // The receipt in the print area shows the order number too, instead of a cashier.
    const [order] = await screen.findAllByText('Shop365 order');
    expect(order.nextSibling).toHaveTextContent('S365-B90001');
    expect(screen.getByText('Payment').nextSibling).toHaveTextContent('Shop365, Cash on delivery');
    expect(screen.getByText('Money account').nextSibling).toHaveTextContent('Shop365 online');
    expect(screen.queryByText('Cashier')).not.toBeInTheDocument();
    expect(screen.getByText(/Gift wrap × 2/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Void sale' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Return items' })).not.toBeInTheDocument();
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
    // A reprint says so, and a sale without a customer names a walk-in one.
    const printed = document.querySelector('.print-area');
    expect(printed).toHaveTextContent('Walk in customerDuplicate');
    expect(within(printed).getByText('Amount due').nextSibling).toHaveTextContent(/^[\d,]+\.\d\d$/);
    // Nothing was on offer or discounted, so there is no saving to show.
    expect(screen.queryByText('Customer saved')).not.toBeInTheDocument();
    expect(document.querySelector('.print-area')).not.toHaveTextContent(/Offer:|You saved/);
  });

  const rowOf = (table, text) => within(within(table).getByText(text).closest('tr'));

  it('shows a manager the cost of each item, with nothing pending', async () => {
    mockApi({ ...signedInAs(manager), 'GET /api/sales/sale-1': ok({ sale }) });
    renderApp('/sales/sale-1');

    const table = await screen.findByRole('table', { name: 'Sold items' });
    expect(within(table).getByRole('columnheader', { name: 'Cost' })).toBeInTheDocument();
    expect(rowOf(table, daal.name).getByText('Rs 400')).toBeInTheDocument();
    expect(rowOf(table, `${biscuits.name} Box of 8`).getByText('Rs 320')).toBeInTheDocument();
    expect(screen.queryByText(/settled later|Cost pending/)).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Cost changes' })).not.toBeInTheDocument();
  });

  it('shows the owner costs settled later, what still waits, and every cost change', async () => {
    mockApi({ ...signedInAs(superAdmin), 'GET /api/sales/sale-1': ok({ sale: costedSale }) });
    renderApp('/sales/sale-1');

    const table = await screen.findByRole('table', { name: 'Sold items' });
    const daalCells = rowOf(table, daal.name);
    expect(daalCells.getByText('Rs 270')).toBeInTheDocument();
    expect(daalCells.getByText('(+Rs 270 settled later)')).toBeInTheDocument();
    const biscuitCells = rowOf(table, `${biscuits.name} Box of 8`);
    expect(biscuitCells.getByText('Rs 0')).toBeInTheDocument();
    expect(biscuitCells.getByText('Cost pending: 6 pcs')).toBeInTheDocument();

    expect(screen.getByRole('heading', { name: 'Cost changes' })).toBeInTheDocument();
    const changes = screen.getByRole('table', { name: 'Cost changes' });
    const settled = rowOf(changes, 'PO-000007');
    // The time is shown in the shop timezone, which applies once the settings load.
    expect(await settled.findByText('02-Dec-2026, 11:00 am')).toBeInTheDocument();
    for (const text of [
      daal.name,
      '1 kg',
      'Rs 0/kg → Rs 270/kg',
      '+Rs 270',
    ]) {
      expect(settled.getByText(text)).toBeInTheDocument();
    }
    expect(
      within(changes).getByText('Kept the cost (stock came back) · Stock adjustment'),
    ).toBeInTheDocument();
    expect(within(changes).getByText('Cancelled (returned or voided) · Return')).toBeInTheDocument();
  });

  it('never shows cost or its changes to a cashier', async () => {
    mockApi({ ...signedInAs(testUser), 'GET /api/sales/sale-1': ok({ sale: costedSale }) });
    renderApp('/sales/sale-1');

    const table = await screen.findByRole('table', { name: 'Sold items' });
    expect(within(table).queryByRole('columnheader', { name: 'Cost' })).not.toBeInTheDocument();
    expect(screen.queryByText(/settled later|Cost pending/)).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Cost changes' })).not.toBeInTheDocument();
  });

  it('shows what the customer saved on offers and the discount, also on the receipt', async () => {
    // Surf Excel's offer pack sold at Rs 470 instead of its regular Rs 500.
    const surfOffer = {
      ...sale.items[1],
      id: 'line-3',
      productId: 'product-surf',
      name: 'Surf Excel',
      unitId: 'unit-offer',
      unitLabel: 'Offer',
      barcode: '8961000000028',
      quantity: 1,
      unitPrice: 47000,
      regularPrice: 50000,
      lineTotal: 47000,
    };
    const offerSale = {
      ...sale,
      items: [...sale.items, surfOffer],
      subtotal: 137000,
      discount: 2000,
      total: 135000,
      cashReceived: 135000,
      change: 0,
    };
    mockApi({
      ...signedInAs(testUser),
      'GET /api/settings': ok({
        settings: { ...settings, receiptTerms: 'Exchange within 3 days\n\n Bring this receipt ' },
      }),
      'GET /api/sales/sale-1': ok({ sale: offerSale }),
    });
    renderApp('/sales/sale-1');

    expect((await screen.findByText('Customer saved')).nextSibling).toHaveTextContent('Rs 50');
    const printed = document.querySelector('.print-area');
    expect(within(printed).getAllByText(/^Offer:/).map((line) => line.textContent)).toEqual([
      'Offer: Rs 30 off',
    ]);
    expect(within(printed).getByText('You saved Rs 50')).toBeInTheDocument();
    const terms = await within(printed).findByText('Terms & Conditions');
    expect(
      within(terms.parentElement).getAllByRole('listitem', { hidden: true }).map((term) => term.textContent),
    ).toEqual(['Exchange within 3 days', 'Bring this receipt']);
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

  it('shows a return without a receipt as a cash refund, with nothing to print or void', async () => {
    const returnBill = {
      ...sale,
      invoiceNo: 'RFD-000001',
      items: sale.items.map((item) => ({ ...item, returnedQuantity: item.quantity })),
      cashReceived: 0,
      change: 0,
      status: 'return',
      returns: [
        {
          id: 'return-1',
          items: [
            { lineId: 'line-1', quantity: 1000, refund: 50000, restock: true },
            { lineId: 'line-2', quantity: 8, refund: 40000, restock: true },
          ],
          refundTotal: 90000,
          creditRefund: 0,
          reason: 'Returned without a receipt',
          createdBy: { id: manager.id, name: manager.name },
          createdAt: '2026-12-01T06:00:00.000Z',
        },
      ],
    };
    mockApi({ ...signedInAs(manager), 'GET /api/sales/sale-1': ok({ sale: returnBill }) });
    renderApp('/sales/sale-1');

    expect(await screen.findByRole('table', { name: 'Returned items' })).toBeInTheDocument();
    expect(screen.getByText('Return', { selector: '[data-slot=badge]' })).toBeInTheDocument();
    expect(screen.getByText(/Refund Rs 900 in cash/)).toBeInTheDocument();
    expect(screen.getByText('Refund').nextSibling).toHaveTextContent('Rs 900');
    for (const label of ['Payment', 'Cash received', 'Change']) {
      expect(screen.queryByText(label)).not.toBeInTheDocument();
    }
    for (const action of ['Print receipt', 'Void sale', 'Return items']) {
      expect(screen.queryByRole('button', { name: action })).not.toBeInTheDocument();
    }
  });
});
