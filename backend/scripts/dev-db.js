/**
 * Starts a local single-node MongoDB replica set for development (data kept
 * in <repo>/.mongo-data). Transactions need a replica set.
 * Uses the MongoDB binary that mongodb-memory-server already downloads for
 * tests, so no separate MongoDB install is needed.
 * If something is already listening on the port, it does nothing.
 */
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { MongoBinary } = require('mongodb-memory-server');
const { MongoClient } = require('mongoose').mongo;

const HOST = '127.0.0.1';
const PORT = 27017;
const REPLICA_SET = 'rs0';
const DATA_DIR = path.resolve(__dirname, '../../.mongo-data');

function isPortInUse(port, host) {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host });
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
  });
}

/** Initiates the replica set on the first start; later starts reuse the stored config. */
async function initiateReplicaSet() {
  // Direct connection, because the node is not a replica set member until initiated.
  const client = new MongoClient(`mongodb://${HOST}:${PORT}/`, {
    directConnection: true,
    serverSelectionTimeoutMS: 30_000,
  });

  try {
    await client.db('admin').command({
      replSetInitiate: { _id: REPLICA_SET, members: [{ _id: 0, host: `${HOST}:${PORT}` }] },
    });
    console.log(`[dev-db] Initiated replica set ${REPLICA_SET}`);
  } catch (error) {
    if (error.codeName !== 'AlreadyInitialized') {
      throw error;
    }
  } finally {
    await client.close();
  }
}

async function main() {
  if (await isPortInUse(PORT, HOST)) {
    console.log(`[dev-db] MongoDB already running on ${HOST}:${PORT}, skipping (must be a replica set).`);
    return;
  }

  fs.mkdirSync(DATA_DIR, { recursive: true });
  const binary = await MongoBinary.getPath();

  console.log(`[dev-db] Starting MongoDB replica set ${REPLICA_SET} on ${HOST}:${PORT} (data: ${DATA_DIR})`);
  const mongod = spawn(
    binary,
    ['--dbpath', DATA_DIR, '--bind_ip', HOST, '--port', String(PORT), '--replSet', REPLICA_SET, '--quiet'],
    { stdio: ['ignore', 'ignore', 'inherit'] },
  );

  const stop = () => mongod.kill();
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  mongod.on('exit', (code) => process.exit(code ?? 0));

  try {
    await initiateReplicaSet();
  } catch (error) {
    stop();
    throw error;
  }
}

main().catch((error) => {
  console.error('[dev-db] Failed to start MongoDB:', error.message);
  process.exit(1);
});
