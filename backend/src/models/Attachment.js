const { Schema, model } = require('mongoose');

const ATTACHMENT_CONTENT_TYPES = Object.freeze(['image/webp', 'image/avif', 'image/png', 'image/jpeg']);
const ATTACHMENT_OWNER_KINDS = Object.freeze(['supplier_payment', 'expense', 'account_entry']);
const MAX_ATTACHMENTS_PER_RECORD = 5;

const ownerSchema = new Schema(
  {
    kind: { type: String, enum: ATTACHMENT_OWNER_KINDS, required: true },
    id: { type: Schema.Types.ObjectId, required: true },
  },
  { _id: false },
);

/**
 * A photo (receipt, bank slip) whose bytes are a file in UPLOADS_DIR. `fileName` is chosen
 * by the server. `owner` stays null until a record takes the photo.
 */
const attachmentSchema = new Schema(
  {
    fileName: { type: String, required: true, unique: true },
    contentType: { type: String, enum: ATTACHMENT_CONTENT_TYPES, required: true },
    size: { type: Number, required: true, min: 1 },
    uploadedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    owner: { type: ownerSchema, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

// Finds unlinked uploads to clean up.
attachmentSchema.index({ owner: 1, createdAt: 1 });

function toPublicAttachment(attachment) {
  return {
    id: String(attachment._id),
    contentType: attachment.contentType,
    size: attachment.size,
    createdAt: attachment.createdAt,
  };
}

/** `[{ id, contentType }]` for a record's `attachments`, populated with `contentType`. */
function toAttachmentRefs(attachments = []) {
  return attachments.map((attachment) => ({
    id: String(attachment._id),
    contentType: attachment.contentType,
  }));
}

const Attachment = model('Attachment', attachmentSchema);

module.exports = {
  Attachment,
  ATTACHMENT_CONTENT_TYPES,
  ATTACHMENT_OWNER_KINDS,
  MAX_ATTACHMENTS_PER_RECORD,
  toPublicAttachment,
  toAttachmentRefs,
};
