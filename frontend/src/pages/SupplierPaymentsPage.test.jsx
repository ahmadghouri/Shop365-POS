import { screen, within } from '@testing-library/react';
import { formatDateTime } from '@/lib/format';
import { mockApi, permissionsWith, testUser } from '@/test/mock-api';
import { manager, ok, onePage, settings, signedInAs } from '@/test/pos-fixtures';
import { renderApp } from '@/test/render';

const RANGE = 'dateFrom=2026-12-01&dateTo=2026-12-09';

const karachiTraders = { id: 'supplier-1', name: 'Karachi Traders', isActive: true, balance: 0 };
const lahoreFoods = { ...karachiTraders, id: 'supplier-2', name: 'Lahore Foods' };

const cash = {
  id: 'account-cash',
  name: 'Cash in shop',
  type: 'cash',
  bankName: '',
  accountTitle: '',
  accountNumber: '',
  openingBalance: 0,
  balance: 500_000,
  isActive: true,
  createdAt: '2026-11-01T05:00:00.000Z',
};
const bank = { ...cash, id: 'account-bank', name: 'Meezan Bank', type: 'bank', balance: 9_000_000 };

const bankPayment = {
  id: 'payment-2',
  paymentNumber: 'PAY-000002',
  supplierId: karachiTraders.id,
  supplier: { id: karachiTraders.id, name: karachiTraders.name },
  amount: 250_000,
  account: { id: bank.id, name: bank.name, type: 'bank' },
  method: 'bank',
  paidAt: '2026-12-02T07:30:00.000Z',
  paidTo: 'HBL, Karachi Traders, 0042-7900',
  reference: 'TXN-77',
  purchaseOrder: { id: 'po-1', poNumber: 'PO-000001' },
  attachments: [{ id: 'photo-1', contentType: 'image/webp' }],
  note: '',
  status: 'completed',
  voidedAt: null,
  voidReason: null,
  createdBy: { id: manager.id, name: manager.name },
  createdAt: '2026-12-02T07:30:00.000Z',
};
// Made before money accounts: no account, cash.
const oldPayment = {
  ...bankPayment,
  id: 'payment-1',
  paymentNumber: 'PAY-000001',
  supplierId: lahoreFoods.id,
  supplier: { id: lahoreFoods.id, name: lahoreFoods.name },
  amount: 10_000,
  account: null,
  method: 'cash',
  paidAt: '2026-12-01T05:00:00.000Z',
  paidTo: '',
  reference: '',
  purchaseOrder: null,
  attachments: [],
};

const paymentsResponse = (payments) => ok({ payments, pagination: onePage(payments.length) });

const routes = {
  ...signedInAs(manager),
  'GET /api/suppliers?limit=100&status=all': ok({ suppliers: [karachiTraders, lahoreFoods] }),
  'GET /api/money-accounts?status=all': ok({ accounts: [bank, cash] }),
  [`GET /api/supplier-payments?${RANGE}&page=1`]: paymentsResponse([bankPayment, oldPayment]),
};

beforeEach(() => {
  URL.createObjectURL = jest.fn(() => 'blob:photo');
  URL.revokeObjectURL = jest.fn();
});

