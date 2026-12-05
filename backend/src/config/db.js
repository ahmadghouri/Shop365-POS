const mongoose = require('mongoose');
const { logger } = require('../lib/logger');

// Drop unknown fields from query filters instead of passing them to MongoDB.
mongoose.set('strictQuery', true);

async function connectDatabase(uri) {
  mongoose.connection.on('disconnected', () => logger.warn('MongoDB disconnected'));
  mongoose.connection.on('reconnected', () => logger.info('MongoDB reconnected'));

  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10_000 });
  await assertReplicaSet();
  logger.info('MongoDB connected');
}

/** Transactions need a replica set member, or mongos in a sharded cluster. */
async function assertReplicaSet() {
  const hello = await mongoose.connection.db.admin().command({ hello: 1 });

  if (!hello.setName && hello.msg !== 'isdbgrid') {
    throw new Error(
      'MongoDB must run as a replica set (transactions are required). See "MongoDB" in README.md.',
    );
  }
}

async function disconnectDatabase() {
  await mongoose.disconnect();
}

function isDatabaseReady() {
  return mongoose.connection.readyState === 1;
}

module.exports = { connectDatabase, disconnectDatabase, isDatabaseReady };
