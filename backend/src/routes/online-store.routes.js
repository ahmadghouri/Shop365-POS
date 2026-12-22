const { Router } = require('express');
const controller = require('../controllers/online-store.controller');
const { authenticate, requireRole } = require('../middleware/authenticate');
const { validate } = require('../middleware/validate');
const {
  saveOnlineStoreBody,
  saveMoneyAccountsBody,
} = require('../validators/online-store.validators');

/** The Shop365 connection: only the super_admin (shop owner) sees or changes it. */
function createOnlineStoreRouter() {
  const router = Router();

  router.use(authenticate, requireRole('super_admin'));

  router.get('/', controller.getConnection);
  router.put('/', validate({ body: saveOnlineStoreBody }), controller.saveConnection);
  router.post('/check', controller.checkConnection);
  router.delete('/', controller.disconnect);
  router.put(
    '/money-accounts',
    validate({ body: saveMoneyAccountsBody }),
    controller.saveMoneyAccounts,
  );

  return router;
}

module.exports = { createOnlineStoreRouter };
