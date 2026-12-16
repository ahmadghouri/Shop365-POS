import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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

  it('moves between the packs with Left and Right, adds with Enter, and reaches Custom quantity', async () => {
    const user = userEvent.setup();
    const onAddUnit = jest.fn();
    render(
      <QuantityDialog
        product={atta}
        currencyLabel="Rs"
        onClose={() => {}}
        onAddUnit={onAddUnit}
        onAddQuantity={() => {}}
      />,
    );
    const [five, ten, twenty] = screen.getAllByRole('button', { name: /kg/ });
    five.focus();

    await user.keyboard('{ArrowRight}');
    expect(ten).toHaveFocus();
    await user.keyboard('{ArrowLeft}{ArrowLeft}');
    expect(twenty).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(five).toHaveFocus();

    await user.keyboard('{ArrowDown}');
    expect(screen.getByLabelText('Custom quantity')).toHaveFocus();
    await user.keyboard('{ArrowUp}');
    expect(five).toHaveFocus();
    await user.keyboard('{Alt>}q{/Alt}');
    expect(screen.getByLabelText('Custom quantity')).toHaveFocus();

    await user.keyboard('{ArrowUp}{ArrowRight}{Enter}');
    expect(onAddUnit).toHaveBeenCalledWith(atta.units[1]);
  });
});
