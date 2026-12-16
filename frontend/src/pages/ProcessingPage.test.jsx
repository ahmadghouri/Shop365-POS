import { screen, within } from '@testing-library/react';
import { mockApi } from '@/test/mock-api';
import {
  catalogRoute,
  daal,
  lastBody,
  manager,
  ok,
  onePage,
  signedInAs,
} from '@/test/pos-fixtures';
import { renderApp } from '@/test/render';

const PAGE = '/inventory/processing';
const LIST = 'GET /api/inventory/processing?page=1';
const CREATED_AT = '2026-12-01T05:00:00.000Z';
const managerRef = { id: manager.id, name: manager.name };
const chana = { ...daal, id: 'product-chana', name: 'Chana Daal', units: [] };
const besan = { ...daal, id: 'product-besan', name: 'Besan', salePrice: 30_000, units: [] };
const dalchini = { ...daal, id: 'product-dalchini', name: 'Dalchini', units: [] };
const elaichi = { ...daal, id: 'product-elaichi', name: 'Elaichi', units: [] };
// Per kg of garam masala: 300 g dalchini and 200 g elaichi.
const masala = {
  ...daal,
  id: 'product-masala',
  name: 'Garam Masala',
  units: [],
  processingRecipe: [
    { productId: dalchini.id, quantity: 300 },
    { productId: elaichi.id, quantity: 200 },
  ],
};
const cash = { id: 'account-cash', name: 'Cash in shop', type: 'cash', balance: 1_250_000 };

const atMill = {
  id: 'processing-1',
  processingNumber: 'PRC-000001',
  status: 'in_process',
  fromLocation: 'warehouse',
  inputs: [
    {
      productId: chana.id,
      productName: chana.name,
      unitType: 'weight',
      quantity: 10_000,
      unitCost: 20_000,
    },
  ],
  inputValue: 200_000,
  output: { productId: besan.id, productName: besan.name, unitType: 'weight' },
  processor: 'Rehman Mill',
  note: '',
  createdBy: managerRef,
  createdAt: CREATED_AT,
  received: null,
  cancelled: null,
};
const receivedOrder = {
  ...atMill,
  id: 'processing-2',
  processingNumber: 'PRC-000002',
  status: 'received',
  received: {
    quantity: 9_500,
    toLocation: 'warehouse',
    kaat: 500,
    expiryDate: null,
    processingCost: 30_000,
    unitCost: 24_211,
    account: null,
    salePrice: null,
    note: '',
    receivedBy: managerRef,
    receivedAt: CREATED_AT,
  },
};

function openPage(user, orders = [atMill, receivedOrder], extraRoutes = {}) {
  return mockApi({
    ...signedInAs(user),
    ...catalogRoute([chana, besan, dalchini, elaichi, masala]),
    [LIST]: ok({ processingOrders: orders, pagination: onePage(orders.length) }),
    'GET /api/money-accounts?status=active': ok({ accounts: [cash] }),
    ...extraRoutes,
  });
}

async function newProcessingFor(user, name) {
  await user.click(await screen.findByRole('button', { name: 'New processing' }));
  const dialog = await screen.findByRole('dialog', { name: 'New processing' });
  await user.type(within(dialog).getByPlaceholderText('Search the product to make'), name);
  await user.click(await within(dialog).findByRole('option', { name: new RegExp(name) }));
  return dialog;
}

async function openReceive(user) {
  await user.click(await screen.findByRole('button', { name: 'Receive PRC-000001' }));
  return screen.findByRole('dialog', { name: 'Receive PRC-000001' });
}

