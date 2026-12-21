import { screen, waitFor, within } from '@testing-library/react';
import { mockApi, testUser } from '@/test/mock-api';
import {
  apiError,
  catalogRoute,
  daal,
  lastBody,
  manager,
  ok,
  onePage,
  signedInAs,
  superAdmin,
} from '@/test/pos-fixtures';
import { renderApp } from '@/test/render';

const cashierRef = { id: testUser.id, name: testUser.name };
const managerRef = { id: manager.id, name: manager.name };

const writeOff = (values = {}) => ({
  id: 'wo-1',
  writeOffNumber: 'WO-000001',
  status: 'pending',
  items: [
    {
      productId: daal.id,
      productName: 'Daal Mash',
      unitType: 'weight',
      location: 'shop',
      quantity: 1000,
      reason: 'damage',
      batchId: null,
      expiryDate: null,
    },
  ],
  note: 'Bag torn',
  createdBy: cashierRef,
  reviewedBy: null,
  reviewedAt: null,
  reviewNote: '',
  createdAt: '2026-12-02T06:00:00.000Z',
  ...values,
});

const listRoute = (writeOffs, query = 'page=1') => ({
  [`GET /api/write-offs?${query}`]: ok({ writeOffs, pagination: onePage(writeOffs.length) }),
});
const pendingCount = (total) => ({
  'GET /api/write-offs?limit=1&toReview=true': ok({ writeOffs: [], pagination: onePage(total) }),
});

describe('WriteOffsPage', () => {
  it('lets a cashier send damaged stock for approval', async () => {
    const fetchMock = mockApi({
      ...signedInAs(testUser),
      ...catalogRoute(),
      ...listRoute([]),
      'POST /api/write-offs': ok({ writeOff: writeOff() }, 201),
    });
    const { user } = renderApp('/inventory/write-offs');

    await user.click(await screen.findByRole('button', { name: 'New write-off' }));
    const dialog = await screen.findByRole('dialog', { name: 'New write-off' });
    expect(
      within(dialog).getByText(/A manager or the owner approves it; until then the stock does not change/),
    ).toBeInTheDocument();
    const search = await within(dialog).findByRole('combobox', { name: 'Search products' });
    await user.type(search, '2000000000015{Enter}');
    await user.type(search, '2000000000015{Enter}');
    await user.type(within(dialog).getByLabelText('Note (optional)'), 'Bag torn');
    await user.click(within(dialog).getByRole('button', { name: 'Send for approval' }));

    expect(
      await screen.findByText(
        'WO-000001 is sent for approval. Stock changes once it is approved.',
      ),
    ).toBeInTheDocument();
    expect(lastBody(fetchMock, 'POST', '/api/write-offs')).toEqual({
      clientRequestId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      items: [{ productId: daal.id, location: 'shop', quantity: 1000, reason: 'damage' }],
      note: 'Bag torn',
    });
  });

  it('points damaged and expired goods to a supplier return, but not wastage', async () => {
    mockApi({ ...signedInAs(testUser), ...catalogRoute(), ...listRoute([]) });
    const { user } = renderApp('/inventory/write-offs');

    await user.click(await screen.findByRole('button', { name: 'New write-off' }));
    const dialog = await screen.findByRole('dialog', { name: 'New write-off' });
    const hint = /Will the supplier take these back or replace them\?/;
    expect(within(dialog).getByText(hint)).toHaveTextContent('record a supplier return');

    await user.click(within(dialog).getByRole('combobox', { name: 'Reason' }));
    await user.click(await screen.findByRole('option', { name: 'Dead / wastage' }));
    expect(within(dialog).queryByText(hint)).not.toBeInTheDocument();

    await user.click(within(dialog).getByRole('combobox', { name: 'Reason' }));
    await user.click(await screen.findByRole('option', { name: 'Expired' }));
    expect(within(dialog).getByText(hint)).toBeInTheDocument();
  });

  it('names the product that does not have enough stock', async () => {
    mockApi({
      ...signedInAs(testUser),
      ...catalogRoute(),
      ...listRoute([]),
      'POST /api/write-offs': apiError(409, 'INSUFFICIENT_STOCK', 'Not enough stock for some items', [
        { productId: daal.id, location: 'shop', requested: 500, available: 200 },
      ]),
    });
    const { user } = renderApp('/inventory/write-offs');

    await user.click(await screen.findByRole('button', { name: 'New write-off' }));
    const dialog = await screen.findByRole('dialog', { name: 'New write-off' });
    await user.type(
      await within(dialog).findByRole('combobox', { name: 'Search products' }),
      '2000000000015{Enter}',
    );
    await user.click(within(dialog).getByRole('button', { name: 'Send for approval' }));

    expect(
      await within(dialog).findByText(
        'Not enough stock for some items: Daal Mash (only 200 g in the shop).',
      ),
    ).toBeInTheDocument();
  });

  it('lists write-offs for management with who asked, the loss and the status', async () => {
    mockApi({
      ...signedInAs(manager),
      ...pendingCount(1),
      ...listRoute([
        writeOff(),
        writeOff({
          id: 'wo-2',
          writeOffNumber: 'WO-000002',
          status: 'approved',
          reviewedBy: managerRef,
          totalCost: 40_000,
        }),
      ]),
    });
    renderApp('/inventory/write-offs');

    const table = await screen.findByRole('table', { name: 'Write-offs' });
    const pending = within((await within(table).findByText('WO-000001')).closest('tr'));
    expect(pending.getByText('Jane Doe')).toBeInTheDocument();
    expect(pending.getByText('Damage')).toBeInTheDocument();
    expect(pending.getByText('Daal Mash 1 kg')).toBeInTheDocument();
    expect(pending.getByText('Waiting for approval')).toBeInTheDocument();
    expect(pending.getByText('-')).toBeInTheDocument();
    const approved = within(within(table).getByText('WO-000002').closest('tr'));
    expect(approved.getByText('Rs 400')).toBeInTheDocument();
    expect(approved.getByText('Approved')).toBeInTheDocument();

    // The sidebar counts what waits for approval.
    const navItem = screen.getByRole('link', { name: 'Write-offs' }).closest('li');
    await waitFor(() => expect(navItem).toHaveTextContent('Write-offs1'));
  });
});

