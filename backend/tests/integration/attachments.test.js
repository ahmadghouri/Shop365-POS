const fs = require('node:fs/promises');
const path = require('node:path');
const { Types } = require('mongoose');
const request = require('supertest');
const { createApp } = require('../../src/app');
const { config } = require('../../src/config/env');
const { runInTransaction } = require('../../src/lib/transaction');
const { Attachment } = require('../../src/models/Attachment');
const { User } = require('../../src/models/User');
const { linkAttachments } = require('../../src/services/attachment.service');
const { useTestDatabase } = require('../helpers/db');
const { createUserAndLogin } = require('../helpers/auth');

useTestDatabase();
afterAll(() => fs.rm(config.uploadsDir, { recursive: true, force: true }));

const app = createApp();

const PNG = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(32, 1)]);
const JPEG = Buffer.concat([Buffer.from('ffd8ffe0', 'hex'), Buffer.alloc(32, 2)]);
const DAY_MS = 24 * 60 * 60 * 1000;

const upload = (token, data, contentType = 'image/png') => {
  const req = request(app).post('/api/attachments').set('Content-Type', contentType);
  return (token ? req.set('Authorization', `Bearer ${token}`) : req).send(data);
};

const download = (token, attachmentId) =>
  request(app)
    .get(`/api/attachments/${attachmentId}`)
    .set('Authorization', `Bearer ${token}`)
    .buffer(true)
    .parse((res, callback) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => callback(null, Buffer.concat(chunks)));
    });

const storedFile = async (attachmentId) =>
  path.join(config.uploadsDir, (await Attachment.findById(attachmentId).lean()).fileName);

const exists = (file) =>
  fs.access(file).then(
    () => true,
    () => false,
  );

const loginManager = (email = 'manager@example.com') =>
  createUserAndLogin(app, { role: 'manager', email });

async function uploadAs(token, data = PNG) {
  const response = await upload(token, data).expect(201);
  return response.body.data.attachment;
}

const link = (attachmentIds, userId, owner = { kind: 'expense', id: new Types.ObjectId() }) =>
  runInTransaction((session) => linkAttachments({ attachmentIds, userId, owner }, session));

