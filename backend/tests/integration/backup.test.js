const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const mongoose = require('mongoose');
const { Category } = require('../../src/models/Category');
const { Session } = require('../../src/models/Session');
const { User } = require('../../src/models/User');
const sessionService = require('../../src/services/session.service');
const { createBackup, resolveBackupOptions, MANIFEST_FILE } = require('../../scripts/backup');
const { parseRestoreArgs, restoreBackup } = require('../../scripts/restore');
const { useTestDatabase } = require('../helpers/db');

useTestDatabase();

const { EJSON } = mongoose.mongo.BSON;

// A restore rebuilds the indexes of every model, which is slow in a full parallel test run.
const RESTORE_TIMEOUT_MS = 120_000;

let dir;

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pos-backup-'));
});

afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
  // Not a model collection, so the shared helper does not clear it.
  await mongoose.connection.db.collection('extras').deleteMany({});
});

const rawDocs = (name) => mongoose.connection.db.collection(name).find().sort({ _id: 1 }).toArray();

async function seedData() {
  await User.create({
    name: 'Owner',
    email: 'owner@example.com',
    passwordHash: 'not-a-real-hash',
    role: 'super_admin',
  });
  await Category.create([{ name: 'Daal & Chawal' }, { name: 'Atta & Cheeni' }]);
  await mongoose.connection.db.collection('extras').insertOne({
    amount: new mongoose.Types.Decimal128('12.50'),
    at: new Date('2026-01-02T03:04:05.678Z'),
    big: 2 ** 40,
  });
}
const appendLine = (folder, name, line) =>
  fs.appendFile(path.join(folder, `${name}.json`), `${line}\n`);

