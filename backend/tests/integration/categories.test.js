const request = require('supertest');
const { createApp } = require('../../src/app');
const { Category } = require('../../src/models/Category');
const { useTestDatabase } = require('../helpers/db');
const { createUserAndLogin } = require('../helpers/auth');
const { createCategory } = require('../helpers/fixtures');

useTestDatabase();

const app = createApp();

const authed = (method, path, token) =>
  request(app)[method](path).set('Authorization', `Bearer ${token}`);

const loginAs = (role) => createUserAndLogin(app, { role, email: `${role}@example.com` });

const listNames = async (token, query = '') => {
  const response = await authed('get', `/api/categories${query}`, token).expect(200);
  return response.body.data.categories.map((category) => category.name);
};

describe('category access control', () => {
  it.each([
    ['get', '/api/categories'],
    ['post', '/api/categories'],
    ['patch', '/api/categories/aaaaaaaaaaaaaaaaaaaaaaaa'],
  ])('%s %s returns 401 without a token', async (method, path) => {
    await request(app)[method](path).expect(401);
  });

  it('lets cashiers list categories but not change them', async () => {
    const cashier = await loginAs('cashier');
    const category = await createCategory({ name: 'Daal' });

    await authed('get', '/api/categories', cashier.accessToken).expect(200);

    const create = await authed('post', '/api/categories', cashier.accessToken)
      .send({ name: 'Ghee' })
      .expect(403);
    expect(create.body.error.code).toBe('PERMISSION_DENIED');
    await authed('patch', `/api/categories/${category.id}`, cashier.accessToken)
      .send({ isActive: false })
      .expect(403);

    expect(await Category.countDocuments()).toBe(1);
    expect((await Category.findById(category.id)).isActive).toBe(true);
  });

  it.each(['manager', 'super_admin'])('lets the %s role create categories', async (role) => {
    const { accessToken } = await loginAs(role);

    await authed('post', '/api/categories', accessToken).send({ name: 'Ghee' }).expect(201);
  });
});

describe('GET /api/categories', () => {
  it('lists active categories sorted by name regardless of letter case', async () => {
    const manager = await loginAs('manager');
    await createCategory({ name: 'chawal' });
    await createCategory({ name: 'Atta' });
    await createCategory({ name: 'Biscuits' });
    await createCategory({ name: 'Old stock', isActive: false });

    const response = await authed('get', '/api/categories', manager.accessToken).expect(200);

    const active = { department: 'Grocery', isActive: true, createdAt: expect.any(String) };
    expect(response.body.data.categories).toEqual([
      { id: expect.any(String), name: 'Atta', ...active },
      { id: expect.any(String), name: 'Biscuits', ...active },
      { id: expect.any(String), name: 'chawal', ...active },
    ]);
  });

  it('filters by status for management', async () => {
    const manager = await loginAs('manager');
    await createCategory({ name: 'Atta' });
    await createCategory({ name: 'Old stock', isActive: false });

    expect(await listNames(manager.accessToken, '?status=inactive')).toEqual(['Old stock']);
    expect(await listNames(manager.accessToken, '?status=all')).toEqual(['Atta', 'Old stock']);
  });

  it('always gives cashiers only active categories', async () => {
    const cashier = await loginAs('cashier');
    await createCategory({ name: 'Atta' });
    await createCategory({ name: 'Old stock', isActive: false });

    expect(await listNames(cashier.accessToken, '?status=all')).toEqual(['Atta']);
    expect(await listNames(cashier.accessToken, '?status=inactive')).toEqual(['Atta']);
  });

  it('validates the query', async () => {
    const manager = await loginAs('manager');

    for (const query of ['status=deleted', 'unknown=1']) {
      const response = await authed('get', `/api/categories?${query}`, manager.accessToken);
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    }
  });
});

