import '@testing-library/jest-dom';
import { configure } from '@testing-library/react';
import { setAccessToken } from '@/lib/api-client';

// Each test renders the whole app, which is slow on a busy machine or with coverage on.
configure({ asyncUtilTimeout: 3000 });

afterEach(() => {
  setAccessToken(null);
  jest.restoreAllMocks();
  delete globalThis.fetch;
});
