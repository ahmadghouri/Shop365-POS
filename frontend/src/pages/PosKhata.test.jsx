import { screen, within } from '@testing-library/react';
import { mockApi, testUser } from '@/test/mock-api';
import {
  biscuits,
  catalogRoute,
  findSaleDone,
  lastBody,
  ok,
  onePage,
  printLastReceipt,
  signedInAs,
} from '@/test/pos-fixtures';
import { renderApp } from '@/test/render';

const routes = { ...signedInAs(testUser), ...catalogRoute([biscuits]) };

const aslam = {
  id: 'customer-1',
  name: 'Aslam',
  phone: '0300 1234567',
  address: '',
  notes: '',
  creditLimit: 100000,
  balance: 80000,
  isActive: true,
  createdAt: '2026-12-01T05:00:00.000Z',
};

/** Scans a "Box of 8" biscuits (Rs 400). */
async function scanBiscuits(user) {
  const search = await screen.findByRole('combobox', { name: 'Search products' });
  await user.type(search, '8964000000017{Enter}');
}

describe('POS khata', () => {
  it('puts part of the bill on a customer khata and prints their balance', async () => {
    const fetchMock = mockApi({
      ...routes,
      'GET /api/customers?limit=10&status=active': ok({
        customers: [aslam],
        pagination: onePage(1),
      }),
      'POST /api/sales': ok(
        {
          sale: {
            id: 'sale-1',
            invoiceNo: 'INV-000001',
            cashier: { id: testUser.id, name: testUser.name },
            items: [],
            subtotal: 40000,
            discount: 0,
            roundOff: 0,
            total: 40000,
            paymentMethod: 'cash',
            paymentReference: null,
            cashReceived: 25000,
            change: 0,
            status: 'completed',
            void: null,
            returns: [],
            customer: { id: aslam.id, name: aslam.name },
            creditAmount: 15000,
            customerBalance: 95000,
            createdAt: '2026-12-01T06:00:00.000Z',
          },
          stock: [{ productId: biscuits.id, shopQuantity: 8 }],
        },
        201,
      ),
    });
    const { user } = renderApp('/pos');

    await scanBiscuits(user);
    const checkout = screen.getByRole('form', { name: 'Checkout' });
    await user.click(within(checkout).getByRole('combobox', { name: 'Customer' }));
    // Esc in the open picker closes the picker, not the cart.
    await screen.findByRole('option', { name: /Aslam/ });
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    await user.click(within(checkout).getByRole('combobox', { name: 'Customer' }));
    await user.click(await screen.findByRole('option', { name: /Aslam/ }));

    const khata = within(checkout).getByLabelText('On khata');
    expect(within(checkout).getByText('Owes Rs 800 of a Rs 1,000 limit.')).toBeInTheDocument();
    await user.type(khata, '300');
    expect(within(checkout).getByText(/Only Rs 200 is left/)).toBeInTheDocument();
    expect(within(checkout).getByRole('button', { name: /Complete sale/ })).toBeDisabled();

    await user.clear(khata);
    await user.type(khata, '150');
    expect(within(checkout).getByText('Cash due').nextSibling).toHaveTextContent('Rs 250');
    await user.click(within(checkout).getByRole('button', { name: /Complete sale/ }));

    expect(lastBody(fetchMock, 'POST', '/api/sales')).toEqual({
      clientRequestId: expect.any(String),
      items: [{ productId: biscuits.id, unitId: 'unit-box', count: 1 }],
      discount: 0,
      cashReceived: 25000,
      expectedTotal: 40000,
      allowShortStock: true,
      customerId: aslam.id,
      creditAmount: 15000,
    });
    await findSaleDone();
    const receipt = await printLastReceipt(user);
    expect(within(receipt).getByText('Aslam')).toBeInTheDocument();
    expect(within(receipt).getByText('Khata balance').nextSibling).toHaveTextContent('950.00');
  });
});
