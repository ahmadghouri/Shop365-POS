import '@testing-library/jest-dom';
import { configure } from '@testing-library/react';
import { setAccessToken } from '@/lib/api-client';
import { resetIdb } from '@/test/idb.mock';

// Each test renders the whole app, which is slow on a busy machine or with coverage on.
configure({ asyncUtilTimeout: 3000 });

afterEach(() => {
  setAccessToken(null);
  jest.restoreAllMocks();
  delete globalThis.fetch;
  localStorage.clear();
  resetIdb();
});

// jsdom has no layout, so charts get a fixed size instead of warning about a 0 × 0 box.
jest.mock('recharts', () => {
  const { createElement } = jest.requireActual('react');
  const recharts = jest.requireActual('recharts');
  return {
    ...recharts,
    ResponsiveContainer: ({ children }) =>
      createElement(recharts.ResponsiveContainer, { width: 640, height: 256 }, children),
  };
});
