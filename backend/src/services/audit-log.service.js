const { zonedDayRange } = require('../lib/dates');
const { paginate } = require('../lib/pagination');
const { escapeRegex } = require('../lib/search');
const { AuditLog, toPublicAuditLog } = require('../models/AuditLog');
const { getSettings } = require('./settings.service');

/** Audit entries, newest first. Dates are whole shop-timezone days. */
async function listAuditLogs({ page, limit, dateFrom, dateTo, actorId, entityType, action, search }) {
  const filter = {};
  if (dateFrom || dateTo) {
    const { timezone } = await getSettings();
    const { start, end } = zonedDayRange({ dateFrom, dateTo, timeZone: timezone });
    filter.createdAt = { $gte: start, $lt: end };
  }
  if (actorId) {
    filter.actor = actorId;
  }
  if (entityType) {
    filter.entityType = entityType;
  }
  if (action) {
    filter.action = action;
  }
  if (search) {
    filter.entityLabel = new RegExp(escapeRegex(search), 'i');
  }

  const { items, pagination } = await paginate(AuditLog, filter, {
    page,
    limit,
    sort: { createdAt: -1, _id: -1 },
  });
  return { entries: items.map(toPublicAuditLog), pagination };
}

module.exports = { listAuditLogs };
