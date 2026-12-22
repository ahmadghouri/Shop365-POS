const { Schema, model } = require('mongoose');

/**
 * A POS product sent to Shop365 by the catalog sync (docs/ONLINE-STORE-FLOW.md 4.2a).
 * Ticked (`enabled`), the POS creates and updates it on Shop365; unticked, it is hidden there.
 */
const onlineCatalogItemSchema = new Schema(
  {
    product: { type: Schema.Types.ObjectId, ref: 'Product', required: true, unique: true },
    enabled: { type: Boolean, default: true },
    // The Shop365 product it mirrors, once Shop365 made or matched it.
    shop365ProductId: { type: String, default: null },
    // Hash of the last payload Shop365 accepted: unchanged products are not sent again.
    sentHash: { type: String, default: null },
    sentAt: { type: Date, default: null },
    // Why the last send of this product failed (a Shop365 or POS code), null when it worked.
    syncError: { type: String, default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true },
);

const OnlineCatalogItem = model('OnlineCatalogItem', onlineCatalogItemSchema);

module.exports = { OnlineCatalogItem };
