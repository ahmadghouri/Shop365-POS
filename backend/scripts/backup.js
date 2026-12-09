/**
 * Backs up every collection of the app database to a timestamped folder.
 *
 *   pnpm --filter backend backup
 *
 * - One file per collection: one MongoDB Extended JSON (EJSON) document per line, so
 *   ObjectIds, dates and decimals survive. A manifest.json lists the time, database,
 *   document counts, photo count and app version.
 * - Copies the photo uploads folder (UPLOADS_DIR) into `uploads/`.
 * - Safe on a live database: it only reads, from one snapshot, while the app keeps running.
 * - Skips sign-in sessions and password reset tokens. The rest (password hashes, customers)
 *   is private: the folder and files are owner-only where the OS supports it.
 * - Keeps the newest BACKUP_KEEP backups and deletes older `backup-*` folders inside
 *   BACKUP_DIR only. Restore with `pnpm --filter backend restore <folder> --yes`.
 */
const fs = require('node:fs/promises');
const path = require('node:path');
const mongoose = require('mongoose');
const { config } = require('../src/config/env');
const { version } = require('../package.json');

const { EJSON } = mongoose.mongo.BSON;
const BACKEND_DIR = path.resolve(__dirname, '..');
const DEFAULT_DIR = 'backups';
const DEFAULT_KEEP = 14;
const FOLDER_PATTERN = /^backup-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z$/;
const MANIFEST_FILE = 'manifest.json';
// Receipt and bank slip photos live on disk (UPLOADS_DIR), not in the database.
const UPLOADS_FOLDER = 'uploads';
// Sign-in sessions and reset tokens are short-lived secrets, never worth restoring.
const SKIPPED_COLLECTIONS = new Set(['sessions', 'passwordresettokens']);

/** Reads BACKUP_DIR (relative to backend/) and BACKUP_KEEP from env. */
function resolveBackupOptions(env = process.env) {
  const dir = path.resolve(BACKEND_DIR, env.BACKUP_DIR?.trim() || DEFAULT_DIR);
  const keepValue = env.BACKUP_KEEP?.trim();
  const keep = keepValue ? Number(keepValue) : DEFAULT_KEEP;
  if (!Number.isInteger(keep) || keep < 1) {
    throw new Error('BACKUP_KEEP must be a whole number of 1 or more');
  }
  return { dir, keep };
}

/** `backup-2026-12-06T21-30-00-000Z`: sortable by name and safe in Windows paths. */
const folderName = (date) => `backup-${date.toISOString().replace(/[:.]/g, '-')}`;

/** Writes one collection as EJSON lines and returns the document count. */
async function dumpCollection(collection, file, session) {
  const handle = await fs.open(file, 'wx', 0o600);
  let count = 0;
  try {
    for await (const doc of collection.find({}, { session })) {
      await handle.write(`${EJSON.stringify(doc, { relaxed: false })}\n`);
      count += 1;
    }
  } finally {
    await handle.close();
  }
  return count;
}

/** Deletes the oldest backup folders in `dir` beyond `keep`. Returns the deleted names. */
async function pruneBackups(dir, keep) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const backups = entries
    .filter((entry) => entry.isDirectory() && FOLDER_PATTERN.test(entry.name))
    .map((entry) => entry.name)
    .sort()
    .reverse();
  const removed = backups.slice(keep);
  for (const name of removed) {
    await fs.rm(path.join(dir, name), { recursive: true });
  }
  return removed;
}

/** Copies the uploads folder into the backup. Returns its file count, 0 when it is missing. */
async function copyUploads(from, to) {
  try {
    await fs.cp(from, to, { recursive: true, errorOnExist: true, force: false });
  } catch (error) {
    if (error.code === 'ENOENT') {
      return 0;
    }
    throw error;
  }
  return (await fs.readdir(to)).length;
}

/** Dumps every collection and the uploads folder into a new folder in `dir`, then prunes. */
async function createBackup({
  dir,
  keep = DEFAULT_KEEP,
  connection = mongoose.connection,
  now = new Date(),
  uploadsDir = config.uploadsDir,
}) {
  const folder = path.join(dir, folderName(now));
  // Written under a temporary name, so an interrupted backup is never mistaken for a full one.
  const partial = `${folder}.partial`;
  // Owner-only access where the OS supports it (Windows ignores these modes).
  await fs.mkdir(partial, { recursive: true, mode: 0o700 });

  const collections = (await connection.db.listCollections({ type: 'collection' }).toArray())
    .map(({ name }) => name)
    .filter((name) => !name.startsWith('system.') && !SKIPPED_COLLECTIONS.has(name))
    .sort();

  // A snapshot session reads every collection at the same point in time.
  const session = connection.getClient().startSession({ snapshot: true });
  const counts = {};
  try {
    for (const name of collections) {
      counts[name] = await dumpCollection(
        connection.db.collection(name),
        path.join(partial, `${name}.json`),
        session,
      );
    }
  } finally {
    await session.endSession();
  }
  const uploads = await copyUploads(uploadsDir, path.join(partial, UPLOADS_FOLDER));

  const manifest = {
    createdAt: now.toISOString(),
    database: connection.db.databaseName,
    appVersion: version,
    collections: counts,
    uploads,
  };
  await fs.writeFile(path.join(partial, MANIFEST_FILE), `${JSON.stringify(manifest, null, 2)}\n`, {
    mode: 0o600,
  });
  await fs.rename(partial, folder);

  const removed = await pruneBackups(dir, keep);
  return { folder, manifest, removed };
}

async function main() {
  const { dir, keep } = resolveBackupOptions();
  await mongoose.connect(config.mongodbUri, { serverSelectionTimeoutMS: 10_000 });

  try {
    const { folder, manifest, removed } = await createBackup({ dir, keep });
    const total = Object.values(manifest.collections).reduce((sum, count) => sum + count, 0);
    console.log(
      `[backup] Saved ${total} documents from ${Object.keys(manifest.collections).length} ` +
        `collections and ${manifest.uploads} photos to ${folder}`,
    );
    if (removed.length > 0) {
      console.log(`[backup] Removed ${removed.length} old backup(s), keeping the newest ${keep}.`);
    }
  } finally {
    await mongoose.disconnect();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`[backup] Failed: ${error.message}`);
    process.exit(1);
  });
}

module.exports = {
  createBackup,
  pruneBackups,
  resolveBackupOptions,
  MANIFEST_FILE,
  UPLOADS_FOLDER,
};