describe('POST /api/attachments', () => {
  it('saves the photo on disk with a server-chosen name', async () => {
    const { accessToken, user } = await loginManager();

    const response = await upload(accessToken, PNG).expect(201);

    const { attachment } = response.body.data;
    expect(attachment).toEqual({
      id: expect.any(String),
      contentType: 'image/png',
      size: PNG.length,
      createdAt: expect.any(String),
    });
    const stored = await Attachment.findById(attachment.id).lean();
    expect(stored.fileName).toMatch(/^[\da-f-]{36}\.png$/);
    expect(String(stored.uploadedBy)).toBe(user.id);
    expect(stored.owner).toBeNull();
    expect(Buffer.compare(await fs.readFile(await storedFile(attachment.id)), PNG)).toBe(0);
  });

  it('detects the real type instead of trusting the header', async () => {
    const { accessToken } = await loginManager();

    const attachment = await uploadAs(accessToken, JPEG);

    expect(attachment.contentType).toBe('image/jpeg');
    expect(await storedFile(attachment.id)).toMatch(/\.jpg$/);
  });

  it('rejects fake image bytes and other content types', async () => {
    const { accessToken } = await loginManager();

    const fake = await upload(accessToken, Buffer.from('<script>alert(1)</script>xx'));
    expect(fake.status).toBe(400);
    expect(fake.body.error.code).toBe('UNSUPPORTED_IMAGE');
    await upload(accessToken, Buffer.from('<svg></svg>'), 'image/svg+xml').expect(400);
    await upload(accessToken, PNG, 'text/plain').expect(400);
    expect(await Attachment.countDocuments()).toBe(0);
  });

  it('rejects photos over 2 MB', async () => {
    const { accessToken } = await loginManager();
    const large = Buffer.concat([PNG, Buffer.alloc(2 * 1024 * 1024)]);

    const response = await upload(accessToken, large).expect(413);

    expect(response.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('requires a signed-in user', async () => {
    await upload(null, PNG).expect(401);
    await request(app).get(`/api/attachments/${new Types.ObjectId()}`).expect(401);
  });

  it('needs an accounts, supplier payment or receiving permission for a cashier', async () => {
    const cashier = await createUserAndLogin(app, { role: 'cashier' });

    const denied = await upload(cashier.accessToken, PNG).expect(403);
    expect(denied.body.error.code).toBe('PERMISSION_DENIED');

    await User.updateOne({ _id: cashier.user.id }, { grantedPermissions: ['supplierPayments'] });
    const attachment = await uploadAs(cashier.accessToken);
    await download(cashier.accessToken, attachment.id).expect(200);
  });

  it('deletes unlinked uploads older than a day when a new one arrives', async () => {
    const { accessToken, user } = await loginManager();
    const old = await uploadAs(accessToken);
    const oldLinked = await uploadAs(accessToken);
    const recent = await uploadAs(accessToken);
    await link([oldLinked.id], user.id);
    const oldFile = await storedFile(old.id);
    const twoDaysAgo = new Date(Date.now() - 2 * DAY_MS);
    // Mongoose keeps createdAt immutable, so the raw collection backdates it.
    await Attachment.collection.updateMany(
      { _id: { $in: [old.id, oldLinked.id].map((id) => new Types.ObjectId(id)) } },
      { $set: { createdAt: twoDaysAgo } },
    );

    await uploadAs(accessToken);

    expect(await Attachment.exists({ _id: old.id })).toBeNull();
    expect(await exists(oldFile)).toBe(false);
    expect(await Attachment.exists({ _id: oldLinked.id })).not.toBeNull();
    expect(await Attachment.exists({ _id: recent.id })).not.toBeNull();
  });
});

describe('GET /api/attachments/:attachmentId', () => {
  it('streams the same bytes with the stored type', async () => {
    const { accessToken } = await loginManager();
    const attachment = await uploadAs(accessToken, JPEG);

    const response = await download(accessToken, attachment.id).expect(200);

    expect(response.headers['content-type']).toBe('image/jpeg');
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['cache-control']).toBe('private, max-age=86400');
    expect(Buffer.compare(response.body, JPEG)).toBe(0);
  });

  it('returns 404 for an unknown photo or a missing file, and 400 for a bad id', async () => {
    const { accessToken } = await loginManager();
    const attachment = await uploadAs(accessToken);
    await fs.rm(await storedFile(attachment.id));

    const unknown = await download(accessToken, new Types.ObjectId()).expect(404);
    expect(JSON.parse(unknown.body).error.code).toBe('ATTACHMENT_NOT_FOUND');
    await download(accessToken, attachment.id).expect(404);
    await download(accessToken, 'not-an-id').expect(400);
  });
});

describe('linkAttachments', () => {
  it('sets the owner and returns the ids', async () => {
    const { accessToken, user } = await loginManager();
    const first = await uploadAs(accessToken);
    const second = await uploadAs(accessToken);
    const owner = { kind: 'supplier_payment', id: new Types.ObjectId() };

    const ids = await link([first.id, second.id], user.id, owner);

    expect(ids.map(String)).toEqual([first.id, second.id]);
    const stored = await Attachment.find({ _id: { $in: ids } }).lean();
    expect(stored.map((doc) => doc.owner)).toEqual([owner, owner]);
    expect(await link([], user.id)).toEqual([]);
  });

  it.each([
    ['another user uploaded it', async ({ other }) => [other.id]],
    ['it is already linked', async ({ mine, userId }) => {
      await link([mine.id], userId);
      return [mine.id];
    }],
    ['it does not exist', async () => [String(new Types.ObjectId())]],
    ['there are more than 5', async ({ mine }) => [
      mine.id,
      ...Array.from({ length: 5 }, () => String(new Types.ObjectId())),
    ]],
  ])('rejects the ids when %s and links none', async (_case, buildIds) => {
    const manager = await loginManager();
    const otherManager = await loginManager('other.manager@example.com');
    const mine = await uploadAs(manager.accessToken);
    const spare = await uploadAs(manager.accessToken);
    const other = await uploadAs(otherManager.accessToken);
    const ids = await buildIds({ mine, other, userId: manager.user.id });

    const error = await link([spare.id, ...ids], manager.user.id).catch((caught) => caught);

    expect(error.statusCode).toBe(400);
    expect(error.code).toBe('ATTACHMENT_INVALID');
    expect((await Attachment.findById(spare.id).lean()).owner).toBeNull();
  });
});
