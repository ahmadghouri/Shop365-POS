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
 * Signs in as `account` through the same `/api` proxy the app uses and returns
 * `post(path, data)`, which sends with that token and returns the response `data`.
 */
export async function apiAs(request, { email, password }) {
  const login = await request.post('/api/auth/login', { data: { email, password } });
  expect(login.ok()).toBe(true);
  const { accessToken } = (await login.json()).data;

  return async (path, data) => {
    const response = await request.post(path, {
      data,
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    expect(response.ok()).toBe(true);
    return (await response.json()).data;
  };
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
