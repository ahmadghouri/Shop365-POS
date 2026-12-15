const auditLogService = require('../services/audit-log.service');

async function listAuditLogs(req, res) {
  const result = await auditLogService.listAuditLogs(req.validated.query);
  res.json({ data: result });
}

module.exports = { listAuditLogs };