describe('backup and restore', () => {
  it('round-trips the data, saves a safety backup first and signs everyone out', async () => {
    await seedData();
    const owner = await User.findOne({ email: 'owner@example.com' });
    await sessionService.createSession({ userId: owner._id });
    const before = { users: await rawDocs('users'), extras: await rawDocs('extras') };
    const uploadsDir = path.join(dir, 'uploads');
    await fs.mkdir(uploadsDir);
    await fs.writeFile(path.join(uploadsDir, 'slip.webp'), 'slip bytes');

    const { folder, manifest } = await createBackup({
      dir,
      now: new Date('2026-12-06T10:00:00Z'),
      uploadsDir,
    });
    expect(path.basename(folder)).toBe('backup-2026-12-06T10-00-00-000Z');
    expect(manifest).toMatchObject({
      createdAt: '2026-12-06T10:00:00.000Z',
      database: mongoose.connection.db.databaseName,
      appVersion: expect.any(String),
      collections: { users: 1, categories: 2, extras: 1 },
      uploads: 1,
    });
    expect(await fs.readFile(path.join(folder, 'uploads', 'slip.webp'), 'utf8')).toBe('slip bytes');
    expect(manifest.collections).not.toHaveProperty('sessions');
    const saved = JSON.parse(await fs.readFile(path.join(folder, MANIFEST_FILE), 'utf8'));
    expect(saved).toEqual(manifest);

    // An older backup could still hold sessions; a restore must not bring them back to life.
    const [session] = await rawDocs('sessions');
    await fs.writeFile(path.join(folder, 'sessions.json'), `${EJSON.stringify(session)}\n`);
    await fs.writeFile(
      path.join(folder, MANIFEST_FILE),
      JSON.stringify({ ...manifest, collections: { ...manifest.collections, sessions: 1 } }),
    );

    await mongoose.connection.db.dropDatabase();
    await User.create({ name: 'Later', email: 'later@example.com', passwordHash: 'x' });
    await fs.rm(path.join(uploadsDir, 'slip.webp'));
    await fs.writeFile(path.join(uploadsDir, 'later.webp'), 'later bytes');
    const safetyBackupDir = path.join(dir, 'safety');

    const { restored, uploads, safetyBackup } = await restoreBackup(folder, {
      yes: true,
      isProduction: false,
      safetyBackupDir,
      uploadsDir,
    });

    expect(restored).toMatchObject({ users: 1, categories: 2, extras: 1, sessions: 1 });
    expect(uploads).toBe(1);
    expect(await fs.readdir(uploadsDir)).toEqual(['slip.webp']);
    expect(await fs.readdir(path.join(safetyBackup, 'uploads'))).toEqual(['later.webp']);
    expect(await rawDocs('users')).toEqual(before.users);
    expect(await rawDocs('extras')).toEqual(before.extras);
    expect(await Category.countDocuments()).toBe(2);
    expect(await Session.countDocuments({ revokedAt: null })).toBe(0);
    const indexes = await mongoose.connection.db.collection('users').indexes();
    expect(indexes.some((index) => index.key.email === 1 && index.unique)).toBe(true);

    const safety = JSON.parse(await fs.readFile(path.join(safetyBackup, MANIFEST_FILE), 'utf8'));
    expect(path.dirname(safetyBackup)).toBe(safetyBackupDir);
    expect(safety.collections).toMatchObject({ users: 1 });
  }, RESTORE_TIMEOUT_MS);

  it('keeps only the newest backups and leaves other files alone', async () => {
    await seedData();
    await fs.writeFile(path.join(dir, 'notes.txt'), 'keep me');
    await fs.mkdir(path.join(dir, 'backup-old-manual'));

    for (const day of [1, 2, 3, 4]) {
      await createBackup({ dir, keep: 2, now: new Date(Date.UTC(2026, 11, day)) });
    }

    expect((await fs.readdir(dir)).sort()).toEqual([
      'backup-2026-12-03T00-00-00-000Z',
      'backup-2026-12-04T00-00-00-000Z',
      'backup-old-manual',
      'notes.txt',
    ]);
  });

  it('refuses without --yes, in production, for another database or a damaged backup', async () => {
    await seedData();
    const { folder } = await createBackup({ dir, now: new Date('2026-12-01T00:00:00Z') });
    const { folder: badCount } = await createBackup({ dir, now: new Date('2026-12-02T00:00:00Z') });
    const { folder: badJson } = await createBackup({ dir, now: new Date('2026-12-03T00:00:00Z') });
    await appendLine(badCount, 'categories', EJSON.stringify({ name: 'Not in the manifest' }));
    await appendLine(badJson, 'users', '{"name": ');
    await Category.create({ name: 'Added after the backup' });
    const safetyBackupDir = path.join(dir, 'safety');
    const options = { yes: true, isProduction: false, safetyBackupDir };

    await expect(restoreBackup(folder, { isProduction: false })).rejects.toThrow('--yes');
    await expect(restoreBackup(folder, { ...options, isProduction: true })).rejects.toThrow(
      '--force-production',
    );
    await expect(restoreBackup(badCount, options)).rejects.toThrow('manifest lists 2');
    await expect(restoreBackup(badJson, options)).rejects.toThrow();

    const manifestFile = path.join(folder, MANIFEST_FILE);
    const manifest = JSON.parse(await fs.readFile(manifestFile, 'utf8'));
    await fs.writeFile(manifestFile, JSON.stringify({ ...manifest, database: 'other-shop' }));
    await expect(restoreBackup(folder, options)).rejects.toThrow('--force-database');

    expect(await Category.countDocuments()).toBe(3);
    await expect(fs.access(safetyBackupDir)).rejects.toThrow();

    await restoreBackup(folder, {
      yes: true,
      forceProduction: true,
      forceDatabase: true,
      isProduction: true,
    });
    expect(await Category.countDocuments()).toBe(2);
  }, RESTORE_TIMEOUT_MS);

  it('reads the command line and backup options', () => {
    expect(parseRestoreArgs(['backups/backup-x', '--yes', '--no-backup'])).toEqual({
      folder: 'backups/backup-x',
      yes: true,
      forceProduction: false,
      forceDatabase: false,
      noBackup: true,
    });
    expect(resolveBackupOptions({})).toEqual({
      dir: path.resolve(__dirname, '../../backups'),
      keep: 14,
    });
    expect(resolveBackupOptions({ BACKUP_DIR: 'D:/pos-backups', BACKUP_KEEP: '30' })).toEqual({
      dir: path.resolve('D:/pos-backups'),
      keep: 30,
    });
    expect(() => resolveBackupOptions({ BACKUP_KEEP: '0' })).toThrow('BACKUP_KEEP');
  });
});