describe('ProcessingPage', () => {
  it('lists what was sent, what came back, the kaat and the cost', async () => {
    openPage(manager);
    renderApp(PAGE);

    const open = (await screen.findByText('PRC-000001')).closest('tr');
    expect(within(open).getByText('At processing')).toBeInTheDocument();
    expect(within(open).getByText('Chana Daal 10 kg')).toBeInTheDocument();
    const done = screen.getByText('PRC-000002').closest('tr');
    expect(within(done).getByText('Besan 9.5 kg')).toBeInTheDocument();
    expect(within(done).getByText('500 g (5%)')).toBeInTheDocument();
    expect(within(done).getByText('Rs 2,000')).toBeInTheDocument();
    expect(within(done).getByText('Rs 242.11/kg')).toBeInTheDocument();
    expect(within(done).queryByRole('button', { name: /Receive/ })).not.toBeInTheDocument();
  });

  it('hides the cost columns without the reports permission', async () => {
    const noReports = { ...manager, permissions: { ...manager.permissions, reports: false } };
    openPage(noReports);
    renderApp(PAGE);

    expect(await screen.findByText('PRC-000002')).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Value sent' })).not.toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'New cost' })).not.toBeInTheDocument();
  });

  it('sends items from the warehouse to be made into another product', async () => {
    const fetchMock = openPage(manager, [], {
      'POST /api/inventory/processing': ok({ processingOrder: atMill }, 201),
    });
    const { user } = renderApp(PAGE);

    await user.click(await screen.findByRole('button', { name: 'New processing' }));
    const dialog = await screen.findByRole('dialog', { name: 'New processing' });
    await user.type(within(dialog).getByPlaceholderText('Search the product to make'), 'Besan');
    await user.click(await within(dialog).findByRole('option', { name: /Besan/ }));
    expect(within(dialog).getByRole('tab', { name: 'One item' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await user.type(
      within(dialog).getByPlaceholderText('Scan a barcode or search products to add'),
      'Chana',
    );
    await user.click(await within(dialog).findByRole('option', { name: /Chana Daal/ }));
    await user.type(within(dialog).getByLabelText('Quantity of Chana Daal'), '10');
    expect(within(dialog).getByText('Total 10 kg')).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Mill or processed by (optional)'), 'Rehman Mill');
    // One item asks only what goes; what came back is typed on Receive.
    expect(within(dialog).queryByLabelText('Quantity to make')).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('checkbox')).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Send for processing' }));

    expect(await screen.findByText('PRC-000001 was sent for processing.')).toBeInTheDocument();
    expect(lastBody(fetchMock, 'POST', '/api/inventory/processing')).toEqual({
      clientRequestId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      fromLocation: 'warehouse',
      inputs: [{ productId: chana.id, quantity: 10_000 }],
      outputProductId: besan.id,
      kind: 'single',
      processor: 'Rehman Mill',
    });
  });

  it('sends one product as one item, and asks for Mix to send more', async () => {
    openPage(manager, []);
    const { user } = renderApp(PAGE);

    const dialog = await newProcessingFor(user, 'Besan');
    const search = within(dialog).getByPlaceholderText('Scan a barcode or search products to add');
    await user.type(search, 'Chana');
    await user.click(await within(dialog).findByRole('option', { name: /Chana Daal/ }));
    await user.type(search, 'Dalchini');
    await user.click(await within(dialog).findByRole('option', { name: /Dalchini/ }));

    expect(
      await screen.findByText('One item sends one product. Choose Mix of items to send more.'),
    ).toBeInTheDocument();
    expect(within(dialog).queryByLabelText('Quantity of Dalchini')).not.toBeInTheDocument();
  });

  it('does not limit a mix counted in pieces, and keeps listed items when switching to a mix', async () => {
    const soap = { ...daal, id: 'product-soap', name: 'Soap', unitType: 'piece', units: [] };
    const giftPack = {
      ...daal,
      id: 'product-gift',
      name: 'Gift Pack',
      unitType: 'piece',
      units: [],
      processingRecipe: [{ productId: soap.id, quantity: 3 }],
    };
    const fetchMock = openPage(manager, [], {
      ...catalogRoute([chana, soap, giftPack]),
      'POST /api/inventory/processing': ok({ processingOrder: atMill }, 201),
    });
    const { user } = renderApp(PAGE);

    // A recipe of one item stays on One item and fills nothing.
    const dialog = await newProcessingFor(user, 'Gift Pack');
    const search = within(dialog).getByPlaceholderText('Scan a barcode or search products to add');
    await user.type(search, 'Chana');
    await user.click(await within(dialog).findByRole('option', { name: /Chana Daal/ }));
    await user.type(within(dialog).getByLabelText('Quantity of Chana Daal'), '1');

    await user.click(within(dialog).getByRole('tab', { name: 'Mix of items' }));
    expect(within(dialog).getByLabelText('Quantity of Chana Daal')).toHaveValue('1');
    expect(within(dialog).queryByLabelText('Quantity of Soap')).not.toBeInTheDocument();

    await user.type(search, 'Soap');
    await user.click(await within(dialog).findByRole('option', { name: /Soap/ }));
    await user.type(within(dialog).getByLabelText('Quantity of Soap'), '3');
    await user.type(within(dialog).getByLabelText('Quantity to make'), '1');
    // The recipe sets its own item; the daal added by hand stays.
    expect(within(dialog).getByLabelText('Quantity of Chana Daal')).toHaveValue('1');
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Send for processing' }));

    expect(await screen.findByText('PRC-000001 was sent for processing.')).toBeInTheDocument();
    expect(lastBody(fetchMock, 'POST', '/api/inventory/processing')).toMatchObject({
      kind: 'mix',
      plannedQuantity: 1,
    });
  });

  it('keeps the items of a mix within the quantity to make', async () => {
    const fetchMock = openPage(manager, [], {
      'POST /api/inventory/processing': ok({ processingOrder: atMill }, 201),
    });
    const { user } = renderApp(PAGE);

    // A recipe of several items opens as a mix.
    const dialog = await newProcessingFor(user, 'Garam Masala');
    expect(within(dialog).getByRole('tab', { name: 'Mix of items' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    const toMake = within(dialog).getByLabelText('Quantity to make');
    await user.clear(toMake);
    await user.type(toMake, '2.5');
    expect(within(dialog).getByText('Items 1.25 kg of the 2.5 kg to make.')).toBeInTheDocument();

    const dalchiniQuantity = within(dialog).getByLabelText('Quantity of Dalchini');
    await user.clear(dalchiniQuantity);
    await user.type(dalchiniQuantity, '2100');
    expect(within(dialog).getByRole('alert')).toHaveTextContent(
      'The items come to 2.6 kg, more than the 2.5 kg to make. Lower them.',
    );
    await user.click(within(dialog).getByRole('button', { name: 'Send for processing' }));
    expect(
      await within(dialog).findByText(
        'The items add up to more than the quantity to make. Lower them.',
      ),
    ).toBeInTheDocument();
    expect(lastBody(fetchMock, 'POST', '/api/inventory/processing')).toBeUndefined();

    await user.clear(dalchiniQuantity);
    await user.type(dalchiniQuantity, '2000');
    await user.click(within(dialog).getByRole('button', { name: 'Send for processing' }));
    expect(await screen.findByText('PRC-000001 was sent for processing.')).toBeInTheDocument();
    expect(lastBody(fetchMock, 'POST', '/api/inventory/processing')).toMatchObject({
      kind: 'mix',
      plannedQuantity: 2500,
      inputs: [
        { productId: dalchini.id, quantity: 2000 },
        { productId: elaichi.id, quantity: 500 },
      ],
    });
  });

  it('fills the items from the saved recipe for the quantity to make, and keeps them editable', async () => {
    const fetchMock = openPage(manager, [], {
      'POST /api/inventory/processing': ok({ processingOrder: atMill }, 201),
    });
    const { user } = renderApp(PAGE);

    const dialog = await newProcessingFor(user, 'Garam Masala');
    const toMake = within(dialog).getByLabelText('Quantity to make');
    expect(toMake).toHaveValue('1');
    expect(within(dialog).getByLabelText('Quantity of Dalchini')).toHaveValue('300');
    expect(within(dialog).getByText('Total 500 g')).toBeInTheDocument();

    await user.clear(toMake);
    await user.type(toMake, '2.5');
    expect(within(dialog).getByLabelText('Quantity of Dalchini')).toHaveValue('750');
    expect(within(dialog).getByLabelText('Quantity of Elaichi')).toHaveValue('500');
    await user.clear(within(dialog).getByLabelText('Quantity of Elaichi'));
    await user.type(within(dialog).getByLabelText('Quantity of Elaichi'), '600');
    expect(within(dialog).getByText('Total 1.35 kg')).toBeInTheDocument();
    expect(
      within(dialog).getByRole('checkbox', { name: 'Update the recipe of Garam Masala with these items' }),
    ).not.toBeChecked();
    await user.click(within(dialog).getByRole('button', { name: 'Send for processing' }));

    expect(await screen.findByText('PRC-000001 was sent for processing.')).toBeInTheDocument();
    expect(lastBody(fetchMock, 'POST', '/api/inventory/processing').inputs).toEqual([
      { productId: dalchini.id, quantity: 750 },
      { productId: elaichi.id, quantity: 600 },
    ]);
    expect(lastBody(fetchMock, 'PATCH', `/api/products/${masala.id}`)).toBeUndefined();
  });

  it('saves the items of a mix as the recipe per kg of the product made', async () => {
    const fetchMock = openPage(manager, [], {
      'POST /api/inventory/processing': ok({ processingOrder: atMill }, 201),
      [`PATCH /api/products/${besan.id}`]: ok({ product: besan }),
    });
    const { user } = renderApp(PAGE);

    const dialog = await newProcessingFor(user, 'Besan');
    await user.click(within(dialog).getByRole('tab', { name: 'Mix of items' }));
    const search = within(dialog).getByPlaceholderText('Scan a barcode or search products to add');
    await user.type(search, 'Chana');
    await user.click(await within(dialog).findByRole('option', { name: /Chana Daal/ }));
    await user.type(within(dialog).getByLabelText('Quantity of Chana Daal'), '9');
    await user.type(search, 'Dalchini');
    await user.click(await within(dialog).findByRole('option', { name: /Dalchini/ }));
    await user.type(within(dialog).getByLabelText('Quantity of Dalchini'), '0.5');
    await user.click(
      within(dialog).getByRole('checkbox', { name: 'Save these items as the recipe for Besan' }),
    );
    await user.click(within(dialog).getByRole('button', { name: 'Send for processing' }));
    expect(await within(dialog).findByText('Enter the quantity to make.')).toBeInTheDocument();

    await user.type(within(dialog).getByLabelText('Quantity to make'), '9.5');
    await user.click(within(dialog).getByRole('button', { name: 'Send for processing' }));

    expect(await screen.findByText('The recipe of Besan is saved.')).toBeInTheDocument();
    // Per kg of besan: 9 kg / 9.5 kg and 500 g / 9.5 kg.
    expect(lastBody(fetchMock, 'PATCH', `/api/products/${besan.id}`)).toEqual({
      processingRecipe: [
        { productId: chana.id, quantity: 947 },
        { productId: dalchini.id, quantity: 53 },
      ],
    });
  });

  it('offers to save a recipe only with the catalog permission', async () => {
    openPage({ ...manager, permissions: { ...manager.permissions, catalog: false } }, []);
    const { user } = renderApp(PAGE);

    const dialog = await newProcessingFor(user, 'Garam Masala');
    expect(within(dialog).getByLabelText('Quantity of Dalchini')).toHaveValue('300');
    expect(within(dialog).queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it('receives with the kaat, the cost per kg, the charge paid from an account and a new price', async () => {
    const fetchMock = openPage(manager, [atMill], {
      'POST /api/inventory/processing/processing-1/receive': ok({ processingOrder: receivedOrder }),
    });
    const { user } = renderApp(PAGE);

    const dialog = await openReceive(user);
    await user.type(within(dialog).getByLabelText('Received quantity'), '9.5');
    expect(within(dialog).getByLabelText('Kaat')).toHaveValue('500');
    expect(within(dialog).getByText('500 g (5%) of the 10 kg sent')).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Processing charge (optional)'), '300');
    const preview = within(dialog).getByLabelText('Cost preview');
    expect(within(preview).getByText('Rs 2,300')).toBeInTheDocument();
    expect(within(preview).getByText('Rs 242.11/kg')).toBeInTheDocument();
    expect(within(preview).getByText('Margin at Rs 300/kg')).toBeInTheDocument();
    expect(within(dialog).getByText('Now Rs 300/kg. Leave empty to keep it.')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('combobox', { name: 'Paid from' }));
    await user.click(await screen.findByRole('option', { name: /Cash in shop/ }));
    await user.type(within(dialog).getByLabelText('New sale price (optional)'), '320');
    expect(within(preview).getByText('Rs 77.89/kg (24.3%)')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Receive' }));

    expect(await screen.findByText('PRC-000001 was received into stock.')).toBeInTheDocument();
    expect(
      lastBody(fetchMock, 'POST', '/api/inventory/processing/processing-1/receive'),
    ).toEqual({
      clientRequestId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      receivedQuantity: 9_500,
      toLocation: 'warehouse',
      processingCost: 30_000,
      accountId: cash.id,
      salePrice: 32_000,
    });
  });

  it('fills the received quantity from the kaat typed, and refuses a kaat of all that was sent', async () => {
    const fetchMock = openPage(manager, [atMill], {
      'POST /api/inventory/processing/processing-1/receive': ok({ processingOrder: receivedOrder }),
    });
    const { user } = renderApp(PAGE);

    const dialog = await openReceive(user);
    const kaat = within(dialog).getByLabelText('Kaat');
    await user.type(kaat, '10');
    await user.click(within(dialog).getByRole('button', { name: 'Receive' }));
    expect(
      await within(dialog).findByText('Kaat must be less than the 10 kg sent.'),
    ).toBeInTheDocument();

    await user.clear(kaat);
    await user.type(kaat, '0.5');
    expect(within(dialog).getByLabelText('Received quantity')).toHaveValue('9.5');
    expect(within(dialog).getByText('500 g (5%) of the 10 kg sent')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Receive' }));

    expect(await screen.findByText('PRC-000001 was received into stock.')).toBeInTheDocument();
    expect(
      lastBody(fetchMock, 'POST', '/api/inventory/processing/processing-1/receive'),
    ).toEqual({
      clientRequestId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      receivedQuantity: 9_500,
      toLocation: 'warehouse',
    });
  });

  it('receives without cost, account or price fields for a user without those permissions', async () => {
    const stockOnly = {
      ...manager,
      permissions: { ...manager.permissions, reports: false, accounts: false, catalog: false },
    };
    const { inputValue: _value, ...hiddenCost } = atMill;
    const fetchMock = openPage(stockOnly, [hiddenCost], {
      'POST /api/inventory/processing/processing-1/receive': ok({ processingOrder: hiddenCost }),
    });
    const { user } = renderApp(PAGE);

    const dialog = await openReceive(user);
    await user.type(within(dialog).getByLabelText('Received quantity'), '10.2');
    expect(within(dialog).getByText('Extra weight 200 g (2%)')).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Processing charge (optional)'), '300');
    expect(within(dialog).queryByRole('combobox', { name: 'Paid from' })).not.toBeInTheDocument();
    expect(within(dialog).queryByLabelText('New sale price (optional)')).not.toBeInTheDocument();
    expect(within(dialog).queryByLabelText('Cost preview')).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Receive' }));

    expect(await screen.findByText('PRC-000001 was received into stock.')).toBeInTheDocument();
    expect(
      lastBody(fetchMock, 'POST', '/api/inventory/processing/processing-1/receive'),
    ).toEqual({
      clientRequestId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      receivedQuantity: 10_200,
      toLocation: 'warehouse',
      processingCost: 30_000,
    });
  });

  it('cancels an order so the items go back', async () => {
    const fetchMock = openPage(manager, [atMill], {
      'POST /api/inventory/processing/processing-1/cancel': ok({
        processingOrder: { ...atMill, status: 'cancelled' },
      }),
    });
    const { user } = renderApp(PAGE);

    await user.click(await screen.findByRole('button', { name: 'Cancel PRC-000001' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Cancel PRC-000001?' });
    expect(
      within(dialog).getByText('Chana Daal 10 kg go back to the warehouse stock.'),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel processing' }));

    expect(await screen.findByText('PRC-000001 was cancelled.')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/inventory/processing/processing-1/cancel',
      expect.objectContaining({ method: 'POST' }),
    );
  });
});

describe('ProcessingDetailPage', () => {
  it('opens from the list and shows what was sent, what came back and the costs', async () => {
    openPage(manager, [atMill, receivedOrder], {
      'GET /api/inventory/processing/processing-2': ok({ processingOrder: receivedOrder }),
    });
    const { user } = renderApp(PAGE);

    await user.click(await screen.findByRole('link', { name: 'PRC-000002' }));

    expect(await screen.findByRole('heading', { name: /PRC-000002/ })).toBeInTheDocument();
    const details = screen.getByText('Value sent').closest('dl');
    for (const [label, value] of [
      ['Sent from', 'Warehouse'],
      ['Mill', 'Rehman Mill'],
      ['Value sent', 'Rs 2,000'],
      ['Received', 'Besan 9.5 kg to warehouse'],
      ['Kaat', '500 g (5%)'],
      ['Processing charge', 'Rs 300'],
      ['Total cost', 'Rs 2,300'],
      ['New cost', 'Rs 242.11/kg'],
    ]) {
      expect(within(details).getByText(label).nextSibling).toHaveTextContent(value);
    }
    const items = screen.getByRole('table', { name: 'Items sent' });
    expect(within(items).getByText('Chana Daal')).toBeInTheDocument();
    expect(within(items).getByText('Rs 200/kg')).toBeInTheDocument();
    expect(within(items).getByText('Rs 2,000')).toBeInTheDocument();
    // A received order has nothing left to do.
    expect(screen.queryByRole('button', { name: 'Receive' })).not.toBeInTheDocument();
  });

  it('receives an order still at the mill from its page, showing the quantity to make', async () => {
    const planned = { ...atMill, kind: 'mix', plannedQuantity: 9500 };
    openPage(manager, [planned], {
      'GET /api/inventory/processing/processing-1': ok({ processingOrder: planned }),
    });
    const { user } = renderApp(`${PAGE}/processing-1`);

    expect(await screen.findByText('Besan 9.5 kg')).toBeInTheDocument();
    expect(screen.getByText('Mix of items')).toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: 'Receive' }));
    const dialog = await screen.findByRole('dialog', { name: 'Receive PRC-000001' });
    expect(within(dialog).getByText('To make: 9.5 kg')).toBeInTheDocument();
  });
});
