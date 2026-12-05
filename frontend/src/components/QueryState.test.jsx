import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { QueryState } from './QueryState';

const fetchOrder = jest.fn();

function OrderPage() {
  const query = useQuery({ queryKey: ['order'], queryFn: fetchOrder });
  return (
    <QueryState query={query}>
      {(order) => (
        <>
          <h1>{order.poNumber}</h1>
          <input aria-label="Note" />
        </>
      )}
    </QueryState>
  );
}

describe('QueryState', () => {
  it('keeps the loaded record and what was typed when a refresh fails', async () => {
    const user = userEvent.setup();
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    fetchOrder
      .mockResolvedValueOnce({ poNumber: 'PO-1' })
      .mockRejectedValueOnce(new Error('Could not reach the server.'));
    render(
      <QueryClientProvider client={queryClient}>
        <OrderPage />
      </QueryClientProvider>,
    );

    await user.type(await screen.findByLabelText('Note'), 'Two boxes were wet');
    await act(() => queryClient.refetchQueries({ queryKey: ['order'] }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not reach the server.');
    expect(screen.getByRole('heading', { name: 'PO-1' })).toBeInTheDocument();
    expect(screen.getByLabelText('Note')).toHaveValue('Two boxes were wet');
  });
});
