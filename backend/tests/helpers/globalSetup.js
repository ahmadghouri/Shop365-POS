const { MongoMemoryReplSet } = require('mongodb-memory-server');

module.exports = async function globalSetup() {
  // Single-node replica set, because transactions need one.
  const mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  globalThis.__MONGO_SERVER__ = mongo;
  // Workers read this and append their own database name.
  process.env.TEST_MONGODB_BASE_URI = mongo.getUri();
};
