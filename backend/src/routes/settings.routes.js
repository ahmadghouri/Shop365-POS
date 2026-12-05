const { Router } = require('express');
const controller = require('../controllers/settings.controller');
const { authenticate, requireRole } = require('../middleware/authenticate');
const { validate } = require('../middleware/validate');
const { updateSettingsBody } = require('../validators/settings.validators');

/** Shop settings: every signed-in role reads them, only a super_admin changes them. */
function createSettingsRouter() {
  const router = Router();

  router.use(authenticate);

  router.get('/', controller.getSettings);
  router.patch(
    '/',
    requireRole('super_admin'),
    validate({ body: updateSettingsBody }),
    controller.updateSettings,
  );

  return router;
}

module.exports = { createSettingsRouter };
