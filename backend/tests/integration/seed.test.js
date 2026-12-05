const request = require('supertest');
const { createApp } = require('../../src/app');
const { User } = require('../../src/models/User');
const { resolveSeedUsers, seedUsers, DEV_DEFAULTS } = require('../../scripts/seed');
const { useTestDatabase } = require('../helpers/db');

useTestDatabase();

const app = createApp();

const ADMIN_ENV = Object.freeze({
  SEED_ADMIN_EMAIL: 'boss@example.com',
  SEED_ADMIN_PASSWORD: 'StrongPass99',
});

describe('resolveSeedUsers', () => {
  it('uses development defaults for all three roles outside production', () => {
    const users = resolveSeedUsers({}, { isProduction: false });

    expect(users).toEqual([
      expect.objectContaining({ email: DEV_DEFAULTS.admin.email, role: 'super_admin' }),
      expect.objectContaining({ email: DEV_DEFAULTS.manager.email, role: 'manager' }),
      expect.objectContaining({ email: DEV_DEFAULTS.cashier.email, role: 'cashier' }),
    ]);
  });

  it('treats empty env values as unset', () => {
    const [admin] = resolveSeedUsers(
      { SEED_ADMIN_EMAIL: '', SEED_ADMIN_PASSWORD: '  ' },
      { isProduction: false },
    );
    expect(admin.email).toBe(DEV_DEFAULTS.admin.email);
  });

  it('reads and normalizes values from env', () => {
    const [admin] = resolveSeedUsers(
      { ...ADMIN_ENV, SEED_ADMIN_EMAIL: ' Boss@Example.com ' },
      { isProduction: false },
    );
    expect(admin).toMatchObject({ email: 'boss@example.com', password: 'StrongPass99' });
  });

  it('requires explicit admin credentials in production', () => {
    expect(() => resolveSeedUsers({}, { isProduction: true })).toThrow(/SEED_ADMIN_EMAIL/);
  });

  it('seeds only the admin in production unless other accounts are configured', () => {
    const adminOnly = resolveSeedUsers(ADMIN_ENV, { isProduction: true });
    expect(adminOnly.map((user) => user.role)).toEqual(['super_admin']);

    const withCashier = resolveSeedUsers(
      {
        ...ADMIN_ENV,
        SEED_CASHIER_EMAIL: 'till@example.com',
        SEED_CASHIER_PASSWORD: 'TillPass99',
      },
      { isProduction: true },
    );
    expect(withCashier.map((user) => user.email)).toEqual(['boss@example.com', 'till@example.com']);
  });

  it('rejects a partly configured account in production', () => {
    const run = () =>
      resolveSeedUsers(
        { ...ADMIN_ENV, SEED_MANAGER_EMAIL: 'boss2@example.com' },
        { isProduction: true },
      );

    expect(run).toThrow(/SEED_MANAGER_PASSWORD/);
  });

  it('enforces the password policy without printing the password', () => {
    const run = () =>
      resolveSeedUsers({ SEED_CASHIER_PASSWORD: 'weakpass' }, { isProduction: false });

    expect(run).toThrow(/SEED_CASHIER_PASSWORD/);
    expect(run).not.toThrow(/weakpass/);
  });
});

describe('seedUsers', () => {
  it('creates a super_admin, a manager, and a cashier who can log in', async () => {
    const users = resolveSeedUsers({}, { isProduction: false });
    const results = await seedUsers(users);

    expect(results.map((r) => r.status)).toEqual(['created', 'created', 'created']);

    const admin = await User.findOne({ email: DEV_DEFAULTS.admin.email }).select('+passwordHash');
    expect(admin.role).toBe('super_admin');
    expect(admin.passwordHash).toMatch(/^\$2[aby]\$/);

    for (const { email, password } of [DEV_DEFAULTS.manager, DEV_DEFAULTS.cashier]) {
      await request(app).post('/api/auth/login').send({ email, password }).expect(200);
    }
  });

  it('is idempotent and never overwrites existing users', async () => {
    const users = resolveSeedUsers({}, { isProduction: false });
    await seedUsers(users);
    const before = await User.findOne({ email: DEV_DEFAULTS.admin.email }).select('+passwordHash');

    const changed = users.map((u) => ({ ...u, password: 'Different123' }));
    const results = await seedUsers(changed);
    const after = await User.findOne({ email: DEV_DEFAULTS.admin.email }).select('+passwordHash');

    expect(results.map((r) => r.status)).toEqual(['exists', 'exists', 'exists']);
    expect(after.passwordHash).toBe(before.passwordHash);
    expect(await User.countDocuments()).toBe(3);
  });
});
