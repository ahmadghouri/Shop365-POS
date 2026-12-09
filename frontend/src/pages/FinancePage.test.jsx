import { screen, within } from '@testing-library/react';
import { mockApi, permissionsWith, testUser } from '@/test/mock-api';
import { manager, ok, signedInAs } from '@/test/pos-fixtures';
import { renderApp } from '@/test/render';

const RANGE = 'dateFrom=2026-11-01&dateTo=2026-11-30';

const cash = {
  id: 'account-cash',
  name: 'Cash in shop',
  type: 'cash',
  balance: 1_250_000,
  isActive: true,
};
const bank = { ...cash, id: 'account-bank', name: 'Meezan Bank', type: 'bank', balance: 300_000 };

const summary = {
  accounts: { total: 1_550_000, count: 2 },
  suppliers: {
    unpaid: 900_000,
    unpaidCount: 1,
    advance: 50_000,
    advanceCount: 1,
    unpaidSuppliers: [{ id: 'supplier-1', name: 'Rehman Traders', balance: 900_000 }],
    advanceSuppliers: [{ id: 'supplier-2', name: 'Fresh Farms', balance: -50_000 }],
  },
  supplierPayments: { amount: 400_000, count: 3 },
  expenses: {
    amount: 60_000,
    count: 2,
    byCategory: [
      { category: 'Office', amount: 40_000, count: 1 },
      { category: 'Staff', amount: 20_000, count: 1 },
    ],
  },
};

const routes = (user = manager) => ({
  ...signedInAs(user),
  'GET /api/money-accounts?status=active': ok({ accounts: [cash, bank] }),
  [`GET /api/finance/summary?${RANGE}`]: ok({ summary }),
});

describe('FinancePage', () => {
  it('shows the totals, account balances, supplier balances and expenses by category', async () => {
    mockApi(routes());
    renderApp(`/finance?${RANGE}`);

    const inAccounts = await screen.findByRole('group', { name: 'In accounts' });
    expect(await within(inAccounts).findByText('Rs 15,500')).toBeInTheDocument();
    expect(within(inAccounts).getByText('Active accounts: 2')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Unpaid to suppliers' })).toHaveTextContent(
      'Rs 9,000Suppliers: 1',
    );
    expect(screen.getByRole('group', { name: 'Advance with suppliers' })).toHaveTextContent(
      'Rs 500Suppliers: 1',
    );
    expect(screen.getByRole('group', { name: 'Paid to suppliers' })).toHaveTextContent(
      'Rs 4,000Payments: 3',
    );
    expect(screen.getByRole('group', { name: 'Expenses' })).toHaveTextContent('Rs 600Expenses: 2');

    const accounts = await screen.findByRole('table', { name: 'Account balances' });
    const bankRow = (await within(accounts).findByRole('link', { name: 'Meezan Bank' })).closest('tr');
    expect(within(bankRow).getByText('Rs 3,000')).toBeInTheDocument();

    const unpaid = screen.getByRole('table', { name: 'Unpaid to suppliers' });
    expect(within(unpaid).getByRole('link', { name: 'Rehman Traders' })).toHaveAttribute(
      'href',
      '/suppliers/supplier-1',
    );
    const advance = screen.getByRole('table', { name: 'Advance with suppliers' });
    expect(within(advance).getByText('Rs 500')).toBeInTheDocument();

    const byCategory = screen.getByRole('table', { name: 'Expenses by category' });
    expect(within(byCategory).getByRole('link', { name: 'Office' })).toHaveAttribute(
      'href',
      `/finance/expenses?${RANGE}&category=Office`,
    );
  });

  it('opens to a cashier given accounts, with supplier names as plain text', async () => {
    const cashier = { ...testUser, permissions: permissionsWith(false, { sell: true, accounts: true }) };
    mockApi(routes(cashier));
    renderApp(`/finance?${RANGE}`);

    const unpaid = await screen.findByRole('table', { name: 'Unpaid to suppliers' });
    expect(await within(unpaid).findByText('Rehman Traders')).toBeInTheDocument();
    expect(within(unpaid).queryByRole('link')).not.toBeInTheDocument();
  });
});
