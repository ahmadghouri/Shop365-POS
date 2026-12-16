const { Router } = require('express');
const controller = require('../controllers/void-item.controller');
const { authenticate, requireAccess, requirePermission } = require('../middleware/authenticate');
const { validate } = require('../middleware/validate');
const { listVoidItemsQuery, recordVoidItemsBody } = require('../validators/void-item.validators');

/**
 * Items taken off bills at the till before payment, /api/void-items: every seller's till records
 * them, management and cashiers with reports read them.
 */
function createVoidItemRouter() {
  const router = Router();

  router.use(authenticate);

  router.post(
    '/',
    requirePermission('sell'),
    validate({ body: recordVoidItemsBody }),
    controller.recordVoidItems,
  );
  router.get(
    '/',
    requireAccess('reports'),
    validate({ query: listVoidItemsQuery }),
    controller.listVoidItems,
  );

  return router;
}

module.exports = { createVoidItemRouter };
