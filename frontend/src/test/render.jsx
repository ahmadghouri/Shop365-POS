import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AppRoutes } from '@/App';
import { AuthProvider } from '@/features/auth/AuthProvider';

/** Renders the full app (query client + auth provider + routes) at the given URL. */
export function renderApp(route = '/') {
  const user = userEvent.setup();
  // A fresh cache per test, and failed requests show their error at once.
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const utils = render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[route]}>
        <AuthProvider>
          <AppRoutes />
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { user, ...utils };
}
