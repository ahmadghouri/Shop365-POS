import { randomUUID } from 'node:crypto';
import { expect } from '@playwright/test';

// Seeded by backend/scripts/start-e2e.js (same defaults as `pnpm seed`).
export const SUPER_ADMIN = { email: 'admin@example.com', password: 'Admin12345' };

/** Unique staff details per call, so tests can run in parallel against one database. */
export function newStaff(role = 'cashier') {
  const id = randomUUID().slice(0, 8);
  return { name: `E2E Staff ${id}`, email: `e2e-${id}@example.com`, password: 'Password123', role };
}

/**
 * Signs in as `account` through the same `/api` proxy the app uses. `get`, `post`, `patch` and
 * `put` send with that token, expect success and return the response `data`; `send` returns the
 * raw response.
 */
export async function apiClientAs(request, { email, password }) {
  const login = await request.post('/api/auth/login', { data: { email, password } });
  expect(login.ok()).toBe(true);
  const { accessToken } = (await login.json()).data;
  const send = (method, path, data) =>
    request.fetch(path, { method, data, headers: { Authorization: `Bearer ${accessToken}` } });
  const call = async (method, path, data) => {
    const response = await send(method, path, data);
    expect(response.ok(), `${method} ${path}: ${response.status()}`).toBe(true);
    return (await response.json()).data;
  };

  return {
    send,
    get: (path) => call('GET', path),
    post: (path, data) => call('POST', path, data),
    patch: (path, data) => call('PATCH', path, data),
    put: (path, data) => call('PUT', path, data),
  };
}

/** Signs in as `account` and returns `post(path, data)`, which returns the response `data`. */
export async function apiAs(request, account) {
  return (await apiClientAs(request, account)).post;
}

/** Creates a staff account as the seeded super_admin. Returns `{ name, email, password, role }`. */
export async function createStaffViaApi(request, { role = 'cashier' } = {}) {
  const staff = newStaff(role);
  const post = await apiAs(request, SUPER_ADMIN);
  await post('/api/admin/users', staff);
  return staff;
}

/** Clicks "Sign out" in the header and confirms the popup. */
export async function signOutViaUi(page) {
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await page
    .getByRole('alertdialog', { name: 'Sign out?' })
    .getByRole('button', { name: 'Sign out', exact: true })
    .click();
}

export async function loginViaUi(page, { email, password }) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

/** Opens the till and waits until its product catalog and settings have loaded. */
export async function openTill(page) {
  const loaded = (path) =>
    page.waitForResponse(
      (response) => response.url().endsWith(path) && response.request().method() === 'GET',
    );
  await Promise.all([loaded('/api/products/catalog'), loaded('/api/settings'), page.goto('/pos')]);
  await expect(page.getByRole('combobox', { name: 'Search products' })).toBeVisible();
}
