/**
 * Replaces the app database with a backup made by scripts/backup.js.
 *
 *   pnpm --filter backend restore <backup folder>                  (shows the plan only)
 *   pnpm --filter backend restore <backup folder> --yes            (replaces the data)
 *
 * - Stop the API first, so no sale is written during the restore.
 * - Reads and checks every backup file first; a bad backup changes nothing.
 * - Backs up the current data into BACKUP_DIR first (skip with --no-backup).
 * - Drops every collection, inserts the documents from the backup, replaces the photos folder
 *   (UPLOADS_DIR) with the backup's copy, rebuilds the indexes from the Mongoose models and
 *   signs everyone out.
 * - Refuses without --yes, in production without --force-production, and for a backup of a
 *   different database without --force-database.
 */
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');
const mongoose = require('mongoose');
const { config } = require('../src/config/env');
const { Session } = require('../src/models/Session');
const { createBackup, resolveBackupOptions, MANIFEST_FILE, UPLOADS_FOLDER } = require('./backup');

const { EJSON } = mongoose.mongo.BSON;
const MODELS_DIR = path.resolve(__dirname, '../src/models');
const BATCH_SIZE = 1000;
const COLLECTION_NAME = /^(?!system\.)[\w.-]+$/;

function parseRestoreArgs(argv = process.argv.slice(2)) {
  return {
    folder: argv.find((arg) => !arg.startsWith('--')),
    yes: argv.includes('--yes'),
    forceProduction: argv.includes('--force-production'),
    forceDatabase: argv.includes('--force-database'),
    noBackup: argv.includes('--no-backup'),
  };
}

/** Streams the EJSON lines of a backup file in batches. Returns the document count. */
async function readCollectionFile(file, onBatch) {
  const lines = readline.createInterface({ input: fs.createReadStream(file), crlfDelay: Infinity });
  let batch = [];
  let count = 0;
  for await (const line of lines) {
    if (!line.trim()) continue;
    batch.push(EJSON.parse(line, { relaxed: false }));
    if (batch.length === BATCH_SIZE) {
      await onBatch(batch);
      count += batch.length;
      batch = [];
    }
  }
  if (batch.length > 0) {
    await onBatch(batch);
    count += batch.length;
  }
  return count;
}

/** Reads the manifest and parses every file, so a bad backup fails before anything changes. */
async function readManifest(folder) {
  const file = path.join(folder, MANIFEST_FILE);
  const manifest = JSON.parse(await fs.promises.readFile(file, 'utf8'));
  for (const [name, expected] of Object.entries(manifest.collections ?? {})) {
    if (!COLLECTION_NAME.test(name)) {
      throw new Error(`Invalid collection name in the manifest: ${name}`);
    }
    const count = await readCollectionFile(path.join(folder, `${name}.json`), () => {});
    if (count !== expected) {
      throw new Error(`${name}.json holds ${count} documents, the manifest lists ${expected}`);
    }
  }
  return manifest;
}

/** Document counts of the collections the restore will drop. */
async function currentCounts(connection = mongoose.connection) {
  const counts = {};
  for (const { name } of await connection.db.listCollections({ type: 'collection' }).toArray()) {
    if (!name.startsWith('system.')) {
      counts[name] = await connection.db.collection(name).estimatedDocumentCount();
    }
  }
  return counts;
}

/** Replaces the uploads folder with the backup's copy. A backup without one leaves it alone. */
async function restoreUploads(folder, uploadsDir) {
  const source = path.join(folder, UPLOADS_FOLDER);
  if (!fs.existsSync(source)) {
    return null;
  }
  await fs.promises.rm(uploadsDir, { recursive: true, force: true });
  await fs.promises.cp(source, uploadsDir, { recursive: true });
  return (await fs.promises.readdir(uploadsDir)).length;
}

/**
 * Checks the backup and the guards, saves a safety backup when `safetyBackupDir` is set, then
 * drops every collection, reloads the backup and its photos, rebuilds indexes and revokes every
 * session.
 */
async function restoreBackup(
  folder,
  {
    yes = false,
    forceProduction = false,
    forceDatabase = false,
    isProduction = config.isProduction,
    safetyBackupDir = null,
    connection = mongoose.connection,
    uploadsDir = config.uploadsDir,
  } = {},
) {
  if (!yes) {
    throw new Error('Restore replaces all data. Run again with --yes to confirm.');
  }
  if (isProduction && !forceProduction) {
    throw new Error('Refusing to restore in production without --force-production.');
  }

  const manifest = await readManifest(folder);
  const target = connection.db.databaseName;
  if (manifest.database !== target && !forceDatabase) {
    throw new Error(
      `The backup is of database "${manifest.database}", not "${target}". ` +
        'Run again with --force-database to restore it anyway.',
    );
  }

  // No pruning, so the backup being restored is never deleted to make room.
  const safetyBackup = safetyBackupDir
    ? (await createBackup({ dir: safetyBackupDir, keep: Infinity, connection, uploadsDir })).folder
    : null;

  for (const name of Object.keys(await currentCounts(connection))) {
    await connection.db.dropCollection(name);
  }
  const restored = {};
  for (const name of Object.keys(manifest.collections)) {
    const collection = connection.db.collection(name);
    restored[name] = await readCollectionFile(path.join(folder, `${name}.json`), (batch) =>
      collection.insertMany(batch, { ordered: true }),
    );
  }
  const uploads = await restoreUploads(folder, uploadsDir);

  // Every model must be registered so syncIndexes rebuilds all of their indexes.
  for (const file of fs.readdirSync(MODELS_DIR)) {
    require(path.join(MODELS_DIR, file));
  }
  await connection.syncIndexes();
  // Sessions from an older backup may have been revoked since; nobody stays signed in.
  await Session.updateMany(
    { revokedAt: null },
    { $set: { revokedAt: new Date(), revokedReason: 'admin_revoked' } },
  );
  return { restored, uploads, safetyBackup };
}

async function main() {
  const { folder, yes, forceProduction, forceDatabase, noBackup } = parseRestoreArgs();
  if (!folder) {
    throw new Error('Usage: pnpm --filter backend restore <backup folder> --yes');
  }
  const source = path.resolve(folder);
  const { dir } = resolveBackupOptions();
  const manifest = await readManifest(source);
  await mongoose.connect(config.mongodbUri, { serverSelectionTimeoutMS: 10_000 });

  try {
    console.log(`[restore] Backup:  ${source}`);
    console.log(`[restore] Made at: ${manifest.createdAt} from database "${manifest.database}"`);
    console.log(`[restore] Target:  database "${mongoose.connection.db.databaseName}"`);
    console.log('[restore] Current data that will be DELETED:', await currentCounts());
    console.log('[restore] Documents that will be restored:', manifest.collections);

    const { restored, uploads, safetyBackup } = await restoreBackup(source, {
      yes,
      forceProduction,
      forceDatabase,
      safetyBackupDir: noBackup ? null : dir,
    });
    if (safetyBackup) {
      console.log(`[restore] The replaced data was saved first to ${safetyBackup}`);
    }
    const total = Object.values(restored).reduce((sum, count) => sum + count, 0);
    console.log(`[restore] Done: ${total} documents restored, indexes rebuilt, everyone signed out.`);
    console.log(
      uploads === null
        ? '[restore] The backup has no photos folder; the current photos were left as they are.'
        : `[restore] ${uploads} photos restored.`,
    );
  } finally {
    await mongoose.disconnect();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`[restore] Failed: ${error.message}`);
    process.exit(1);
  });
}

module.exports = { parseRestoreArgs, readManifest, restoreBackup };
