const { Router } = require('express');
const controller = require('../controllers/write-off.controller');
const { authenticate, requirePermission, requireRole } = require('../middleware/authenticate');
const { validate } = require('../middleware/validate');
const { MANAGEMENT_ROLES } = require('../models/User');
const {
  createWriteOffBody,
  listWriteOffsQuery,
  writeOffIdParams,
  emptyBody,
  rejectWriteOffBody,
  reverseWriteOffBody,
} = require('../validators/write-off.validators');

/**
 * Wastage, damage and expiry write-offs, /api/write-offs: anyone signed in asks and sees their
 * own; managers with stock and the owner see all and approve or reject (a manager never their
 * own). Only approval takes the stock out; the owner can reverse an approval.
 */
function createWriteOffRouter() {
  const router = Router();

  router.use(authenticate);

  router.get('/', validate({ query: listWriteOffsQuery }), controller.listWriteOffs);
  router.post('/', validate({ body: createWriteOffBody }), controller.createWriteOff);
  router.get('/:writeOffId', validate({ params: writeOffIdParams }), controller.getWriteOff);
  router.post(
    '/:writeOffId/cancel',
    validate({ params: writeOffIdParams, body: emptyBody }),
    controller.cancelWriteOff,
  );

  const review = [requireRole(...MANAGEMENT_ROLES), requirePermission('stock')];
  router.post(
    '/:writeOffId/approve',
    ...review,
    validate({ params: writeOffIdParams, body: emptyBody }),
    controller.approveWriteOff,
  );
  router.post(
    '/:writeOffId/reject',
    ...review,
    validate({ params: writeOffIdParams, body: rejectWriteOffBody }),
    controller.rejectWriteOff,
  );

  // Undoing an approval puts stock back, so only the owner does it.
  router.post(
    '/:writeOffId/reverse',
    requireRole('super_admin'),
    validate({ params: writeOffIdParams, body: reverseWriteOffBody }),
    controller.reverseWriteOff,
  );

  return router;
}

module.exports = { createWriteOffRouter };
