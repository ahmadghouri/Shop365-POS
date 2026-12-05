import { ApiError } from './api-client';
import { createQueryClient } from './query-client';

describe('createQueryClient', () => {
  const { retry } = createQueryClient().getDefaultOptions().queries;

  it('does not retry client errors', () => {
    expect(retry(0, new ApiError(404, 'NOT_FOUND', 'Not found'))).toBe(false);
    expect(retry(0, new ApiError(403, 'FORBIDDEN', 'Forbidden'))).toBe(false);
  });

  it('retries network and server errors twice', () => {
    const serverError = new ApiError(500, 'INTERNAL_ERROR', 'Something went wrong');
    expect(retry(0, serverError)).toBe(true);
    expect(retry(1, new ApiError(0, 'NETWORK_ERROR', 'Offline'))).toBe(true);
    expect(retry(2, serverError)).toBe(false);
  });
});