describe('WriteOffDetailPage', () => {
  const detailRoute = (values) => ({
    'GET /api/write-offs/wo-1': ok({ writeOff: writeOff(values) }),
  });

  it("approves a cashier's write-off after confirming", async () => {
    const fetchMock = mockApi({
      ...signedInAs(manager),
      ...pendingCount(1),
      ...detailRoute(),
      'POST /api/write-offs/wo-1/approve': ok({
        writeOff: writeOff({ status: 'approved', reviewedBy: managerRef, totalCost: 40_000 }),
      }),
    });
    const { user } = renderApp('/inventory/write-offs/wo-1');

    expect(await screen.findByRole('heading', { level: 1, name: /WO-000001/ })).toBeInTheDocument();
    expect(screen.getByText('Bag torn')).toBeInTheDocument();
    expect(
      screen.getByText('The stock has not changed yet. It goes out when this write-off is approved.'),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Approve' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Approve WO-000001?' });
    await user.click(within(dialog).getByRole('button', { name: 'Approve and take out' }));

    expect(
      await screen.findByText('WO-000001 is approved and the stock is taken out.'),
    ).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith('/api/write-offs/wo-1/approve', expect.anything());
  });

  it('rejects only with a reason', async () => {
    const fetchMock = mockApi({
      ...signedInAs(manager),
      ...pendingCount(1),
      ...detailRoute(),
      'POST /api/write-offs/wo-1/reject': ok({
        writeOff: writeOff({ status: 'rejected', reviewedBy: managerRef, reviewNote: 'Still good' }),
      }),
    });
    const { user } = renderApp('/inventory/write-offs/wo-1');

    await user.click(await screen.findByRole('button', { name: 'Reject' }));
    const dialog = await screen.findByRole('dialog', { name: 'Reject WO-000001?' });
    await user.click(within(dialog).getByRole('button', { name: 'Reject' }));
    expect(
      await within(dialog).findByText('Give a reason, so the person who asked knows why.'),
    ).toBeInTheDocument();

    await user.type(within(dialog).getByLabelText('Reason'), 'Still good');
    await user.click(within(dialog).getByRole('button', { name: 'Reject' }));

    expect(
      await screen.findByText('WO-000001 was rejected. The stock did not change.'),
    ).toBeInTheDocument();
    expect(lastBody(fetchMock, 'POST', '/api/write-offs/wo-1/reject')).toEqual({
      note: 'Still good',
    });
  });

  it("never offers a manager approval of their own write-off, only cancelling it", async () => {
    mockApi({
      ...signedInAs(manager),
      ...pendingCount(1),
      ...detailRoute({ createdBy: managerRef }),
    });
    renderApp('/inventory/write-offs/wo-1');

    expect(await screen.findByRole('button', { name: 'Cancel request' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reject' })).not.toBeInTheDocument();
    expect(
      screen.getByText('Waiting for another manager or the owner to approve.'),
    ).toBeInTheDocument();
  });

  it('shows who rejected it and why, with no buttons', async () => {
    mockApi({
      ...signedInAs(testUser),
      ...detailRoute({ status: 'rejected', reviewedBy: managerRef, reviewNote: 'Still good' }),
    });
    renderApp('/inventory/write-offs/wo-1');

    expect(await screen.findByText('Still good')).toBeInTheDocument();
    expect(screen.getByText(/by Mona Manager/)).toBeInTheDocument();
    expect(screen.getByText('Rejected', { selector: 'dt' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancel request' })).not.toBeInTheDocument();
  });
});

describe('reversing a write-off', () => {
  const approved = (values) =>
    writeOff({
      status: 'approved',
      reviewedBy: managerRef,
      reviewedAt: '2026-12-02T07:00:00.000Z',
      totalCost: 40_000,
      items: [{ ...writeOff().items[0], unitCost: 40_000 }],
      ...values,
    });

  it('lets the owner put the stock back, with a reason', async () => {
    const fetchMock = mockApi({
      ...signedInAs(superAdmin),
      ...pendingCount(0),
      'GET /api/write-offs/wo-1': ok({ writeOff: approved() }),
      'POST /api/write-offs/wo-1/reverse': ok({ writeOff: approved({ status: 'reversed' }) }),
    });
    const { user } = renderApp('/inventory/write-offs/wo-1');

    await user.click(await screen.findByRole('button', { name: 'Reverse' }));
    const dialog = await screen.findByRole('dialog', { name: 'Reverse WO-000001?' });
    await user.click(within(dialog).getByRole('button', { name: 'Reverse and put back' }));
    expect(await within(dialog).findByText('Say why it is reversed.')).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Reason'), 'Wrong product');
    await user.click(within(dialog).getByRole('button', { name: 'Reverse and put back' }));

    expect(
      await screen.findByText('WO-000001 is reversed and the stock is back.'),
    ).toBeInTheDocument();
    expect(lastBody(fetchMock, 'POST', '/api/write-offs/wo-1/reverse')).toEqual({
      note: 'Wrong product',
    });
  });

  it('does not offer it to a manager', async () => {
    mockApi({
      ...signedInAs(manager),
      ...pendingCount(0),
      'GET /api/write-offs/wo-1': ok({ writeOff: approved() }),
    });
    renderApp('/inventory/write-offs/wo-1');

    expect(await screen.findByText('Bag torn')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reverse' })).not.toBeInTheDocument();
  });

  it('shows who reversed it and why, and no loss', async () => {
    mockApi({
      ...signedInAs(superAdmin),
      ...pendingCount(0),
      'GET /api/write-offs/wo-1': ok({
        writeOff: approved({
          status: 'reversed',
          reversedBy: { id: superAdmin.id, name: 'Olive Owner' },
          reversedAt: '2026-12-03T07:00:00.000Z',
          reverseNote: 'Wrong product',
        }),
      }),
    });
    renderApp('/inventory/write-offs/wo-1');

    expect(await screen.findByText('Wrong product')).toBeInTheDocument();
    expect(screen.getByText(/by Olive Owner/)).toBeInTheDocument();
    expect(screen.getByText('The stock is back and this no longer counts as a loss.')).toBeInTheDocument();
    expect(screen.queryByText('Loss at cost')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reverse' })).not.toBeInTheDocument();
  });

  it('marks an item approved without a cost', async () => {
    mockApi({
      ...signedInAs(superAdmin),
      ...pendingCount(0),
      'GET /api/write-offs/wo-1': ok({
        writeOff: approved({ totalCost: 0, items: [{ ...writeOff().items[0], unitCost: 0 }] }),
      }),
    });
    renderApp('/inventory/write-offs/wo-1');

    expect(await screen.findByText('No cost')).toBeInTheDocument();
    expect(screen.getByText(/the real loss is higher than shown/)).toBeInTheDocument();
  });
});

describe('write-offs elsewhere', () => {
  it('sends wastage from Adjust stock as a write-off for a manager', async () => {
    const fetchMock = mockApi({
      ...signedInAs(manager),
      ...pendingCount(0),
      'GET /api/products?page=1&status=active': ok({ products: [daal], pagination: onePage(1) }),
      'GET /api/categories?status=all': ok({ categories: [] }),
      'POST /api/write-offs': ok({ writeOff: writeOff({ writeOffNumber: 'WO-000003' }) }, 201),
    });
    const { user } = renderApp('/products');

    await user.click(await screen.findByRole('button', { name: 'Actions for Daal Mash' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Adjust stock' }));
    const dialog = await screen.findByRole('dialog', { name: 'Adjust stock: Daal Mash' });
    await user.click(within(dialog).getByRole('combobox', { name: 'Reason' }));
    await user.click(await screen.findByRole('option', { name: 'Wastage' }));
    expect(within(dialog).getByText(/goes to a manager or the owner as a/)).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Quantity to remove'), '0.5');
    await user.click(within(dialog).getByRole('button', { name: 'Send for approval' }));

    expect(
      await screen.findByText('WO-000003 is sent for approval. The stock changes once it is approved.'),
    ).toBeInTheDocument();
    expect(lastBody(fetchMock, 'POST', '/api/write-offs')).toEqual({
      clientRequestId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      items: [{ productId: daal.id, location: 'warehouse', quantity: 500, reason: 'wastage' }],
    });
  });

  it('opens the write-off form from the till header', async () => {
    mockApi({ ...signedInAs(testUser), ...catalogRoute() });
    const { user } = renderApp('/pos');

    await user.click(await screen.findByRole('button', { name: 'Damage / expired' }));

    expect(await screen.findByRole('dialog', { name: 'New write-off' })).toBeInTheDocument();
  });

  it("tells the owner theirs is approved at once", async () => {
    mockApi({ ...signedInAs(superAdmin), ...pendingCount(0), ...catalogRoute(), ...listRoute([]) });
    const { user } = renderApp('/inventory/write-offs');

    await user.click(await screen.findByRole('button', { name: 'New write-off' }));
    const dialog = await screen.findByRole('dialog', { name: 'New write-off' });

    expect(within(dialog).getByText(/As the owner, yours is approved at once/)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Write off stock' })).toBeInTheDocument();
  });
});
