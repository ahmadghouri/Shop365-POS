const { z } = require('zod');
const { USER_ROLES, PERMISSIONS } = require('../models/User');
const { objectId, paginationQuery } = require('./common.validators');
const { name, email, newPassword } = require('./auth.validators');

const role = z.enum(USER_ROLES, { error: `Role must be one of: ${USER_ROLES.join(', ')}` });

const listUsersQuery = paginationQuery
  .extend({
    search: z.string().trim().max(100).optional(),
    role: z.enum(USER_ROLES).optional(),
    status: z.enum(['active', 'inactive']).optional(),
  })
  .strict();

const userIdParams = z.object({ userId: objectId('user id') });

const createUserBody = z.object({ name, email, password: newPassword, role }).strict();

const updateUserBody = z
  .object({
    name: name.optional(),
    isActive: z.boolean({ error: 'isActive must be true or false' }).optional(),
  })
  .strict()
  .refine((value) => value.name !== undefined || value.isActive !== undefined, {
    message: 'Provide a name or isActive',
  });

const updateRoleBody = z.object({ role }).strict();

const setPasswordBody = z.object({ password: newPassword }).strict();

// Every permission is required, so the request always states the full set.
const updatePermissionsBody = z
  .object({
    permissions: z
      .object(
        Object.fromEntries(
          PERMISSIONS.map((key) => [key, z.boolean({ error: 'Must be true or false' })]),
        ),
      )
      .strict(),
  })
  .strict();

module.exports = {
  listUsersQuery,
  userIdParams,
  createUserBody,
  updateUserBody,
  updateRoleBody,
  setPasswordBody,
  updatePermissionsBody,
};
