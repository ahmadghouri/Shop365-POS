const { Router } = require('express');
const controller = require('../controllers/admin.controller');
const { authenticate, requireRole } = require('../middleware/authenticate');
const { validate } = require('../middleware/validate');
const {
  listUsersQuery,
  userIdParams,
  createUserBody,
  updateUserBody,
  updateRoleBody,
  setPasswordBody,
  updatePermissionsBody,
} = require('../validators/admin.validators');

/** Staff management. Every route requires an active super_admin session. */
function createAdminRouter() {
  const router = Router();

  router.use(authenticate, requireRole('super_admin'));

  router.get('/stats', controller.getStats);
  router.get('/users', validate({ query: listUsersQuery }), controller.listUsers);
  router.post('/users', validate({ body: createUserBody }), controller.createUser);
  router.patch(
    '/users/:userId',
    validate({ params: userIdParams, body: updateUserBody }),
    controller.updateUser,
  );
  router.patch(
    '/users/:userId/role',
    validate({ params: userIdParams, body: updateRoleBody }),
    controller.updateUserRole,
  );
  router.put(
    '/users/:userId/permissions',
    validate({ params: userIdParams, body: updatePermissionsBody }),
    controller.updateUserPermissions,
  );
  router.put(
    '/users/:userId/password',
    validate({ params: userIdParams, body: setPasswordBody }),
    controller.setUserPassword,
  );
  router.delete(
    '/users/:userId/sessions',
    validate({ params: userIdParams }),
    controller.revokeUserSessions,
  );

  return router;
}

module.exports = { createAdminRouter };
