const { z } = require('zod');
const { objectId, paginationQuery } = require('./common.validators');

const orderIdParams = z.object({ orderId: objectId('order id') });

const listOnlineOrdersQuery = paginationQuery.extend({
  view: z.enum(['open', 'delivered', 'cancelled', 'all']).default('open'),
});

/** Accept (confirmed), Packing (preparing) or Reject (cancelled, with a reason). */
const changeStatusBody = z
  .strictObject({
    status: z.enum(['confirmed', 'preparing', 'cancelled'], {
      error: 'Status must be confirmed, preparing or cancelled',
    }),
    reason: z.string().trim().max(200, 'Reason must be at most 200 characters').optional(),
  })
  .superRefine((body, ctx) => {
    if (body.status === 'cancelled' && !body.reason) {
      ctx.addIssue({ code: 'custom', path: ['reason'], message: 'Enter why the order is rejected' });
    }
  });

/** One of the shop's own Shop365 riders (GET /online-orders/riders). */
const assignRiderBody = z.strictObject({
  riderId: z.string().regex(/^[a-f\d]{24}$/i, 'Pick a rider'),
});

module.exports = { orderIdParams, listOnlineOrdersQuery, changeStatusBody, assignRiderBody };
