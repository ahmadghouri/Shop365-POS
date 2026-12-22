const { z } = require('zod');
const { objectId } = require('./common.validators');
const { MAX_ONLINE_QUANTITY } = require('../models/OnlineLink');

const productIdParams = z.object({ productId: objectId('product id') });
const linkIdParams = z.object({ linkId: objectId('link id') });

const wholeNumber = (label, max) =>
  z
    .number({ error: `${label} must be a number` })
    .int(`${label} must be a whole number`)
    .min(0, `${label} cannot be below 0`)
    .max(max, `${label} must be at most ${max}`);

/** Links one sale size of a POS product to a Shop365 product or size, with its online rules. */
const saveLinkBody = z.strictObject({
  // null: one piece of a piece product.
  unitId: objectId('unit id').nullable(),
  shop365ProductId: objectId('Shop365 product id'),
  shop365SizeId: objectId('Shop365 size id').nullable(),
  title: z.string().trim().max(200).default(''),
  sizeName: z.string().trim().max(200).nullable().default(null),
  sellOnline: z.boolean().default(true),
  buffer: wholeNumber('Kept for the shop', 1_000_000_000).default(0),
  fixedQuantity: wholeNumber('Fixed online quantity', MAX_ONLINE_QUANTITY).nullable().default(null),
});

/** Ticks (or unticks) products to be created and kept up to date on Shop365. */
const setCatalogBody = z.strictObject({
  productIds: z
    .array(objectId('product id'))
    .min(1, 'Choose at least one product')
    .max(500, 'Choose at most 500 products at once'),
  enabled: z.boolean({ error: 'enabled must be true or false' }),
});

module.exports = { productIdParams, linkIdParams, saveLinkBody, setCatalogBody };
