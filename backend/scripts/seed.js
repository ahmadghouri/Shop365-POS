/**
 * Seeds one super_admin, one manager, one cashier, and the "Cash in shop" money account, which
 * takes the cash sales unless Settings already name an account for them.
 *
 *   pnpm --filter backend seed
 *
 * - Non-destructive: existing users and accounts are left unchanged (no password
 *   reset, nothing deleted). Safe to run many times.
 * - Credentials come from SEED_* env variables. Development defaults are
 *   used only outside production. Production requires the SEED_ADMIN_*
 *   values and seeds the manager and cashier only when theirs are set.
 */
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const { config } = require('../src/config/env');
const { MoneyAccount } = require('../src/models/MoneyAccount');
const { Settings, SETTINGS_KEY } = require('../src/models/Settings');
const { User } = require('../src/models/User');
const { getSettings } = require('../src/services/settings.service');
const { createUserBody } = require('../src/validators/admin.validators');

const CASH_ACCOUNT_NAME = 'Cash in shop';

const DEV_DEFAULTS = Object.freeze({
  admin: { name: 'Admin User', email: 'admin@example.com', password: 'Admin12345' },
  manager: { name: 'Shop Manager', email: 'manager@example.com', password: 'Manager12345' },
  cashier: { name: 'Shop Cashier', email: 'cashier@example.com', password: 'Cashier12345' },
});

const SEED_ACCOUNTS = Object.freeze([
  {
    role: 'super_admin',
    prefix: 'SEED_ADMIN',
    defaults: DEV_DEFAULTS.admin,
    requiredInProduction: true,
  },
  { role: 'manager', prefix: 'SEED_MANAGER', defaults: DEV_DEFAULTS.manager },
  { role: 'cashier', prefix: 'SEED_CASHIER', defaults: DEV_DEFAULTS.cashier },
]);

/** Builds the list of users to seed from env, validating every value. */
function resolveSeedUsers(env = process.env, { isProduction = config.isProduction } = {}) {
  // Empty values (e.g. `SEED_ADMIN_EMAIL=` copied from .env.example) count as unset.
  const read = (name) => env[name]?.trim() || undefined;

  // In production, accounts other than the admin are seeded only when configured.
  const accounts = SEED_ACCOUNTS.filter(
    ({ prefix, requiredInProduction }) =>
      !isProduction ||
      requiredInProduction ||
      read(`${prefix}_EMAIL`) ||
      read(`${prefix}_PASSWORD`),
  );

  return accounts.map(({ role, prefix, defaults }) => {
    const email = read(`${prefix}_EMAIL`);
    const password = read(`${prefix}_PASSWORD`);

    if (isProduction && (!email || !password)) {
      throw new Error(`${prefix}_EMAIL and ${prefix}_PASSWORD are required in production`);
    }

    const result = createUserBody.safeParse({
      name: read(`${prefix}_NAME`) ?? defaults.name,
      email: email ?? defaults.email,
      password: password ?? defaults.password,
      role,
    });

    if (!result.success) {
      const problems = result.error.issues
        .map((issue) => `${prefix}_${issue.path.join('.').toUpperCase()}: ${issue.message}`)
        .join('; ');
      throw new Error(`Invalid seed data: ${problems}`);
    }

    return result.data;
  });
}

/** Creates users that do not exist yet. Returns `{ email, role, status }` per user. */
async function seedUsers(users) {
  const results = [];

  for (const { name, email, password, role } of users) {
    const existing = await User.findOne({ email });
    if (existing) {
      results.push({ email, role: existing.role, status: 'exists' });
      continue;
    }

    const passwordHash = await bcrypt.hash(password, config.auth.bcryptRounds);
    await User.create({ name, email, passwordHash, role });
    results.push({ email, role, status: 'created' });
  }

  return results;
}

/** Creates the till's cash account when no account has its name. Returns 'created' or 'exists'. */
async function seedCashAccount() {
  const { upsertedCount } = await MoneyAccount.updateOne(
    { name: CASH_ACCOUNT_NAME },
    { $setOnInsert: { type: 'cash' } },
    { upsert: true },
  );
  const { _id } = await MoneyAccount.findOne({ name: CASH_ACCOUNT_NAME }, '_id').lean();
  await getSettings();
  await Settings.updateOne(
    { key: SETTINGS_KEY, 'salesAccounts.cash': null },
    { $set: { 'salesAccounts.cash': _id } },
  );
  return upsertedCount ? 'created' : 'exists';
}

async function main() {
  const users = resolveSeedUsers();
  await mongoose.connect(config.mongodbUri, { serverSelectionTimeoutMS: 10_000 });

  try {
    const results = await seedUsers(users);
    for (const { email, role, status } of results) {
      console.log(`[seed] ${status === 'created' ? 'Created' : 'Already exists'}: ${email} (${role})`);
    }
    const accountStatus = (await seedCashAccount()) === 'created' ? 'Created' : 'Already exists';
    console.log(`[seed] ${accountStatus}: ${CASH_ACCOUNT_NAME} account`);
    const usesDefaults = SEED_ACCOUNTS.some(({ prefix }) => !process.env[`${prefix}_PASSWORD`]);
    if (!config.isProduction && usesDefaults) {
      console.log('[seed] Development default passwords are listed in backend/.env.example');
    }
  } finally {
    await mongoose.disconnect();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`[seed] Failed: ${error.message}`);
    process.exit(1);
  });
}

module.exports = { resolveSeedUsers, seedUsers, seedCashAccount, DEV_DEFAULTS, CASH_ACCOUNT_NAME };
