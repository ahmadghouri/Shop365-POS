const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { config } = require('../../src/config/env');
const { connectDatabase, isDatabaseReady } = require('../../src/config/db');

describe('connectDatabase', () => {
  let standalone;

  beforeAll(async () => {
    standalone = await MongoMemoryServer.create();
  });

  afterEach(() => mongoose.disconnect());

  afterAll(() => standalone.stop());

  it('connects to a replica set', async () => {
    await connectDatabase(config.mongodbUri);
    expect(isDatabaseReady()).toBe(true);
  });

  it('refuses a standalone server because transactions need a replica set', async () => {
    await expect(connectDatabase(standalone.getUri())).rejects.toThrow(/must run as a replica set/);
  });
});
