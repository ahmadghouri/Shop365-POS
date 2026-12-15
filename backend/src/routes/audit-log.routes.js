const { Router } = require('express');
const controller = require('../controllers/audit-log.controller');
const { authenticate, requireRole } = require('../middleware/authenticate');
const { validate } = require('../middleware/validate');
const { listAuditLogsQuery } = require('../validators/audit-log.validators');

/** The audit log. Only the super_admin can read it. */
function createAuditLogRouter() {
  const router = Router();

  router.use(authenticate, requireRole('super_admin'));
  router.get('/', validate({ query: listAuditLogsQuery }), controller.listAuditLogs);

  return router;
}

module.exports = { createAuditLogRouter };