describe('SupplierPaymentsPage', () => {
  it('lists every supplier payment with where the money came from and went', async () => {
    mockApi(routes);
    renderApp(`/finance/payments?${RANGE}`);

    expect(await screen.findByRole('heading', { name: 'Supplier payments' })).toBeInTheDocument();
    const table = await screen.findByRole('table', { name: 'Supplier payments' });
    const row = (await within(table).findByText('PAY-000002')).closest('tr');
    expect(within(row).getByText(formatDateTime(bankPayment.paidAt, settings.timezone)))
      .toBeInTheDocument();
    expect(within(row).getByRole('link', { name: 'Karachi Traders' })).toHaveAttribute(
      'href',
      '/suppliers/supplier-1',
    );
    expect(within(row).getByText('Rs 2,500')).toBeInTheDocument();
    expect(within(row).getByText('Meezan Bank')).toBeInTheDocument();
    expect(within(row).getByText('HBL, Karachi Traders, 0042-7900')).toBeInTheDocument();
    expect(within(row).getByText('TXN-77')).toBeInTheDocument();
    expect(within(row).getByRole('link', { name: 'PO-000001' })).toHaveAttribute(
      'href',
      '/purchase-orders/po-1',
    );
    expect(within(row).getByRole('button', { name: 'Open photo 1' })).toBeInTheDocument();

    const oldRow = within(table).getByText('PAY-000001').closest('tr');
    expect(within(oldRow).getByText('Cash')).toBeInTheDocument();
    expect(within(oldRow).queryByRole('button', { name: /Open photo/ })).not.toBeInTheDocument();
  });

  it('filters by supplier, account and dates', async () => {
    const bySupplier = `supplierId=supplier-1&${RANGE}&page=1`;
    const byAccount = `supplierId=supplier-1&accountId=account-bank&${RANGE}&page=1`;
    const byDates =
      'supplierId=supplier-1&accountId=account-bank&dateFrom=2026-12-05&dateTo=2026-12-09&page=1';
    const fetchMock = mockApi({
      ...routes,
      [`GET /api/supplier-payments?${bySupplier}`]: paymentsResponse([bankPayment]),
      [`GET /api/supplier-payments?${byAccount}`]: paymentsResponse([bankPayment]),
      [`GET /api/supplier-payments?${byDates}`]: paymentsResponse([]),
    });
    const { user } = renderApp(`/finance/payments?${RANGE}`);

    const table = await screen.findByRole('table', { name: 'Supplier payments' });
    await within(table).findByText('PAY-000001');
    await user.click(screen.getByRole('combobox', { name: 'Filter by supplier' }));
    await user.click(await screen.findByRole('option', { name: 'Karachi Traders' }));
    await user.click(screen.getByRole('combobox', { name: 'Filter by account' }));
    await user.click(await screen.findByRole('option', { name: 'Meezan Bank (Bank, Rs 90,000)' }));
    await user.click(screen.getByLabelText('From'));
    await user.click(screen.getByRole('button', { name: /December 5th, 2026/ }));

    expect(await screen.findByText('No supplier payments match your filters.')).toBeInTheDocument();
    for (const query of [bySupplier, byAccount, byDates]) {
      expect(fetchMock).toHaveBeenCalledWith(`/api/supplier-payments?${query}`, expect.anything());
    }
  });

  it('opens to a cashier who pays suppliers, but not to one who only sells', async () => {
    const cashier = (permissions) => ({
      ...testUser,
      permissions: permissionsWith(false, { sell: true, ...permissions }),
    });
    mockApi({ ...routes, ...signedInAs(cashier({ supplierPayments: true })) });
    const { unmount } = renderApp(`/finance/payments?${RANGE}`);
    expect(await screen.findByRole('table', { name: 'Supplier payments' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Supplier payments' })).toHaveAttribute(
      'href',
      '/finance/payments',
    );
    unmount();

    mockApi({ ...routes, ...signedInAs(cashier({})) });
    renderApp(`/finance/payments?${RANGE}`);
    expect(
      await screen.findByRole('heading', { name: `Welcome, ${testUser.name}` }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Supplier payments' })).not.toBeInTheDocument();
  });

  it('shows a cashier who only keeps the accounts no supplier or order links', async () => {
    const accountsOnly = {
      ...testUser,
      permissions: permissionsWith(false, { sell: true, accounts: true }),
    };
    const fetchMock = mockApi({ ...routes, ...signedInAs(accountsOnly) });
    renderApp(`/finance/payments?${RANGE}`);

    const table = await screen.findByRole('table', { name: 'Supplier payments' });
    const row = (await within(table).findByText('PAY-000002')).closest('tr');
    expect(within(row).getByText('Karachi Traders')).toBeInTheDocument();
    expect(within(row).getByText('PO-000001')).toBeInTheDocument();
    expect(within(row).queryByRole('link')).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Filter by supplier' })).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalledWith(
      expect.stringMatching(/^\/api\/suppliers/),
      expect.anything(),
    );
  });
});

describe('MoneyAccountPage supplier payment rows', () => {
  it('links a payment and its reversal to the supplier', async () => {
    const ref = { kind: 'supplier_payment', id: 'supplier-1', label: 'PAY-000002 (Karachi Traders)' };
    const entry = {
      id: 'entry-1',
      entryNumber: null,
      accountId: bank.id,
      type: 'supplier_payment',
      amount: -250_000,
      occurredAt: '2026-12-02T07:30:00.000Z',
      note: '',
      ref,
      attachments: [],
      status: 'completed',
      voidedAt: null,
      voidReason: null,
      createdBy: { id: manager.id, name: manager.name },
      createdAt: '2026-12-02T07:30:00.000Z',
      balance: 8_750_000,
    };
    const reversal = {
      ...entry,
      id: 'entry-2',
      type: 'reversal',
      amount: 250_000,
      note: 'Paid twice',
      balance: 9_000_000,
    };
    mockApi({
      ...signedInAs(manager),
      [`GET /api/money-accounts/account-bank/entries?${RANGE}&page=1`]: ok({
        account: bank,
        openingBalance: 9_000_000,
        entries: [entry, reversal],
        closingBalance: 9_000_000,
        pagination: onePage(2),
      }),
    });
    renderApp(`/finance/accounts/account-bank?${RANGE}`);

    const ledger = await screen.findByRole('table', { name: 'Ledger' });
    const links = within(ledger).getAllByRole('link', { name: 'PAY-000002 (Karachi Traders)' });
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/suppliers/supplier-1',
      '/suppliers/supplier-1',
    ]);
    expect(within(links[0].closest('tr')).getByText('Supplier payment')).toBeInTheDocument();
    expect(within(links[1].closest('tr')).getByText('Paid twice')).toBeInTheDocument();
  });
});
