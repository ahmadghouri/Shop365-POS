const { z } = require('zod');

const objectId = (label) => z.string().regex(/^[a-f\d]{24}$/i, `Invalid ${label}`);

/** `?page&limit` for page-based lists. Extend it with the list's own filters. */
const paginationQuery = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

module.exports = { objectId, paginationQuery };
