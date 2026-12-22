const { Schema, model } = require('mongoose');

// PUT /stock accepts at most this many of one item (docs/SHOP365-AGENT-GUIDE.md 5.6).
const MAX_ONLINE_QUANTITY = 1_000_000;

/**
 * One POS sale size linked to one Shop365 product or size (docs/ONLINE-STORE-FLOW.md 4.2).
 * `unit` null means one base unit, which only makes sense for piece products.
 */
const onlineLinkSchema = new Schema(
  {
    product: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    unit: { type: Schema.Types.ObjectId, default: null },
    shop365: {
      type: new Schema(
        {
          productId: { type: String, required: true },
          sizeId: { type: String, default: null },
          // Names as Shop365 showed them when linking, to show without asking Shop365.
          title: { type: String, default: '' },
          sizeName: { type: String, default: null },
        },
        { _id: false },
      ),
      required: true,
    },
    // Off: Shop365 gets 0 and shows the item as out of stock.
    sellOnline: { type: Boolean, default: true },
    // Base units (pieces, grams or ml) kept for walk-in customers.
    buffer: { type: Number, min: 0, default: 0 },
    // A fixed online quantity, never more than the stock allows. null: from the stock.
    fixedQuantity: { type: Number, min: 0, max: MAX_ONLINE_QUANTITY, default: null },
    // The last quantity Shop365 accepted, and why the last push of this item failed.
    sentQuantity: { type: Number, default: null },
    sentAt: { type: Date, default: null },
    syncError: { type: String, default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true },
);

onlineLinkSchema.index({ product: 1, unit: 1 }, { unique: true });
// One Shop365 item is filled by one POS unit, or two units would overwrite each other's stock.
onlineLinkSchema.index({ 'shop365.productId': 1, 'shop365.sizeId': 1 }, { unique: true });

/** The opaque id Shop365 stores for this link: "<product id>:<unit id or piece>". */
const posRefOf = (link) => `${link.product}:${link.unit ?? 'piece'}`;

const OnlineLink = model('OnlineLink', onlineLinkSchema);

module.exports = { OnlineLink, MAX_ONLINE_QUANTITY, posRefOf };
