const { z } = require('zod');

// Lowercased so ids compare equal to `String(doc._id)` however the client typed them.
const objectId = (label) =>
  z.string().regex(/^[a-f\d]{24}$/i, `Invalid ${label}`).toLowerCase();

/** `?page&limit` for page-based lists. Extend it with the list's own filters. */
const paginationQuery = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const MAX_UNIT_COST = 10_000_000;

/**
 * A unit cost in paisa per kg, per L or per piece, with up to 2 decimals of a paisa
 * (4 decimals of a rupee): 4444.3 is Rs 44.443.
 */
const unitCostField = (label = 'Cost') =>
  z
    .number({ error: `${label} must be a number` })
    .min(0, `${label} cannot be negative`)
    .max(MAX_UNIT_COST, `${label} is too large`)
    .refine(
      (value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-6,
      `${label} can have at most 4 decimals in rupees`,
    );

module.exports = { objectId, paginationQuery, unitCostField };
