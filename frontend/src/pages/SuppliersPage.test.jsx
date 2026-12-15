import { screen, waitFor, within } from '@testing-library/react';
import { mockApi } from '@/test/mock-api';
import { lastBody, manager, ok, onePage, signedInAs } from '@/test/pos-fixtures';
import { renderApp } from '@/test/render';

const karachiTraders = {
  id: 'supplier-1',
  name: 'Karachi Traders',
  phone: '0300 1111111',
  address: 'Jodia Bazar',
  notes: '',
  bankAccounts: [],
  isActive: true,
  openingBalance: 0,
  balance: 26000,
  createdAt: '2026-11-01T05:00:00.000Z',
};
const lahoreFoods = { ...karachiTraders, id: 'supplier-2', name: 'Lahore Foods', balance: 0 };
const multanRice = { ...karachiTraders, id: 'supplier-3', name: 'Multan Rice', balance: -5000 };

const listResponse = (suppliers) => ok({ suppliers, pagination: onePage(suppliers.length) });

const routes = {
  ...signedInAs(manager),
  'GET /api/suppliers?page=1&status=active': listResponse([karachiTraders, lahoreFoods, multanRice]),
};

async function findSupplierRows() {
  const table = await screen.findByRole('table', { name: 'Suppliers' });
  await within(table).findByText('Lahore Foods');
}

describe('SuppliersPage', () => {
  it('lists suppliers with their balance and a link to each one', async () => {
    mockApi(routes);
    renderApp('/suppliers');

    await findSupplierRows();
    const link = screen.getByRole('link', { name: 'Karachi Traders' });
    expect(link).toHaveAttribute('href', '/suppliers/supplier-1');
    const row = link.closest('tr');
    expect(within(row).getByText('Unpaid')).toBeInTheDocument();
    expect(within(row).getByText('Rs 260')).toBeInTheDocument();
    expect(within(row).getByText('0300 1111111')).toBeInTheDocument();
    expect(within(row).getByText('Active')).toBeInTheDocument();
    const lahoreRow = screen.getByRole('link', { name: 'Lahore Foods' }).closest('tr');
    expect(within(lahoreRow).getByText('Paid up')).toBeInTheDocument();
    const multanRow = screen.getByRole('link', { name: 'Multan Rice' }).closest('tr');
    expect(within(multanRow).getByText('Advance')).toBeInTheDocument();
    expect(within(multanRow).getByText('Rs 50')).toBeInTheDocument();
  });

  it('opens a supplier when any part of its row is clicked', async () => {
    mockApi({ ...routes, 'GET /api/suppliers/supplier-1': ok({ supplier: karachiTraders }) });
    const { user } = renderApp('/suppliers');

    await findSupplierRows();
    await user.click(screen.getByText('Rs 260'));

    expect(await screen.findByRole('heading', { name: /^Karachi Traders/ })).toBeInTheDocument();
  });

  it('adds a supplier with an opening balance and a bank account', async () => {
    const fetchMock = mockApi({
      ...routes,
      'POST /api/suppliers': ok({ supplier: { ...lahoreFoods, balance: 125050 } }, 201),
    });
    const { user } = renderApp('/suppliers');

    await user.click(await screen.findByRole('button', { name: 'New supplier' }));
    const dialog = await screen.findByRole('dialog', { name: 'New supplier' });
    await user.type(within(dialog).getByLabelText('Name'), 'Lahore Foods');
    await user.type(within(dialog).getByLabelText('Phone'), '0321 2222222');
    expect(within(dialog).getByRole('combobox', { name: 'Opening balance' })).toHaveTextContent(
      'We owe them (unpaid)',
    );
    const openingAmount = within(dialog).getByLabelText('Opening amount');
    await user.clear(openingAmount);
    await user.type(openingAmount, '1250.50');
    await user.click(within(dialog).getByRole('button', { name: 'Add bank account' }));
    const bank = within(dialog).getByRole('group', { name: 'Bank account 1' });
    await user.type(within(bank).getByLabelText('Bank or wallet'), 'Meezan');
    await user.type(within(bank).getByLabelText('Account title'), 'Lahore Foods');
    await user.type(within(bank).getByLabelText('Account number or IBAN'), '0101-55');
    await user.click(within(dialog).getByRole('button', { name: 'Add supplier' }));

    expect(await screen.findByText('Lahore Foods was added.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(lastBody(fetchMock, 'POST', '/api/suppliers')).toEqual({
      name: 'Lahore Foods',
      phone: '0321 2222222',
      address: '',
      notes: '',
      bankAccounts: [{ bankName: 'Meezan', accountTitle: 'Lahore Foods', accountNumber: '0101-55' }],
      openingBalance: 125050,
    });
  });

  it('adds a supplier we already paid in advance', async () => {
    const fetchMock = mockApi({
      ...routes,
      'POST /api/suppliers': ok({ supplier: { ...multanRice, openingBalance: -30000 } }, 201),
    });
    const { user } = renderApp('/suppliers');

    await user.click(await screen.findByRole('button', { name: 'New supplier' }));
    const dialog = await screen.findByRole('dialog', { name: 'New supplier' });
    await user.type(within(dialog).getByLabelText('Name'), 'Multan Rice');
    await user.click(within(dialog).getByRole('combobox', { name: 'Opening balance' }));
    await user.click(await screen.findByRole('option', { name: 'We paid them in advance (advance)' }));
    const openingAmount = within(dialog).getByLabelText('Opening amount');
    expect(openingAmount).toHaveAccessibleDescription(
      'What you paid them ahead. Their next deliveries use it up.',
    );
    await user.clear(openingAmount);
    await user.type(openingAmount, '300');
    await user.click(within(dialog).getByRole('button', { name: 'Add supplier' }));

    expect(await screen.findByText('Multan Rice was added.')).toBeInTheDocument();
    expect(lastBody(fetchMock, 'POST', '/api/suppliers')).toMatchObject({
      name: 'Multan Rice',
      openingBalance: -30000,
    });
  });

  it('shows only the suppliers we have not paid in full', async () => {
    const fetchMock = mockApi({
      ...routes,
      'GET /api/suppliers?page=1&status=active&balance=unpaid': listResponse([karachiTraders]),
    });
    const { user } = renderApp('/suppliers');

    await findSupplierRows();
    await user.click(screen.getByRole('combobox', { name: 'Filter by balance' }));
    await user.click(await screen.findByRole('option', { name: 'Unpaid' }));

    await waitFor(() => expect(screen.queryByText('Lahore Foods')).not.toBeInTheDocument());
    expect(screen.getByRole('link', { name: 'Karachi Traders' })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/suppliers?page=1&status=active&balance=unpaid',
      expect.anything(),
    );
  });
});
