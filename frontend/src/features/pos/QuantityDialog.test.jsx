import { render, screen } from '@testing-library/react';
import { QuantityDialog } from './QuantityDialog';

/** Atta at Rs 120/kg with 15 kg in the shop, sold loose or as a 5 kg or a 10 kg bag. */
const atta = {
  id: 'product-atta',
  name: 'Atta',
  unitType: 'weight',
  salePrice: 12000,
  shopQuantity: 15000,
  units: [
    { id: 'unit-5kg', label: '5 kg', quantity: 5000, price: 60000 },
    { id: 'unit-10kg', label: '10 kg bag', quantity: 10000, price: 115000 },
    { id: 'unit-20kg', label: '20 kg bag', quantity: 20000, price: 230000 },
  ],
};

const renderDialog = (product) =>
  render(
    <QuantityDialog
      product={product}
      currencyLabel="Rs"
      onClose={() => {}}
      onAddUnit={() => {}}
      onAddQuantity={() => {}}
    />,
  );

describe('QuantityDialog', () => {
  it('shows how many of each unit the shop stock is enough for', () => {
    renderDialog(atta);

    expect(screen.getByRole('button', { name: /^5 kg/ })).toHaveTextContent('Enough for 3');
    expect(screen.getByRole('button', { name: /^10 kg bag/ })).toHaveTextContent('Enough for 1');
    expect(screen.getByRole('button', { name: /^20 kg bag/ })).toHaveTextContent(
      'Not enough in shop',
    );
  });

  it('counts minus stock as none', () => {
    renderDialog({ ...atta, shopQuantity: -2000 });

    expect(screen.getByRole('button', { name: /^5 kg/ })).toHaveTextContent('Not enough in shop');
  });
});