describe('POST /api/categories', () => {
  it('creates an active category with a trimmed name', async () => {
    const manager = await loginAs('manager');

    const response = await authed('post', '/api/categories', manager.accessToken)
      .send({ name: '  Daal  ' })
      .expect(201);

    expect(response.body.data.category).toEqual({
      id: expect.any(String),
      name: 'Daal',
      department: 'Grocery',
      isActive: true,
      createdAt: expect.any(String),
    });
  });

  it('saves a department and falls back to Grocery when it is emptied', async () => {
    const { accessToken } = await loginAs('manager');
    const created = await authed('post', '/api/categories', accessToken)
      .send({ name: 'Bakery', department: ' Shop 365 Bakery ' })
      .expect(201);
    const { id, department } = created.body.data.category;
    expect(department).toBe('Shop 365 Bakery');

    const emptied = await authed('patch', `/api/categories/${id}`, accessToken)
      .send({ department: '' })
      .expect(200);
    expect(emptied.body.data.category).toMatchObject({ name: 'Bakery', department: 'Grocery' });
    await authed('patch', `/api/categories/${id}`, accessToken)
      .send({ department: 'a'.repeat(41) })
      .expect(400);
  });

  it('rejects a name that exists in any letter case with 409', async () => {
    const manager = await loginAs('manager');
    await createCategory({ name: 'Daal' });

    const response = await authed('post', '/api/categories', manager.accessToken)
      .send({ name: 'DAAL' })
      .expect(409);

    expect(response.body.error.code).toBe('CATEGORY_NAME_TAKEN');
    expect(await Category.countDocuments()).toBe(1);
  });

  it.each([
    ['an empty name', { name: '   ' }, 'name'],
    ['a missing name', {}, 'name'],
    ['a name over 60 characters', { name: 'a'.repeat(61) }, 'name'],
    ['a non-text name', { name: 42 }, 'name'],
    ['an unknown field', { name: 'Daal', isActive: false }, ''],
  ])('rejects %s', async (_label, body, field) => {
    const manager = await loginAs('manager');

    const response = await authed('post', '/api/categories', manager.accessToken)
      .send(body)
      .expect(400);

    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(response.body.error.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ field })]),
    );
    expect(await Category.countDocuments()).toBe(0);
  });
});

describe('PATCH /api/categories/:categoryId', () => {
  const update = (token, id, body) =>
    authed('patch', `/api/categories/${id}`, token).send(body);

  it('renames and deactivates a category', async () => {
    const manager = await loginAs('manager');
    const category = await createCategory({ name: 'Daal' });

    const renamed = await update(manager.accessToken, category.id, { name: 'Daalein' }).expect(200);
    expect(renamed.body.data.category).toMatchObject({ name: 'Daalein', isActive: true });

    const deactivated = await update(manager.accessToken, category.id, { isActive: false });
    expect(deactivated.status).toBe(200);
    expect(deactivated.body.data.category).toMatchObject({ name: 'Daalein', isActive: false });
  });

  it('allows changing only the letter case of its own name', async () => {
    const manager = await loginAs('manager');
    const category = await createCategory({ name: 'daal' });

    const response = await update(manager.accessToken, category.id, { name: 'Daal' }).expect(200);

    expect(response.body.data.category.name).toBe('Daal');
  });

  it("rejects another category's name with 409", async () => {
    const manager = await loginAs('manager');
    await createCategory({ name: 'Daal' });
    const category = await createCategory({ name: 'Ghee' });

    const response = await update(manager.accessToken, category.id, { name: 'dAAL' }).expect(409);

    expect(response.body.error.code).toBe('CATEGORY_NAME_TAKEN');
    expect((await Category.findById(category.id)).name).toBe('Ghee');
  });

  it('returns 404 for unknown categories and 400 for bad input', async () => {
    const manager = await loginAs('manager');
    const category = await createCategory();

    const missing = await update(manager.accessToken, 'aaaaaaaaaaaaaaaaaaaaaaaa', { name: 'X' });
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('CATEGORY_NOT_FOUND');

    await update(manager.accessToken, 'not-an-id', { name: 'X' }).expect(400);
    for (const body of [{}, { name: '' }, { isActive: 'no' }, { createdAt: '2026-01-01' }]) {
      await update(manager.accessToken, category.id, body).expect(400);
    }
  });
});
