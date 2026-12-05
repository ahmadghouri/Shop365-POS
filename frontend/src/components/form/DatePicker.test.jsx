import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DatePicker } from './DatePicker';

function renderPicker(value) {
  const onChange = jest.fn();
  const utils = render(<DatePicker aria-label="Expiry" value={value} onChange={onChange} />);
  return { onChange, user: userEvent.setup(), ...utils };
}

describe('DatePicker', () => {
  it('shows the day, or the placeholder when empty', () => {
    const { rerender } = renderPicker('2027-01-31');
    expect(screen.getByRole('button', { name: 'Expiry' })).toHaveTextContent('31-Jan-2027');

    rerender(<DatePicker aria-label="Expiry" value="" onChange={() => {}} />);
    expect(screen.getByRole('button', { name: 'Expiry' })).toHaveTextContent('Pick a date');
  });

  it('emits the picked day as YYYY-MM-DD and closes', async () => {
    const { user, onChange } = renderPicker('2027-01-31');

    await user.click(screen.getByRole('button', { name: 'Expiry' }));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Choose the Month' }), '1');
    await user.click(screen.getByRole('button', { name: /February 1st, 2027/ }));

    expect(onChange).toHaveBeenCalledWith('2027-02-01');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('clears the day', async () => {
    const { user, onChange } = renderPicker('2027-01-31');

    await user.click(screen.getByRole('button', { name: 'Expiry' }));
    await user.click(screen.getByRole('button', { name: 'Clear' }));

    expect(onChange).toHaveBeenCalledWith('');
  });
});
