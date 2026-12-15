const { z } = require('zod');
const { AUDIT_ACTIONS } = require('../models/AuditLog');
const { objectId, paginationQuery } = require('./common.validators');
const { dateRange, dateOrder } = require('./sale.validators');

const listAuditLogsQuery = paginationQuery
  .extend({
    ...dateRange,
    actorId: objectId('actor id').optional(),
    entityType: z.string().trim().regex(/^[a-z_]{1,40}$/, 'Invalid entity type').optional(),
    action: z.enum(AUDIT_ACTIONS).optional(),
    search: z.string().trim().max(80).optional(),
  })
  .strict()
  .refine(...dateOrder);

module.exports = { listAuditLogsQuery };
