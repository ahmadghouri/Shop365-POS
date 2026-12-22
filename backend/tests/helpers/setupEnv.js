// Runs before every test file, before any application module is loaded.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const baseUri = process.env.TEST_MONGODB_BASE_URI ?? 'mongodb://127.0.0.1:27017/';
const workerId = process.env.JEST_WORKER_ID ?? '1';
const databaseUri = new URL(baseUri);
databaseUri.pathname = `/starter-kit-test-${workerId}`;

// Uploaded photos go to a temp folder per test run (database port) and worker, emptied here
// before each test file.
const uploadsDir = path.join(
  os.tmpdir(),
  `starter-kit-test-uploads-${databaseUri.port}-${workerId}`,
);
fs.rmSync(uploadsDir, { recursive: true, force: true });

Object.assign(process.env, {
  NODE_ENV: 'test',
  MONGODB_URI: databaseUri.toString(),
  UPLOADS_DIR: uploadsDir,
  JWT_ACCESS_SECRET: 'test-only-secret-value-that-is-long-enough-123',
  BCRYPT_ROUNDS: '4',
  EMAIL_TRANSPORT: 'memory',
  CORS_ORIGINS: 'http://localhost:5173',
  APP_URL: 'http://localhost:5173',
  RATE_LIMIT_API_MAX: '10000',
  RATE_LIMIT_AUTH_MAX: '10000',
  RATE_LIMIT_REFRESH_MAX: '10000',
  // The online store tests need its API; it is off by default.
  ONLINE_STORE_ENABLED: 'true',
});
